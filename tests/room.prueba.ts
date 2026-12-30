import { expect, it } from 'vitest';
import { Room } from '../src/net/room.ts';
import type { ClientMsg, ServerMsg } from '../src/protocol.ts';
import { Sim } from '../src/sim/sim.ts';
import { B, encodeBuild } from '../src/sim/build.ts';
import { BTN, CMD_BUY } from '../src/sim/unit.ts';
import { W } from '../src/sim/weapons.ts';

const newRoom = (): Room => new Room('ABCD', 'v1', (ms, fn) => { const t = setInterval(fn, ms); return () => clearInterval(t); });
class Peer {
  log: ServerMsg[] = []; closed = false; queued = 0; private port: ReturnType<Room['attach']>;
  constructor(room: Room) { this.port = room.attach({ send: (s) => { this.log.push(JSON.parse(s) as ServerMsg); }, close: () => { this.closed = true; }, backlog: () => this.queued }); }
  send(m: ClientMsg | string): void { this.port.receive(typeof m === 'string' ? m : JSON.stringify(m)); }
  leave(): void { this.port.gone(); }
  async until<T extends ServerMsg['t']>(t: T, ok: (m: Extract<ServerMsg, { t: T }>) => boolean = () => true): Promise<Extract<ServerMsg, { t: T }>> {
    for (let i = 0; i < 400; i++) { const m = this.log.findLast((q) => q.t === t && ok(q as Extract<ServerMsg, { t: T }>)); if (m) return m as Extract<ServerMsg, { t: T }>; await new Promise((r) => setTimeout(r, 10)); }
    throw new Error(`sin mensaje ${t}`);
  }
}
const replay = (p: Peer, frames: number): Sim => {
  const s = new Sim((p.log.find((m) => m.t === 'start') as Extract<ServerMsg, { t: 'start' }>).cfg);
  for (const f of p.log.filter((m) => m.t === 'f').slice(0, frames)) { for (const id of f.l ?? []) s.makeBot(id); s.step(f.i.map(([b, x, y, c]) => ({ b, x, y, c }))); s.step(f.i.map(([b, x, y]) => ({ b, x, y }))); }
  return s;
};

it('dos clientes reciben los mismos turnos y simulan lo mismo, incluso si uno se va', async () => {
  const room = newRoom(), a = new Peer(room), b = new Peer(room);
  a.send('{{basura'); a.send('null'); a.send({ t: 'join', name: '  <b>Ana</b> ', v: 'v1' });
  b.send({ t: 'join', name: 'Beto', v: 'v1' });
  const l = await a.until('lobby', (m) => m.players.length === 2);
  expect(l.players.map((p) => p.team)).toEqual([0, 1]); expect(l.players[0]!.name).not.toContain('<');
  b.send({ t: 'start' }); a.send({ t: 'cfg', cfg: { biome: 99, forts: [2, -4], size: 1, skill: 1, gold: 1500 } });
  expect((await b.until('lobby', (m) => m.cfg.gold === 1500)).cfg).toEqual({ biome: 2, forts: [2, 0], size: 1, skill: 1, gold: 1500 });
  expect(b.log.some((m) => m.t === 'start')).toBe(false); // solo empieza el anfitrión
  a.send({ t: 'start' });
  expect((await a.until('start')).slot).toBe(0); expect((await b.until('start')).slot).toBe(1);
  a.send({ t: 'in', b: BTN.RIGHT, x: 600, y: 300, c: [CMD_BUY + W.FUSIL, encodeBuild(B.TRAMPOLIN, false, 200, 436)] }); b.send({ t: 'in', b: BTN.LEFT | BTN.FIRE, x: 200, y: 300 });
  await new Promise((r) => setTimeout(r, 900));
  b.leave(); const n = b.log.filter((m) => m.t === 'f').length;
  expect(n).toBeGreaterThan(20);
  const sa = replay(a, n), sb = replay(b, n);
  expect(sa.hash()).toBe(sb.hash()); expect(sa.units[0]!.owns(W.FUSIL)).toBeTruthy(); expect(sa.modules.some((m) => m.built && m.type === 'trampolin')).toBe(true); expect(sa.units[1]!.x).toBeLessThan(2112 - 190);
  await a.until('f', (m) => m.l?.[0] === 1);
  expect(replay(a, 1e9).units[1]!.bot).toBe(true);
  room.close(); expect(a.closed).toBe(true);
}, 20000);

it('rechaza otra versión, la sala llena, la partida empezada y a quien no puede seguir el ritmo', async () => {
  const room = newRoom(), old = new Peer(room); old.send({ t: 'join', name: 'x', v: 'v0' });
  expect((await old.until('err')).m).toContain('versiones');
  const all = Array.from({ length: 9 }, () => new Peer(room)); for (const p of all) p.send({ t: 'join', name: 'x', v: 'v1' });
  expect((await all[8]!.until('err')).m).toContain('llena'); expect((await all[0]!.until('lobby')).players.length).toBe(8);
  all[7]!.leave(); all[0]!.send({ t: 'start' }); all[8]!.send({ t: 'join', name: 'x', v: 'v1' });
  expect((await all[8]!.until('err', (m) => m.m.includes('empezado'))).m).toBeTruthy();
  all[3]!.queued = 2 << 20; await all[0]!.until('f', (m) => m.l?.[0] === 3); expect(all[3]!.closed).toBe(true);
  all[0]!.send({ t: 'again' }); await all[1]!.until('lobby', (m) => m.players.length === 6);
  room.close();
});
