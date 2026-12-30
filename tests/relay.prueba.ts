import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { attachRelay } from '../server/relay.ts';
import type { ClientMsg, ServerMsg } from '../src/protocol.ts';
import { Sim } from '../src/sim/sim.ts';
import { B, encodeBuild } from '../src/sim/build.ts';
import { BTN, CMD_BUY } from '../src/sim/unit.ts';
import { W } from '../src/sim/weapons.ts';

let server: Server, off: () => void, url = '';
beforeAll(async () => { server = createServer(); off = attachRelay(server); await new Promise<void>((r) => server.listen(0, r)); url = `ws://127.0.0.1:${(server.address() as AddressInfo).port}/ws`; });
afterAll(() => { off(); server.close(); });

class Peer {
  ws = new WebSocket(url); log: ServerMsg[] = [];
  constructor() { this.ws.on('message', (d) => this.log.push(JSON.parse(String(d)) as ServerMsg)); }
  open(): Promise<void> { return new Promise((r) => this.ws.on('open', () => r())); }
  send(m: ClientMsg | string): void { this.ws.send(typeof m === 'string' ? m : JSON.stringify(m)); }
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
  const a = new Peer(), b = new Peer(); await Promise.all([a.open(), b.open()]);
  a.send('{{basura'); a.send('null'); a.send({ t: 'create', name: '  <b>Ana</b> ' });
  const { room } = await a.until('lobby');
  b.send({ t: 'join', name: 'Beto', room: room.toLowerCase() });
  const l = await a.until('lobby', (m) => m.players.length === 2);
  expect(l.players.map((p) => p.team)).toEqual([0, 1]); expect(l.players[0]!.name).not.toContain('<');
  b.send({ t: 'start' }); a.send({ t: 'cfg', cfg: { biome: 99, forts: [2, -4], size: 1, skill: 1, gold: 1500 } });
  expect((await b.until('lobby', (m) => m.cfg.gold === 1500)).cfg).toEqual({ biome: 2, forts: [2, 0], size: 1, skill: 1, gold: 1500 });
  expect(b.log.some((m) => m.t === 'start')).toBe(false); // solo empieza el anfitrión
  a.send({ t: 'start' });
  expect((await a.until('start')).slot).toBe(0); expect((await b.until('start')).slot).toBe(1);
  a.send({ t: 'in', b: BTN.RIGHT, x: 600, y: 300, c: [CMD_BUY + W.FUSIL, encodeBuild(B.TRAMPOLIN, false, 230, 436)] }); b.send({ t: 'in', b: BTN.LEFT | BTN.FIRE, x: 200, y: 300 });
  await new Promise((r) => setTimeout(r, 900));
  b.ws.close(); const n = b.log.filter((m) => m.t === 'f').length;
  expect(n).toBeGreaterThan(20);
  const sa = replay(a, n), sb = replay(b, n);
  expect(sa.hash()).toBe(sb.hash()); expect(sa.units[0]!.owns(W.FUSIL)).toBeTruthy(); expect(sa.modules.some((m) => m.built && m.type === 'trampolin')).toBe(true); expect(sa.units[1]!.x).toBeLessThan(2112 - 190);
  await a.until('f', (m) => m.l?.[0] === 1);
  expect(replay(a, 1e9).units[1]!.bot).toBe(true);
  a.ws.close();
}, 20000);

it('rechaza códigos inexistentes', async () => {
  const p = new Peer(); await p.open(); p.send({ t: 'join', name: 'x', room: 'ZZZZ' });
  expect((await p.until('err')).m).toContain('No existe'); p.ws.close();
});
