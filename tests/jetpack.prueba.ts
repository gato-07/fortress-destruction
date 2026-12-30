import { expect, it } from 'vitest';
import { LIMB } from '../src/sim/body.ts';
import { explode, hurt } from '../src/sim/combat.ts';
import { BTN, PACK_HP } from '../src/sim/unit.ts';
import { loaded, W, WEAPONS } from '../src/sim/weapons.ts';
import { field, make, run } from './helpers.ts';

const foe = { owner: 1, team: 1, w: W.FUSIL, sever: 1 };
it('sin mochila no se vuela; cuesta 2000, vuela y se conserva al morir', () => {
  const { s, u } = field(), y = u.y, top = (): number => { let m = u.y; run(s, 60, (q) => { m = Math.min(m, q.y); return { b: s.tick % 60 < 2 ? 0 : BTN.JUMP }; }); run(s, 200); return y - m; };
  const low = top(); expect(low).toBeGreaterThan(28); expect(low).toBeLessThan(50);
  expect(s.denyBuy(u, W.PROPULSOR)).not.toBe(''); u.x = 100; u.y = 442; u.gold = 1999; expect(s.denyBuy(u, W.PROPULSOR)).toBe('Necesitas la mochila'); expect(s.buy(u, W.MOCHILA)).toBe(false);
  u.gold = 2000; expect(s.buy(u, W.MOCHILA)).toBe(true); expect(u.gold).toBe(0); expect(s.denyBuy(u, W.MOCHILA)).toBe('Ya la llevas');
  u.x = 700; u.y = y; run(s, 40); expect(top()).toBeGreaterThan(low + 40);
  u.protect = 0; u.pack = 9; hurt(s, u, 900, 0, 0, LIMB.HEAD, foe); expect(u.alive).toBe(false); run(s, 520); expect(u.alive).toBe(true); expect(u.pack).toBe(PACK_HP);
});
it('los tiros por la espalda la revientan; los de frente no la tocan', () => {
  const { s, u } = field(); u.pack = PACK_HP; u.protect = 0; u.facing = 1;
  hurt(s, u, 20, -0.5, 0, LIMB.TORSO, foe); expect(u.pack).toBe(PACK_HP);
  u.hp = 100; hurt(s, u, 20, 0.5, 0, LIMB.TORSO, foe); expect(u.pack).toBeLessThan(PACK_HP); expect(u.pack).toBeGreaterThan(0);
  u.hp = 100; s.events = []; for (let i = 0; i < 4 && u.pack > 0; i++) hurt(s, u, 20, 0.5, 0, LIMB.TORSO, foe);
  expect(u.pack).toBe(0); expect(s.events.some((e) => e.t === 'pack')).toBe(true); expect(u.maxFuel).toBe(0); expect(u.alive).toBe(true);
  u.pack = 1; u.hp = 100; explode(s, u.x + 10, u.y - 8, 20, 50, 20, foe); expect(u.pack).toBe(0); run(s, 200); expect(Number.isFinite(u.x + u.y)).toBe(true);
});
it('las armas especiales se agotan, no se pierden y se rellenan por menos dinero', () => {
  const s = make({ startGold: 9000 }), u = s.units[0]!, w = WEAPONS[W.COHETES]!;
  expect(s.buy(u, w.id)).toBe(true); const it = u.owns(w.id)!; expect([it.ammo, it.res]).toEqual([w.mag, w.stock]); expect(s.denyBuy(u, w.id)).toBe('Munición llena');
  let shots = 0; u.protect = 9999;
  for (let i = 0; i < 3000; i++) { s.step([{ b: i % 2 ? BTN.FIRE : 0, x: u.x, y: u.y - 300 }]); u.protect = 9999; u.body = null; shots += s.events.filter((e) => e.t === 'shot' && e.a === w.id && e.b === u.id).length; }
  expect(shots).toBe(w.mag + w.stock); expect(u.owns(w.id)).toBeDefined(); expect(loaded(it)).toBe(false);
  u.x = 100; u.gold = 9000; expect(s.priceOf(u, w.id)).toBeLessThan(w.price / 2); expect(s.buy(u, w.id)).toBe(true); expect(loaded(it)).toBe(true); expect(u.inv.filter((q) => q.id === w.id).length).toBe(1);
  for (let i = 0; i < 9; i++) { u.gold = 9000; s.buy(u, W.GRANADA); } expect(u.owns(W.GRANADA)!.ammo).toBe(9);
  expect(s.buy(u, W.NUCLEAR)).toBe(true); expect(s.denyBuy(u, W.NUCLEAR)).toBe('No puedes llevar más');
  expect(u.owns(W.PISTOLA)!.res).toBeUndefined();
});
