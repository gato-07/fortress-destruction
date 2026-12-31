import { expect, it } from 'vitest';
import { B, spot } from '../src/sim/build.ts';
import { explode, hurtModule, touchUnit } from '../src/sim/combat.ts';
import type { Module, Sim } from '../src/sim/sim.ts';
import { BTN, type Unit } from '../src/sim/unit.ts';
import { M } from '../src/sim/materials.ts';
import { VEHICLE } from '../src/sim/vehicles.ts';
import { W } from '../src/sim/weapons.ts';
import { cmd, field, last, run } from './helpers.ts';

const enemy = { owner: 1, team: 1, w: W.COHETES, sever: 1 };
const ride = (id: number): { s: Sim; u: Unit; m: Module; i: number } => {
  const { s, u } = field(); u.gold = 20000; cmd(s, u, id, 10, -4); const m = last(s);
  expect(VEHICLE[m.type]).toBeDefined();
  run(s, 30); run(s, 1, () => ({ b: BTN.USE })); expect(u.seat).toBe(s.modules.length - 1); run(s, 2);
  return { s, u, m, i: s.modules.length - 1 };
};

it('el helicóptero despega, avanza y solo se sale con F', () => {
  const { s, u, m } = ride(B.HELICOPTERO), x0 = m.x, y0 = m.y;
  run(s, 90, () => ({ b: BTN.JUMP | BTN.RIGHT }));
  expect(m.y).toBeLessThan(y0 - 100); expect(m.x).toBeGreaterThan(x0 + 150); expect(u.x).toBe(m.x); expect(u.seat).toBeGreaterThan(-1);
  run(s, 1, () => ({ b: BTN.USE })); expect(u.seat).toBe(-1);
  const hp = m.hp; run(s, 400); expect(m.y).toBeGreaterThan(y0 - 30); expect(m.hp).toBe(hp); // sin piloto baja sin romperse
});
it('dispara cohetes contados y los repone en casa', () => {
  const { s, m } = ride(B.HELICOPTERO); m.x = 900; let booms = 0;
  run(s, 60, () => ({ b: BTN.JUMP }));
  run(s, 500, () => { booms += s.events.filter((e) => e.t === 'boom').length; return { b: BTN.DIG, x: m.x + 200, y: s.terrain.ground }; });
  expect(m.ammo).toBe(0); expect(booms).toBe(8);
  m.x = 640; run(s, 1200); expect(m.ammo).toBe(8);
});
it('el zepelín suelta bombas justo debajo', () => {
  const { s, m } = ride(B.ZEPELIN), at: number[] = [];
  run(s, 220, () => ({ b: BTN.JUMP })); m.x = 950; run(s, 1, () => ({ b: BTN.FIRE })); expect(m.ammo).toBe(VEHICLE.zepelin!.ammo - 1);
  run(s, 200, () => { for (const e of s.events) if (e.t === 'boom') at.push(e.x); return {}; });
  expect(at).toHaveLength(1); expect(Math.abs(at[0]! - m.x)).toBeLessThan(12);
});
it('protege a quien va dentro y lo expulsa malherido al reventar', () => {
  const { s, u, m, i } = ride(B.HELICOPTERO), hp0 = m.hp; u.protect = 0;
  explode(s, m.x, m.y - 10, 20, 0, 60, enemy);
  expect(u.hp).toBe(100); expect(m.hp).toBeLessThan(hp0); expect(touchUnit(s, u, u.x, u.y - 10)).toBe(0);
  const gold = s.units[1]!.gold; hurtModule(s, i, 9999, enemy);
  expect(u.seat).toBe(-1); expect(u.hp).toBeLessThan(80); expect(s.units[1]!.gold).toBeGreaterThan(gold + 300);
});
it('no se puede desmontar con alguien dentro, y dañado devuelve menos', () => {
  const { s, u, m } = ride(B.HELICOPTERO);
  expect(spot(s, s.units[1]!, B.QUITAR, false, m.x, m.y - 8).deny).not.toBe('');
  run(s, 1, () => ({ b: BTN.USE })); m.hp = m.max / 2; m.hitT = s.tick; const g = u.gold; cmd(s, u, B.QUITAR, m.x - u.x, -8);
  expect(m.gone).toBe(true); expect(u.gold - g).toBeGreaterThan(1100); expect(u.gold - g).toBeLessThan(1200);
});
it('el topo excava varias veces más rápido que el taladro y deja un túnel por el que se cabe', () => {
  const dig = (mole: boolean): number => {
    const { s, u } = mole ? ride(B.TOPO) : field(), t = s.terrain;
    if (!mole) { u.inv.push({ id: W.TALADRO, ammo: 0, rl: 0 }); run(s, 40); }
    for (let x = 740; x < 1500; x++) for (let y = t.ground - 90; y < t.ground; y++) t.set(x, y, y < t.ground - 60 ? M.DIRT : M.STONE);
    run(s, 300, (q) => ({ b: BTN.RIGHT | (mole ? 0 : BTN.DIG), x: q.x + 60, y: q.y - 12 }));
    for (let x = 760; mole && x < u.x - 20; x += 5) expect(s.boxFree(x, last(s).y, 0)).toBe(true);
    return u.x - 740;
  };
  const m = dig(true), d = dig(false);
  expect(d).toBeGreaterThan(20); expect(m).toBeGreaterThan(d * 2.5);
});
it('el topo baja, sube y no rompe la fortaleza propia', () => {
  const { s, m } = ride(B.TOPO), y0 = m.y, x0 = m.x;
  run(s, 90, () => ({ b: BTN.DOWN | BTN.RIGHT })); expect(m.y).toBeGreaterThan(y0 + 60); expect(m.x).toBeGreaterThan(x0 + 60);
  run(s, 150, () => ({ b: BTN.JUMP | BTN.RIGHT })); expect(m.y).toBeLessThan(y0 + 12);
  const wall = (): number => { let n = 0; for (let y = 0; y < s.terrain.h; y++) for (let x = 0; x < 560; x++) if (s.terrain.get(x, y) >= M.BRICK) n++; return n; }, w0 = wall();
  run(s, 500, () => ({ b: BTN.LEFT })); expect(wall()).toBeGreaterThan(w0 * 0.99);
});
it('chocar a toda velocidad lo daña', () => {
  const { s, m } = ride(B.HELICOPTERO); run(s, 40, () => ({ b: BTN.JUMP })); const x = Math.floor(m.x) + 160;
  for (let y = 0; y < s.terrain.ground; y++) for (let k = 0; k < 12; k++) s.terrain.set(x + k, y, M.CONCRETE);
  run(s, 90, () => ({ b: BTN.RIGHT })); expect(m.hp).toBeLessThan(m.max); expect(m.hp).toBeGreaterThan(m.max * 0.7); expect(m.x).toBeLessThan(x);
});
