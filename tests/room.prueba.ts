import { expect, it } from 'vitest';
import { Room } from '../src/net/room.ts';
import { decodeInput, encodeInput, FrameReader, FrameWriter, type Frame, type TurnInput } from '../src/net/wire.ts';
import type { ClientMsg, ServerMsg } from '../src/protocol.ts';
import { Sim } from '../src/sim/sim.ts';
import { B, encodeBuild } from '../src/sim/build.ts';
import { BTN, CMD_BUY, CMD_MAX } from '../src/sim/unit.ts';
import { W } from '../src/sim/weapons.ts';

const newRoom = (): Room => new Room('ABCD', 'v1', (ms, fn) => { const t = setInterval(fn, ms); return () => clearInterval(t); });
class Peer {
  log: ServerMsg[] = []; frames: Frame[] = []; bytes = 0; private reader = new FrameReader(0); closed = false; queued = 0; private port: ReturnType<Room['attach']>;
  constructor(room: Room) { this.port = room.attach({ send: (s) => {
    if (typeof s !== 'string') { this.bytes += s.byteLength; this.frames.push(this.reader.read(s)); return; }
    const m = JSON.parse(s) as ServerMsg; if (m.t === 'start') this.reader = new FrameReader(m.cfg.players.filter((p) => !p.bot).length); this.log.push(m);
  }, close: () => { this.closed = true; }, backlog: () => this.queued }); }
  send(m: ClientMsg | string): void { this.port.receive(typeof m === 'string' ? m : JSON.stringify(m)); }
  input(i: TurnInput): void { this.port.receive(encodeInput(i)); }
  raw(b: ArrayBuffer): void { this.port.receive(b); }
  async frame(ok: (f: Frame) => boolean): Promise<Frame> { for (let i = 0; i < 400; i++) { const f = this.frames.find(ok); if (f) return f; await new Promise((r) => setTimeout(r, 10)); } throw new Error('sin turno'); }
  leave(): void { this.port.gone(); }
  async until<T extends ServerMsg['t']>(t: T, ok: (m: Extract<ServerMsg, { t: T }>) => boolean = () => true): Promise<Extract<ServerMsg, { t: T }>> {
    for (let i = 0; i < 400; i++) { const m = this.log.findLast((q) => q.t === t && ok(q as Extract<ServerMsg, { t: T }>)); if (m) return m as Extract<ServerMsg, { t: T }>; await new Promise((r) => setTimeout(r, 10)); }
    throw new Error(`sin mensaje ${t}`);
  }
}
const replay = (p: Peer, frames: number): Sim => {
  const s = new Sim((p.log.find((m) => m.t === 'start') as Extract<ServerMsg, { t: 'start' }>).cfg);
  for (const f of p.frames.slice(0, frames)) { for (const id of f.l) s.makeBot(id); s.step(f.i); s.step(f.i.map(({ b, x, y }) => ({ b, x, y }))); }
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
  a.raw(new ArrayBuffer(3)); a.raw(new ArrayBuffer(400)); // ilegibles: se ignoran
  a.input({ b: BTN.RIGHT, x: 600, y: 300, c: [CMD_BUY + W.FUSIL, encodeBuild(B.TRAMPOLIN, false, 200, 436)] }); b.input({ b: BTN.LEFT | BTN.FIRE, x: 200, y: 300 });
  await new Promise((r) => setTimeout(r, 900));
  b.leave(); const n = b.frames.length;
  expect(n).toBeGreaterThan(20);
  const sa = replay(a, n), sb = replay(b, n);
  expect(sa.hash()).toBe(sb.hash()); expect(sa.units[0]!.owns(W.FUSIL)).toBeTruthy(); expect(sa.modules.some((m) => m.built && m.type === 'trampolin')).toBe(true); expect(sa.units[1]!.x).toBeLessThan(2112 - 190);
  await a.frame((f) => f.l[0] === 1);
  expect(a.bytes / a.frames.length).toBeLessThan(8); // solo viaja lo que cambia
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
  all[3]!.queued = 2 << 20; await all[0]!.frame((f) => f.l[0] === 3); expect(all[3]!.closed).toBe(true);
  all[0]!.send({ t: 'again' }); await all[1]!.until('lobby', (m) => m.players.length === 6);
  room.close();
});

it('cada equipo elige su fortaleza, y se puede cambiar entre partidas', async () => {
  const room = newRoom(), a = new Peer(room), cfg = { biome: 0, forts: [1, 1] as [number, number], size: 1, skill: 1, gold: 300 }; a.send({ t: 'join', name: 'A', v: 'v1' });
  a.send({ t: 'cfg', cfg }); await a.until('lobby', (m) => m.cfg.forts[1] === 1); // sin rivales decide el anfitrión
  const b = new Peer(room); b.send({ t: 'join', name: 'B', v: 'v1' }); b.send({ t: 'fort', fort: 2 });
  expect((await a.until('lobby', (m) => m.cfg.forts[1] === 2)).cfg.forts).toEqual([1, 2]);
  a.send({ t: 'cfg', cfg: { ...cfg, forts: [0, 0], gold: 1500 } });
  expect((await b.until('lobby', (m) => m.cfg.gold === 1500)).cfg.forts).toEqual([0, 2]);
  a.send({ t: 'start' }); expect((await b.until('start')).cfg.forts).toEqual([0, 2]); b.send({ t: 'fort', fort: 1 });
  a.send({ t: 'again' }); expect((await b.until('lobby', (m) => m.cfg.gold === 1500)).cfg.forts).toEqual([0, 2]); // en partida no cambia
  b.log = []; b.send({ t: 'fort', fort: 77 }); expect((await b.until('lobby')).cfg.forts).toEqual([0, 2]); b.send({ t: 'fort', fort: 0 }); await b.until('lobby', (m) => m.cfg.forts[1] === 0);
  room.close();
});

it('los turnos binarios se leen igual que se escribieron', () => {
  const w = new FrameWriter(8), r = new FrameReader(8); let q = 7;
  const rnd = (n: number): number => { q = (Math.imul(q, 1103515245) + 12345) >>> 0; return (q >>> 8) % n; };
  let i: TurnInput[] = Array.from({ length: 8 }, () => ({ b: 0, x: 0, y: 0 }));
  for (let k = 0; k < 500; k++) {
    i = i.map((p) => (rnd(3) ? { b: p.b, x: p.x, y: p.y } : { b: rnd(2048), x: rnd(6001) - 2000, y: rnd(6001) - 2000, ...(rnd(2) ? { c: Array.from({ length: 1 + rnd(8) }, () => rnd(CMD_MAX + 1)) } : {}) }));
    const f = { i, l: rnd(9) ? [] : [rnd(8)] }; expect(r.read(w.write(f))).toEqual(f);
  }
  expect(w.write({ i: i.map(({ b, x, y }) => ({ b, x, y })), l: [] }).byteLength).toBe(3);
  expect(decodeInput(encodeInput({ b: 5000, x: 1e9, y: NaN, c: Array(20).fill(CMD_MAX) }))).toEqual({ b: 5000 & 2047, x: 4000, y: 0, c: Array(8).fill(CMD_MAX) });
  for (const n of [0, 6, 8, 43]) expect(decodeInput(new ArrayBuffer(n))).toBeNull();
});
