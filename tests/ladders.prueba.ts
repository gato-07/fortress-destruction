import { expect, it } from 'vitest';
import { B } from '../src/sim/build.ts';
import { M } from '../src/sim/materials.ts';
import { BTN } from '../src/sim/unit.ts';
import { cmd, field, make, run } from './helpers.ts';

for (const f of [0, 1, 2]) it(`las escaleras de la fortaleza ${f} y de las ruinas se suben y se bajan sin mochila`, () => {
  for (const seed of [1, 2, 3]) {
    const s = make({ seed, forts: [f, f] }), u = s.units[0]!;
    for (const l of s.ladders.filter((q) => q.x < s.terrain.w / 2)) {
      const go = (y: number, b: number): number => { u.x = l.x + 0.5; u.y = y; u.vx = 0; u.vy = 0; u.climb = false; u.ground = true; u.jumpHeld = false; run(s, 130, () => ({ b })); run(s, 14); return u.y; };
      expect(go(l.y1, BTN.JUMP), `subir ${l.x} ${l.y0}`).toBe(l.y0); expect(go(l.y0, BTN.DOWN), `bajar ${l.x} ${l.y0}`).toBe(l.y1);
    }
    expect(u.hp).toBe(100);
  }
});
it('una escalera de mano se construye, se trepa, se deja quieto y se salta de ella', () => {
  const { s, u } = field(); cmd(s, u, B.ESCALA, 40, -20); expect(s.terrain.get(u.x + 40, u.y - 20)).toBe(M.LADDER);
  const y = u.y; u.x += 40; run(s, 12, () => ({ b: BTN.JUMP })); expect(u.climb).toBe(true); expect(u.y).toBeLessThan(y - 14);
  const at = u.y; run(s, 30); expect(u.y).toBe(at); const x = u.x; run(s, 8, () => ({ b: BTN.JUMP | BTN.RIGHT })); expect(u.climb).toBe(false); expect(u.x).toBeGreaterThan(x + 6);
});
