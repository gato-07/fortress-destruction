import { expect, it } from 'vitest';
import { LOOSE, M } from '../src/sim/materials.ts';
import { field, run } from './helpers.ts';

it('lo que cae conserva buena parte de su forma, se posa y no se queda cayendo sin fin', () => {
  const { s } = field(), t = s.terrain, x0 = 900;
  for (let y = t.ground - 150; y < t.ground - 90; y++) for (let x = x0; x < x0 + 80; x++) t.set(x, y, M.BRICK);
  run(s, 400); expect(s.chunks.length).toBe(0);
  let solid = 0, dust = 0, high = t.ground;
  for (let y = 150; y < t.ground; y++) for (let x = x0 - 60; x < x0 + 140; x++) { const m = t.get(x, y); if (m === M.BRICK) { solid++; high = Math.min(high, y); } else if (LOOSE[m]) dust++; }
  expect(solid).toBeGreaterThan(4800 * 0.35); expect(solid).toBeLessThan(4800 * 0.85); expect(dust).toBeGreaterThan(100); expect(t.ground - high).toBeGreaterThan(24);
  t.supportDirty = true; const rev = t.rev; run(s, 60); expect(t.rev).toBe(rev);
});
it('la tierra que se hunde tapa el hueco sin convertirse toda en polvo', () => {
  const { s } = field(), t = s.terrain, g = t.ground;
  for (let y = g + 6; y < g + 90; y++) for (let x = 640; x < 780; x++) t.set(x, y, y < g + 44 ? M.DIRT : M.AIR);
  for (let y = g; y < g + 44; y++) for (const x of [638, 639, 640, 641, 778, 779, 780, 781]) t.set(x, y, M.AIR);
  run(s, 400); let firm = 0;
  for (let y = g; y < g + 90; y++) for (let x = 642; x < 778; x++) if (t.get(x, y) === M.DIRT || t.get(x, y) === M.STONE) firm++;
  expect(firm).toBeGreaterThan(136 * 40 * 0.35); expect(s.chunks.length).toBe(0);
});
