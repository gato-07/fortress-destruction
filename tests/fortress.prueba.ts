import { describe, expect, it } from 'vitest';
import { FORT_W } from '../src/sim/fortress.ts';
import { M } from '../src/sim/materials.ts';
import { buildWorld } from '../src/sim/world.ts';
import { BTN } from '../src/sim/unit.ts';
import { make, run } from './helpers.ts';

describe('fortalezas', () => {
  for (const f of [0, 1, 2]) {
    it(`la ${f} se sostiene sola con margen y se puede salir andando`, () => {
      const s = make({ forts: [f, f] }), before = buildWorld(5, [f, f]).terrain.mat;
      s.terrain.supportDirty = true;
      run(s, 30);
      expect(s.chunks.length).toBe(0); expect(s.terrain.mat).toEqual(before); expect(s.terrain.stress).toBeLessThan(0.85);
      const hp = s.modules.map((m) => m.hp);
      run(s, 420, () => ({ b: BTN.RIGHT }));
      expect(s.units[0]!.x).toBeGreaterThan(FORT_W);
      expect(s.modules.map((m) => m.hp)).toEqual(hp);
      const t = make({ forts: [f, f] });
      for (let i = 0; i < 420; i++) t.step([null, { b: BTN.LEFT, x: 0, y: 300 }]);
      expect(t.units[1]!.x).toBeLessThan(t.terrain.w - FORT_W);
    });
  }
  it('la puerta frena al enemigo y deja pasar al dueño', () => {
    const s = make(), u = s.units[1]!;
    u.x = s.gates[0] + 30; u.y = 400; u.protect = 9999;
    for (let i = 0; i < 200; i++) s.step([null, { b: BTN.LEFT, x: 0, y: 300 }]);
    expect(u.x).toBeGreaterThan(s.gates[0]);
  });
  it('al quitarle la base, la Aguja se derrumba y el núcleo cae con ella', () => {
    const s = make({ forts: [2, 0] }), t = s.terrain, y0 = s.core(0).y;
    for (let y = t.ground - 117; y < t.ground - 83; y++) for (let x = 182; x < 386; x++) t.set(x, y, M.AIR);
    run(s, 400);
    expect(s.core(0).y).toBeGreaterThan(y0 + 20); expect(s.core(0).hp).toBeLessThan(s.core(0).max);
  });
});
