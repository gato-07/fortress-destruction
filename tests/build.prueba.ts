import { describe, expect, it } from 'vitest';
import { B, BUILDS, encodeBuild, spot } from '../src/sim/build.ts';
import { explode } from '../src/sim/combat.ts';
import { M } from '../src/sim/materials.ts';
import { CMD_MAX } from '../src/sim/unit.ts';
import { cmd, field, last, run } from './helpers.ts';

describe('construcción', () => {
  it('cada pieza se coloca, cuesta lo suyo y se sostiene', () => {
    for (const d of BUILDS) {
      if (d.kind === 'quitar') continue;
      const { s, u } = field(), g = u.gold, rev = s.terrain.rev, n = s.modules.length;
      expect(encodeBuild(d.id, true, 2111, 767)).toBeLessThan(CMD_MAX);
      cmd(s, u, d.id, 50, d.foot ? -d.h / 2 : -4, true);
      expect(g - u.gold, d.name).toBeGreaterThan(d.price - 1);
      if (d.kind === 'maquina') expect(s.modules.length, d.name).toBe(n + 1); else expect(s.terrain.rev, d.name).toBeGreaterThan(rev);
      run(s, 60);
      expect(s.chunks.length, d.name).toBe(0);
    }
  });
  it('rechaza lo que flota, lo lejano, lo que aplasta a alguien y lo que no se puede pagar', () => {
    const { s, u } = field(), t = s.terrain;
    const why = (id: number, dx: number, dy: number): string => spot(s, u, id, false, u.x + dx, u.y + dy).deny;
    expect(why(B.LOSA, 40, -70)).toBe('Necesita apoyo'); expect(why(B.MURO, 300, -16)).toBe('Demasiado lejos');
    expect(why(B.HORMIGON, 0, -20)).toBe('Hay alguien en medio'); expect(why(B.MURO, 40, 40)).toBe('No cabe');
    expect(why(B.CANON, 40, 40)).toBe('No cabe'); expect(why(B.MURO, 40, -16)).toBe('');
    u.gold = 5; expect(why(B.MURO, 40, -16)).toBe('Falta oro');
    const rev = t.rev; cmd(s, u, B.MURO, 40, -16); expect(t.rev).toBe(rev);
    u.gold = 9000; u.x = s.gates[1] + 40; u.y = 420; expect(why(B.CANON, 20, 0)).not.toBe('');
  });
  it('órdenes imposibles no rompen nada', () => {
    const { s, u } = field(), h = s.modules.length;
    for (const c of [10000, 10001 + 31 * 524288, CMD_MAX, 9999, 3001]) s.step([{ b: 0, x: 0, y: 0, c: [c] }]);
    expect(s.modules.length).toBe(h); expect(Number.isFinite(u.x + u.gold)).toBe(true);
  });
  it('respeta el máximo por equipo, reutiliza huecos y desmontar devuelve la mitad', () => {
    const { s, u } = field();
    for (const dx of [40, 90, -60]) { run(s, 12); cmd(s, u, B.CANON, dx, -4); }
    const mine = s.modules.filter((m) => m.built); expect(mine.length).toBe(2);
    run(s, 12); const g = u.gold, n = s.modules.length;
    cmd(s, u, B.QUITAR, mine[0]!.x - u.x, -8); expect(u.gold).toBeGreaterThan(g + 224); expect(mine[0]!.hp).toBe(0);
    run(s, 12); cmd(s, u, B.TRAMPOLIN, -60, -4); expect(s.modules.length).toBe(n); expect(last(s).hp).toBeGreaterThan(0);
  });
  it('un muro construido se puede destruir y reparar', () => {
    const { s, u } = field(), t = s.terrain; cmd(s, u, B.HORMIGON, 50, -20);
    expect(t.get(u.x + 50, u.y - 10)).toBe(M.CONCRETE);
    explode(s, u.x + 50, u.y - 10, 20, 900, 0, { owner: -1, team: -1, w: -1, sever: 0 });
    expect(t.get(u.x + 50, u.y - 10)).not.toBe(M.CONCRETE);
    run(s, 200); t.repair(u.x + 50, u.y - 10, 15, () => false); expect(t.get(u.x + 50, u.y - 10)).toBe(M.CONCRETE);
  });
});
