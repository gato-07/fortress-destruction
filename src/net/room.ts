import { BOT_NAMES, MAX_PER_TEAM, TURN_MS, type ClientMsg, type LobbyPlayer, type RoomConfig, type ServerMsg, type WireInput } from '../protocol.ts';
import { CMD_MAX } from '../sim/unit.ts';

// La sala vive en el navegador del anfitrión. No simula: ordena las entradas de cada turno y
// las reparte. Todos, incluido el anfitrión, ejecutan la misma simulación determinista.
/** Canal con un jugador; no sabe si va por WebRTC o es el propio anfitrión. */
export interface Link { send(json: string): void; close(): void; backlog(): number }
interface Member { link: Link; id: number; name: string; team: 0 | 1; slot: number; cur: WireInput; pending: number; cmds: number[] }

const HOST = 1;
const int = (v: unknown, a: number, b: number, d = a): number => (typeof v === 'number' && Number.isFinite(v) ? Math.max(a, Math.min(b, Math.round(v))) : d);
const cleanName = (v: unknown): string => (typeof v === 'string' ? v.replace(/[^\p{L}\p{N} _.-]/gu, '').trim().slice(0, 12) : '') || 'Jugador';
const cleanCfg = (c: Partial<RoomConfig> | undefined): RoomConfig => ({
  biome: int(c?.biome, 0, 2), forts: [int(c?.forts?.[0], 0, 2), int(c?.forts?.[1], 0, 2)], size: int(c?.size, 1, MAX_PER_TEAM, 2), skill: int(c?.skill, 0, 2, 1), gold: int(c?.gold, 0, 5000, 300),
});

export class Room {
  readonly code: string; private readonly version: string; private readonly every: (ms: number, fn: () => void) => () => void;
  private members: Member[] = []; private cfg = cleanCfg(undefined); private halt: (() => void) | null = null;
  private slots = 0; private left: number[] = []; private hashes = new Map<number, number>(); private warned = false; private ids = HOST;

  /** `every` es el temporizador: en el navegador corre en un worker para que no se frene con la pestaña oculta. */
  constructor(code: string, version: string, every: (ms: number, fn: () => void) => () => void) { this.code = code; this.version = version; this.every = every; }

  /** Da de alta un canal. El primero en entrar es el anfitrión. */
  attach(link: Link): { receive(json: unknown): void; gone(): void } {
    let me: Member | null = null;
    return {
      receive: (json) => {
        if (typeof json !== 'string' || json.length > 4096) return;
        let m: ClientMsg;
        try { m = JSON.parse(json) as ClientMsg; } catch { return; }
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
    const c: Member = { link, id: this.ids++, name: cleanName(m.name), team: this.count(0) <= this.count(1) ? 0 : 1, slot: 0, cur: [0, 0, 0], pending: 0, cmds: [] };
    this.members.push(c); this.fit(); this.lobby();
    return c;
  }
  private leave(c: Member): void {
    if (!this.members.includes(c)) return;
    this.members = this.members.filter((q) => q !== c);
    if (this.halt) this.left.push(c.slot); else this.lobby();
  }

  private start(): void {
    const names = [...BOT_NAMES], players = this.members.map((c, i) => { c.slot = i; c.cur = [0, 0, 0]; c.cmds = []; c.pending = 0; return { name: c.name, team: c.team, bot: false, skill: 1 }; });
    this.fit();
    for (const team of [0, 1] as const) for (let k = this.count(team); k < this.cfg.size; k++) players.push({ name: names.shift()!, team, bot: true, skill: this.cfg.skill });
    this.slots = this.members.length; this.left = []; this.hashes.clear(); this.warned = false;
    const cfg = { seed: (crypto.getRandomValues(new Uint32Array(1))[0]! >>> 1) || 1, biome: this.cfg.biome, forts: this.cfg.forts, players, startGold: this.cfg.gold };
    for (const c of this.members) this.send(c, { t: 'start', cfg, slot: c.slot });
    let turns = 0; const t0 = performance.now();
    // Compensa la deriva del temporizador sin acumular más de 5 turnos por llamada.
    this.halt = this.every(TURN_MS / 2, () => { for (let k = 0; k < 5 && turns * TURN_MS < performance.now() - t0; k++, turns++) this.turn(); });
  }
  private turn(): void {
    const i: WireInput[] = Array.from({ length: this.slots }, () => [0, 0, 0]);
    for (const c of this.members) { const cmds = c.cmds.splice(0, 8); i[c.slot] = [c.pending | c.cur[0], c.cur[1], c.cur[2], ...(cmds.length ? [cmds] as const : [])] as WireInput; c.pending = 0; }
    const l = this.left.splice(0), msg = JSON.stringify({ t: 'f', i, ...(l.length ? { l } : {}) } satisfies ServerMsg);
    for (const c of [...this.members]) if (c.link.backlog() > 1 << 20) { c.link.close(); this.leave(c); } else c.link.send(msg);
  }

  private handle(c: Member, m: ClientMsg): void {
    const host = c.id === HOST, playing = this.halt !== null;
    switch (m.t) {
      case 'team': { const team = m.team === 1 ? 1 : 0; if (!playing && team !== c.team && this.count(team) < MAX_PER_TEAM) { c.team = team; this.fit(); this.lobby(); } break; }
      case 'cfg': if (host && !playing) { this.cfg = cleanCfg(m.cfg); this.fit(); this.lobby(); } break;
      case 'start': if (host && !playing) this.start(); break;
      case 'again': if (host && playing) { this.stop(); this.lobby(); } break;
      case 'in':
        if (!playing) break;
        c.pending |= int(m.b, 0, 2047); c.cur = [int(m.b, 0, 2047), int(m.x, -2000, 4000, 0), int(m.y, -2000, 4000, 0)];
        if (Array.isArray(m.c) && c.cmds.length < 32) c.cmds.push(...m.c.slice(0, 8).map((v) => int(v, 0, CMD_MAX)));
        break;
      case 'hash': {
        if (!playing) break;
        const k = int(m.k, 0, 1e7), h = int(m.h, 0, 2 ** 32), prev = this.hashes.get(k);
        if (prev === undefined) { this.hashes.set(k, h); if (this.hashes.size > 20) this.hashes.delete(this.hashes.keys().next().value!); } else if (prev !== h && !this.warned) { this.warned = true; for (const q of this.members) this.send(q, { t: 'desync' }); }
        break;
      }
    }
  }
}
