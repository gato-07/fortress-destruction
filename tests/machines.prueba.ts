import { expect, it } from 'vitest';
import { B, muzzle } from '../src/sim/build.ts';
import { ballistic } from '../src/sim/bots.ts';
import { hurtModule } from '../src/sim/combat.ts';
import type { Module, Sim } from '../src/sim/sim.ts';
import { BTN, type Unit } from '../src/sim/unit.ts';
import { W } from '../src/sim/weapons.ts';
import { cmd, field, last, run } from './helpers.ts';

const sit = (id: number): { s: Sim; u: Unit; m: Module } => {
  const { s, u } = field(); cmd(s, u, id, 10, -4); const m = last(s);
  run(s, 60); run(s, 1, () => ({ b: BTN.USE })); expect(u.seat).toBe(s.modules.length - 1); run(s, 2);
  return { s, u, m };
};
it('el cañón lanza al jugador, que revienta donde cae y sobrevive', () => {
  const { s, u, m } = sit(B.CANON), x0 = u.x, seen = new Set<string>();
  run(s, 1, () => ({ b: BTN.FIRE, x: m.x + 240, y: m.y - 180 }));
  expect(u.fly).toBeGreaterThan(0); expect(u.seat).toBe(-1);
  let far = 0;
  run(s, 400, (q) => { for (const e of s.events) seen.add(e.t); far = Math.max(far, q.x - x0); return {}; });
  expect(far).toBeGreaterThan(300); expect(seen.has('boom')).toBe(true); expect(u.fly).toBe(0); expect(u.alive).toBe(true); expect(u.body).toBeNull();
});
it('en vuelo se puede cortar con el salto', () => {
  const { s, u, m } = sit(B.CANON); run(s, 1, () => ({ b: BTN.FIRE, x: m.x + 240, y: m.y - 180 })); run(s, 20); run(s, 1, () => ({ b: BTN.JUMP }));
  expect(u.fly).toBe(0); expect(u.body).toBeNull();
});
it('el mortero acierta donde marca la trayectoria', () => {
  const { s, u, m } = sit(B.MORTERO), tx = 950, a = ballistic(tx - m.x, 6, 10, 0.13, true)!;
  run(s, 2); const ax = m.x + Math.cos(a) * 200, ay = m.y - 6 + Math.sin(a) * 200;
  expect(muzzle(m, ax, ay).v).toBeCloseTo(10, 1);
  let hit = -1; run(s, 1, () => ({ b: BTN.FIRE, x: ax, y: ay }));
  run(s, 300, () => { const e = s.events.find((q) => q.t === 'boom'); if (e && hit < 0) hit = e.x; return { x: ax, y: ay }; });
  expect(Math.abs(hit - tx)).toBeLessThan(45); expect(u.seat).toBeGreaterThan(-1);
});
it('la ametralladora se calienta, y al destruirla el tirador queda libre', () => {
  const { s, u, m } = sit(B.NIDO); let steam = false;
  run(s, 400, () => { steam ||= s.events.some((e) => e.t === 'steam'); return { b: BTN.FIRE }; });
  expect(steam).toBe(true);
  hurtModule(s, s.modules.indexOf(m), 9999, { owner: 1, team: 1, w: W.COHETES, sever: 1 }); run(s, 200); expect(u.seat).toBe(-1);
});
it('trampolín, extractor y torreta hacen su trabajo', () => {
  const { s, u } = field(); cmd(s, u, B.TRAMPOLIN, 0, -2); const y0 = u.y; let top = y0;
  run(s, 60, (q) => { top = Math.min(top, q.y); return {}; }); expect(y0 - top).toBeGreaterThan(90); expect(u.hp).toBe(100);
  const f = field(); cmd(f.s, f.u, B.EXTRACTOR, 40, -4); const g = f.u.gold; run(f.s, 600); expect(f.u.gold - g).toBeGreaterThan(80);
  const k = field(), e = k.s.units[1]!; cmd(k.s, k.u, B.TORRETA, 40, -4); e.x = k.u.x + 160; e.y = k.s.terrain.ground; e.protect = 0; run(k.s, 200); expect(e.hp).toBeLessThan(100);
});
