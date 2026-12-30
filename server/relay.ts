import { randomInt } from 'node:crypto';
import type { Server } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import { CMD_MAX } from '../src/sim/unit.ts';
import { BOT_NAMES, MAX_PER_TEAM, TURN_MS, type ClientMsg, type LobbyPlayer, type RoomConfig, type ServerMsg, type WireInput } from '../src/protocol.ts';

// El servidor no simula: ordena las entradas de cada turno y las reparte. Todos los
// clientes ejecutan la misma simulación determinista.
interface Client { ws: WebSocket; id: number; name: string; team: 0 | 1; room: Room | null; slot: number; cur: WireInput; pending: number; cmds: number[]; alive: boolean }
interface Room { code: string; clients: Client[]; host: number; cfg: RoomConfig; timer: NodeJS.Timeout | null; slots: number; left: number[]; hashes: Map<number, number>; warned: boolean }

const int = (v: unknown, a: number, b: number, d = a): number => (typeof v === 'number' && Number.isFinite(v) ? Math.max(a, Math.min(b, Math.round(v))) : d);
const cleanName = (v: unknown): string => (typeof v === 'string' ? v.replace(/[^\p{L}\p{N} _.-]/gu, '').trim().slice(0, 12) : '') || 'Jugador';
const cleanCfg = (c: Partial<RoomConfig> | undefined): RoomConfig => ({
  biome: int(c?.biome, 0, 2), forts: [int(c?.forts?.[0], 0, 2), int(c?.forts?.[1], 0, 2)], size: int(c?.size, 1, MAX_PER_TEAM, 2), skill: int(c?.skill, 0, 2, 1), gold: int(c?.gold, 0, 5000, 300),
});

export function attachRelay(server: Server): () => void {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 }), rooms = new Map<string, Room>(), clients = new Set<Client>();
  let ids = 1;
  const send = (c: Client, m: ServerMsg | string): void => { if (c.ws.readyState === 1) c.ws.send(typeof m === 'string' ? m : JSON.stringify(m)); };

  server.on('upgrade', (req, socket, head) => {
    if (new URL(req.url ?? '/', 'http://x').pathname !== '/ws') return; // el resto (p. ej. HMR de Vite) no es nuestro
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws));
  });

  const lobby = (r: Room): void => {
    const players: LobbyPlayer[] = r.clients.map(({ id, name, team }) => ({ id, name, team }));
    for (const c of r.clients) send(c, { t: 'lobby', room: r.code, you: c.id, host: r.host, players, cfg: r.cfg });
  };
  const stop = (r: Room): void => { if (r.timer) clearInterval(r.timer); r.timer = null; };
  const count = (r: Room, team: number): number => r.clients.filter((c) => c.team === team).length;

  const enter = (c: Client, r: Room): void => { c.team = count(r, 0) <= count(r, 1) ? 0 : 1; c.room = r; r.clients.push(c); r.cfg.size = Math.max(r.cfg.size, count(r, 0), count(r, 1)); lobby(r); };
  const leave = (c: Client): void => {
    const r = c.room; c.room = null;
    if (!r) return;
    r.clients = r.clients.filter((q) => q !== c);
    if (!r.clients.length) { stop(r); rooms.delete(r.code); return; }
    if (r.host === c.id) r.host = r.clients[0]!.id;
    if (r.timer) { r.left.push(c.slot); for (const q of r.clients) send(q, { t: 'host', host: r.host }); } else lobby(r);
  };

  const start = (r: Room): void => {
    const names = [...BOT_NAMES], players = r.clients.map((c, i) => { c.slot = i; c.cur = [0, 0, 0]; c.cmds = []; c.pending = 0; return { name: c.name, team: c.team, bot: false, skill: 1 }; });
    const size = Math.max(r.cfg.size, count(r, 0), count(r, 1));
    for (const team of [0, 1] as const) for (let k = count(r, team); k < size; k++) players.push({ name: names.shift()!, team, bot: true, skill: r.cfg.skill });
    r.slots = r.clients.length; r.left = []; r.hashes.clear(); r.warned = false;
    const cfg = { seed: randomInt(1, 2 ** 31), biome: r.cfg.biome, forts: r.cfg.forts, players, startGold: r.cfg.gold };
    for (const c of r.clients) send(c, { t: 'start', cfg, slot: c.slot });
    let turns = 0; const t0 = performance.now();
    r.timer = setInterval(() => {
      // Compensa la deriva del temporizador sin acumular más de unos pocos turnos por disparo.
      for (let k = 0; k < 5 && turns * TURN_MS < performance.now() - t0; k++, turns++) {
        const i: WireInput[] = Array.from({ length: r.slots }, () => [0, 0, 0]);
        for (const c of r.clients) { const cmds = c.cmds.splice(0, 8); i[c.slot] = [c.pending | c.cur[0], c.cur[1], c.cur[2], ...(cmds.length ? [cmds] as const : [])] as WireInput; c.pending = 0; }
        const l = r.left.splice(0), msg = JSON.stringify({ t: 'f', i, ...(l.length ? { l } : {}) } satisfies ServerMsg);
        for (const c of r.clients) if (c.ws.bufferedAmount > 1 << 20) c.ws.terminate(); else send(c, msg);
      }
    }, TURN_MS / 2);
  };

  const handle = (c: Client, m: ClientMsg): void => {
    const r = c.room;
    if (m.t === 'create' || m.t === 'join') {
      if (r) return;
      c.name = cleanName(m.name);
      if (m.t === 'create') {
        if (rooms.size >= 200) { send(c, { t: 'err', m: 'El servidor está lleno' }); return; }
        let code = '';
        do code = Array.from({ length: 4 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ'[randomInt(24)]).join(''); while (rooms.has(code));
        const room: Room = { code, clients: [], host: c.id, cfg: cleanCfg(undefined), timer: null, slots: 0, left: [], hashes: new Map(), warned: false };
        rooms.set(code, room); enter(c, room); return;
      }
      const room = rooms.get(String(m.room).toUpperCase());
      if (!room) send(c, { t: 'err', m: 'No existe ninguna sala con ese código' });
      else if (room.timer) send(c, { t: 'err', m: 'Esa partida ya ha empezado' });
      else if (room.clients.length >= MAX_PER_TEAM * 2) send(c, { t: 'err', m: 'La sala está llena' });
      else enter(c, room);
      return;
    }
    if (!r) return;
    const host = r.host === c.id;
    switch (m.t) {
      case 'team': { const team = m.team === 1 ? 1 : 0; if (!r.timer && team !== c.team && count(r, team) < MAX_PER_TEAM) { c.team = team; r.cfg.size = Math.max(r.cfg.size, count(r, team)); lobby(r); } break; }
      case 'cfg': if (host && !r.timer) { r.cfg = cleanCfg(m.cfg); r.cfg.size = Math.max(r.cfg.size, count(r, 0), count(r, 1)); lobby(r); } break;
      case 'start': if (host && !r.timer) start(r); break;
      case 'again': if (host && r.timer) { stop(r); lobby(r); } break;
      case 'in':
        if (!r.timer) break;
        c.pending |= int(m.b, 0, 2047); c.cur = [int(m.b, 0, 2047), int(m.x, -2000, 4000, 0), int(m.y, -2000, 4000, 0)];
        if (Array.isArray(m.c) && c.cmds.length < 32) c.cmds.push(...m.c.slice(0, 8).map((v) => int(v, 0, CMD_MAX)));
        break;
      case 'hash': {
        if (!r.timer) break;
        const k = int(m.k, 0, 1e7), h = int(m.h, 0, 2 ** 32), prev = r.hashes.get(k);
        if (prev === undefined) { r.hashes.set(k, h); if (r.hashes.size > 20) r.hashes.delete(r.hashes.keys().next().value!); } else if (prev !== h && !r.warned) { r.warned = true; for (const q of r.clients) send(q, { t: 'desync' }); }
        break;
      }
    }
  };

  wss.on('connection', (ws: WebSocket) => {
    const c: Client = { ws, id: ids++, name: '', team: 0, room: null, slot: 0, cur: [0, 0, 0], pending: 0, cmds: [], alive: true };
    clients.add(c);
    ws.on('message', (d) => { let m: ClientMsg; try { m = JSON.parse(String(d)) as ClientMsg; } catch { return; } if (m && typeof m === 'object') handle(c, m); });
    ws.on('pong', () => { c.alive = true; }); ws.on('error', () => ws.terminate()); ws.on('close', () => { clients.delete(c); leave(c); });
  });
  const beat = setInterval(() => { for (const c of clients) { if (!c.alive) c.ws.terminate(); else { c.alive = false; c.ws.ping(); } } }, 15000);
  return () => { clearInterval(beat); for (const r of rooms.values()) stop(r); for (const c of clients) c.ws.terminate(); wss.close(); };
}
