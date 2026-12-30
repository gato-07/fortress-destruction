import { expect, it } from 'vitest';
import { M } from '../src/sim/materials.ts';
import { Sim } from '../src/sim/sim.ts';
import { W } from '../src/sim/weapons.ts';

const game = (fort: number, bot: boolean, gold = 0): Sim => new Sim({ seed: 1, biome: 0, forts: [fort, 0], startGold: gold, players: [{ name: 'a', team: 0, bot, skill: 1 }, { name: 'b', team: 1, bot: false, skill: 1 }] });

it('los escombros en tu mitad se pueden cavar, pero tu fortaleza no', () => {
  const s = game(0, false), t = s.terrain, y = t.ground - 40;
  for (let x = 700; x < 720; x++) for (let j = 0; j < 20; j++) t.set(x, y + j, M.BRICK);
  const debris = t.blast(710, y + 10, 6, 999, 0, false, 0);
  expect(debris.cells).toBeGreaterThan(80); expect(debris.fort[0]).toBe(0); // y no paga como demolición
  let q = -1;
  for (let i = 0; i < t.mat.length && q < 0; i++) if (t.mat[i] === M.BRICK && t.blue[i] === M.BRICK && i % t.w < 400) q = i;
  t.blast(q % t.w, Math.floor(q / t.w), 3, 999, 0, false, 0);
  expect(t.mat[q]).toBe(M.BRICK);
});

it.each([0, 1, 2])('los bots salen del sótano de la fortaleza %i por la escalera, aunque esté rota', (fort) => {
  for (const broken of [false, true]) for (const role of ['asalto', 'zapador'] as const) {
    const s = game(fort, true, 60), u = s.units[0]!, t = s.terrain;
    for (let i = 0; i < 30; i++) s.step([]);
    const g = s.modules.find((m) => m.team === 0 && m.type === 'generador' && m.y > t.ground)!;
    u.brain!.role = role; u.x = g.x + 30; u.y = g.y; u.vx = u.vy = 0; u.gold = 60;
    if (broken) for (const l of s.ladders) if (l.x < 700 && l.y1 > t.ground + 12) for (let y = l.y0 + 6; y < l.y1; y++) for (let x = l.x - 4; x < l.x + 4; x++) t.set(x, y, M.AIR);
    let out = false;
    for (let i = 0; i < 1500 && !out; i++) { s.step([]); out = u.y <= t.ground + 2; }
    expect(out, `${role} ${broken}`).toBe(true);
  }
});

it('la tienda no vende lo que no sirve', () => {
  const s = game(0, false, 9000), u = s.units[0]!;
  expect(s.denyBuy(u, W.MOCHILA)).toBe('');
  u.pack = 20; expect(s.denyBuy(u, W.MOCHILA)).toBe('Ya la llevas');
  u.alive = false; expect(s.denyBuy(u, W.CASCO)).not.toBe(''); expect(s.denyBuy(u, W.CHALECO)).not.toBe('');
});
