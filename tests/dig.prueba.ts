import { expect, it } from 'vitest';
import { M } from '../src/sim/materials.ts';
import { BTN } from '../src/sim/unit.ts';
import { W } from '../src/sim/weapons.ts';
import { make, run } from './helpers.ts';

it('excavar: la tierra es rápida, la obra lenta y el taladro gana siempre al pico', () => {
  const speed = (mat: number, drill: boolean): number => {
    const s = make(), u = s.units[0]!, t = s.terrain, mid = t.w / 2, Y = t.ground + 100;
    for (let y = Y - 60; y < Y + 40; y++) for (let x = mid + 10; x < mid + 460; x++) t.set(x, y, y >= Y - 22 && y < Y && x > mid + 19 && x < mid + 60 ? M.AIR : mat);
    u.x = mid + 40; u.y = Y; if (drill) u.inv.push({ id: W.TALADRO, ammo: 0, rl: 0 });
    run(s, 480, () => ({ b: BTN.RIGHT | BTN.DIG })); return (u.x - mid - 40) / 8;
  };
  const [p, d] = [false, true].map((k) => [M.DIRT, M.STONE, M.CONCRETE, M.METAL].map((m) => speed(m, k))) as [number[], number[]];
  for (const v of [p, d]) for (let i = 1; i < 4; i++) expect(v[i]!).toBeLessThan(v[i - 1]!);
  p.forEach((v, i) => expect(d[i]! / v).toBeGreaterThan(1.4));
  expect(p[0]).toBeGreaterThan(18); expect(p[0]).toBeLessThan(32); expect(d[2]).toBeLessThan(16);
});
