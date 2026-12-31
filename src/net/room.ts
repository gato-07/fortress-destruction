import { BOT_NAMES, MAX_PER_TEAM, TURN_MS, type ClientMsg, type LobbyPlayer, type RoomConfig, type ServerMsg } from '../protocol.ts';
import { CMDS_PER_MSG, decodeInput, FrameWriter, type TurnInput } from './wire.ts';

// La sala vive en el navegador del anfitrión. No simula: ordena las entradas de cada turno y
// las reparte. Todos, incluido el anfitrión, ejecutan la misma simulación determinista.
/** Canal con un jugador; no sabe si va por WebRTC o es el propio anfitrión. */
export interface Link { send(data: string | ArrayBuffer): void; close(): void; backlog(): number }
interface Member { link: Link; id: number; name: string; team: 0 | 1; slot: number; cur: TurnInput; pending: number; cmds: number[] }

const HOST = 1, IDLE: TurnInput = { b: 0, x: 0, y: 0 };
/** Más de esto sin enviar son muchos segundos de retraso: no puede seguir la partida. */
const MAX_BACKLOG = 1 << 16;
const int = (v: unknown, a: number, b: number, d = a): number => (typeof v === 'number' && Number.isFinite(v) ? Math.max(a, Math.min(b, Math.round(v))) : d);
const cleanName = (v: unknown): string => (typeof v === 'string' ? v.replace(/[^\p{L}\p{N} _.-]/gu, '').trim().slice(0, 12) : '') || 'Jugador';
const cleanCfg = (c: Partial<RoomConfig> | undefined): RoomConfig => ({
  biome: int(c?.biome, 0, 2), forts: [int(c?.forts?.[0], 0, 2), int(c?.forts?.[1], 0, 2)], size: int(c?.size, 1, MAX_PER_TEAM, 2), skill: int(c?.skill, 0, 2, 1), gold: int(c?.gold, 0, 5000, 300),
});

export class Room {
  readonly code: string; private readonly version: string; private readonly every: (ms: number, fn: () => void) => () => void;
  private members: Member[] = []; private cfg = cleanCfg(undefined); private halt: (() => void) | null = null;
  private slots = 0; private writer = new FrameWriter(0); private left: number[] = []; private hashes = new Map<number, number>(); private warned = false; private ids = HOST;

  /** `every` es el temporizador: en el navegador corre en un worker para que no se frene con la pestaña oculta. */
  constructor(code: string, version: string, every: (ms: number, fn: () => void) => () => void) { this.code = code; this.version = version; this.every = every; }

  /** Da de alta un canal. El primero en entrar es el anfitrión. */
  attach(link: Link): { receive(data: unknown): void; gone(): void } {
    let me: Member | null = null;
    return {
      receive: (data) => {
        if (data instanceof ArrayBuffer) { if (me) this.input(me, data); return; }
        if (typeof data !== 'string' || data.length > 4096) return;
        let m: ClientMsg;
        try { m = JSON.parse(data) as ClientMsg; } catch { return; }
        if (!m || typeof m !== 'object') return;
        if (me) this.handle(me, m); else if (m.t === 'join') me = this.enter(link, m);
      },
      gone: () => { if (me) this.leave(me); me = null; },
    };
  }
  close(): void { this.stop(); for (const c of this.members.splice(0)) c.link.close(); }

  private send(c: Member, m: ServerMsg): void { c.link.send(JSON.stringify(m)); }
  private count(team: number): number { return this.members.filter((c) => c.team === team).length; }
  private stop(): void { this.halt?.(); this.halt = null; }
  private fit(): void { this.cfg.size = Math.max(this.cfg.size, this.count(0), this.count(1)); }
  private lobby(): void {
    const players: LobbyPlayer[] = this.members.map(({ id, name, team }) => ({ id, name, team }));
    for (const c of this.members) this.send(c, { t: 'lobby', room: this.code, you: c.id, host: HOST, players, cfg: this.cfg });
  }
  private enter(link: Link, m: Extract<ClientMsg, { t: 'join' }>): Member | null {
    const no = m.v !== this.version ? 'Tenéis versiones distintas del juego. Recargad los dos la página' : this.halt ? 'Esa partida ya ha empezado' : this.members.length >= MAX_PER_TEAM * 2 ? 'La sala está llena' : '';
    if (no) { link.send(JSON.stringify({ t: 'err', m: no } satisfies ServerMsg)); return null; }
    const c: Member = { link, id: this.ids++, name: cleanName(m.name), team: this.count(0) <= this.count(1) ? 0 : 1, slot: 0, cur: IDLE, pending: 0, cmds: [] };
    this.members.push(c); this.fit(); this.lobby();
    return c;
  }
  private leave(c: Member): void {
    if (!this.members.includes(c)) return;
    this.members = this.members.filter((q) => q !== c);
    if (this.halt) this.left.push(c.slot); else this.lobby();
  }

  private start(): void {
    const names = [...BOT_NAMES], players = this.members.map((c, i) => { c.slot = i; c.cur = IDLE; c.cmds = []; c.pending = 0; return { name: c.name, team: c.team, bot: false, skill: 1 }; });
    this.fit();
    for (const team of [0, 1] as const) for (let k = this.count(team); k < this.cfg.size; k++) players.push({ name: names.shift()!, team, bot: true, skill: this.cfg.skill });
    this.slots = this.members.length; this.writer = new FrameWriter(this.slots); this.left = []; this.hashes.clear(); this.warned = false;
    const cfg = { seed: (crypto.getRandomValues(new Uint32Array(1))[0]! >>> 1) || 1, biome: this.cfg.biome, forts: this.cfg.forts, players, startGold: this.cfg.gold };
    for (const c of this.members) this.send(c, { t: 'start', cfg, slot: c.slot });
    let turns = 0; const t0 = performance.now();
    // Compensa la deriva del temporizador sin acumular más de 5 turnos por llamada.
    this.halt = this.every(TURN_MS / 2, () => { for (let k = 0; k < 5 && turns * TURN_MS < performance.now() - t0; k++, turns++) this.turn(); });
  }
  private turn(): void {
    const i: TurnInput[] = Array.from({ length: this.slots }, () => IDLE);
    for (const c of this.members) { i[c.slot] = { b: c.pending | c.cur.b, x: c.cur.x, y: c.cur.y, c: c.cmds.splice(0, CMDS_PER_MSG) }; c.pending = 0; }
    const msg = this.writer.write({ i, l: this.left.splice(0) });
    for (const c of [...this.members]) if (c.link.backlog() > MAX_BACKLOG) { c.link.close(); this.leave(c); } else c.link.send(msg);
  }

  private input(c: Member, buf: ArrayBuffer): void {
    const m = this.halt && decodeInput(buf);
    if (!m) return;
    c.pending |= m.b; c.cur = { b: m.b, x: m.x, y: m.y };
    if (c.cmds.length < 32) c.cmds.push(...m.c);
  }
  private handle(c: Member, m: ClientMsg): void {
    const host = c.id === HOST, playing = this.halt !== null;
    switch (m.t) {
      case 'team': { const team = m.team === 1 ? 1 : 0; if (!playing && team !== c.team && this.count(team) < MAX_PER_TEAM) { c.team = team; this.fit(); this.lobby(); } break; }
      case 'fort': if (!playing) { this.cfg.forts[c.team] = int(m.fort, 0, 2); this.lobby(); } break;
      case 'cfg': if (host && !playing) {
        // Cada equipo elige su fortaleza: el anfitrión solo decide la del rival si allí no hay nadie.
        const was = this.cfg.forts, them = (1 - c.team) as 0 | 1;
        this.cfg = cleanCfg(m.cfg); if (this.count(them)) this.cfg.forts[them] = was[them];
        this.fit(); this.lobby();
      } break;
      case 'start': if (host && !playing) this.start(); break;
      case 'again': if (host && playing) { this.stop(); this.lobby(); } break;
      case 'hash': {
        if (!playing) break;
        const k = int(m.k, 0, 1e7), h = int(m.h, 0, 2 ** 32), prev = this.hashes.get(k);
        if (prev === undefined) { this.hashes.set(k, h); if (this.hashes.size > 20) this.hashes.delete(this.hashes.keys().next().value!); } else if (prev !== h && !this.warned) { this.warned = true; for (const q of this.members) this.send(q, { t: 'desync' }); }
        break;
      }
    }
  }
}
