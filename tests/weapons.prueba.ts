import { expect, it } from 'vitest';
import { BTN, CMD_BUY } from '../src/sim/unit.ts';
import { W, WEAPONS } from '../src/sim/weapons.ts';
import { make, run } from './helpers.ts';

it('todas las armas se compran, se disparan y no rompen la partida', () => {
  const s = make(), u = s.units[0]!;
  WEAPONS.forEach((w, i) => {
    if (w.kind === 'machine') return; // las prueban las máquinas
    // Misma partida para todas: cada arma estrena un tramo del mapa.
    s.crates = []; u.inv.length = 2; u.cur = 1; u.armor = 0; u.helmet = false;
    u.gold = 9999; u.x = 100; u.y = 442; u.body = null; u.hp = 60; u.protect = 9999; u.vx = 0; u.vy = 0;
    if (w.id === W.TORRETAS) s.modules.find((m) => m.team === 0 && m.type === 'torreta')!.hp = 50;
    if (w.price) { s.step([{ b: 0, x: 0, y: 0, c: [CMD_BUY + w.id] }]); expect(u.gold, w.name).toBeLessThan(9999); }
    if (w.kind === 'upgrade') return;
    u.x = 620 + i * 26; u.y = 330; run(s, 60); s.select(u, u.inv.findIndex((q) => q.id === w.id)); run(s, 12);
    const ammo = u.owns(w.id)!.ammo, seen = new Set<string>(), rev = s.terrain.rev;
    run(s, 330, (q) => { for (const e of s.events) seen.add(e.t); u.protect = 99; return { b: s.tick % 40 < 20 ? BTN.FIRE : BTN.DETONATE, x: q.x + 60, y: q.y + (w.kind === 'proj' ? -30 : 0) }; });
    expect(Number.isFinite(u.x + u.y + u.hp + u.gold), w.name).toBe(true);
    if (w.kind === 'repair') return; // tiene su propia prueba
    expect(seen.has('shot') || seen.has('dig') || seen.has('siren'), w.name).toBe(true);
    if (w.pack) expect(u.owns(w.id)?.ammo ?? 0, w.name).toBeLessThan(ammo);
    if (!['saw', 'flame'].includes(w.kind) && w.id !== W.MINA) expect(s.terrain.rev, w.name).toBeGreaterThan(rev);
  });
});
