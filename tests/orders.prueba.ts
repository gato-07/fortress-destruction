import { expect, it } from 'vitest';
import { encodeOrder, ORDERS } from '../src/sim/build.ts';
import { CMD_MAX, type Unit } from '../src/sim/unit.ts';
import { human, make } from './helpers.ts';
import type { Sim } from '../src/sim/sim.ts';

const bot = (team: 0 | 1, name: string): { name: string; team: 0 | 1; bot: boolean; skill: number } => ({ name, team, bot: true, skill: 1 });
const game = (seed = 5, gold = 300): { s: Sim; b: Unit } => { const s = make({ seed, startGold: gold, players: [human(0), human(1), bot(0, 'a'), bot(0, 'b'), bot(1, 'c')] }); return { s, b: s.units[2]! }; };
const order = (s: Sim, from: number, kind: number, who: number, x: number, y: number): void => { const i = [{ b: 0, x: 0, y: 0 }, { b: 0, x: 0, y: 0 }] as { b: number; x: number; y: number; c?: number[] }[]; i[from]!.c = [encodeOrder(kind, who, x, y)]; s.step(i); };

it('la orden más grande cabe en el límite de la red', () => { expect(encodeOrder(ORDERS.length - 1, 31, 1e9, 1e9)).toBe(CMD_MAX); });
it('manda a uno o a todos los bots, solo a los de su equipo', () => {
  const { s, b } = game(); order(s, 0, 3, 1 + b.id, 700, 300);
  expect(b.brain!.order).toBe(3); expect(s.units[3]!.brain!.order).toBe(0);
  order(s, 0, 2, 0, 700, 300); expect(s.units.map((u) => u.brain?.order ?? -1)).toEqual([-1, -1, 2, 2, 0]);
  order(s, 1, 1, 1 + b.id, 700, 300); expect(b.brain!.order).toBe(2); // el rival no manda
});
it('atacar señala la máquina enemiga más cercana al cursor', () => {
  const { s, b } = game(), i = s.modules.findIndex((m) => m.team === 1 && m.type === 'generador'), m = s.modules[i]!;
  order(s, 0, 1, 0, m.x, m.y - 10); expect(b.brain!.mark).toBe(i); for (let k = 0; k < 20; k++) s.step([]); expect(b.brain!.goal).toBe(i);
  m.hp = 0; s.step([]); expect(b.brain!.mark).toBe(-1);
});
it('defender: llega al puesto y se queda', () => {
  for (const seed of [5, 9]) {
    const { s, b } = game(seed), x = 760; s.units.splice(4, 1); order(s, 0, 3, 0, x, 200);
    let near = 0;
    for (let i = 0; i < 3000; i++) { s.step([]); if (i >= 1800 && Math.abs(b.x - x) < 45) near++; }
    expect(near, `semilla ${seed}`).toBeGreaterThan(1000);
  }
});
it('construir: levanta el puesto con su oro y luego lo defiende', () => {
  const { s, b } = game(5, 4000), x = 760; s.units.splice(4, 1); order(s, 0, 2, 3, x, 200);
  for (let i = 0; i < 3600; i++) s.step([]);
  const made = s.modules.filter((m) => m.built && m.team === 0 && Math.abs(m.x - x) < 130).map((m) => m.type);
  expect(made).toEqual(expect.arrayContaining(['autotorreta', 'ametralladora', 'extractor', 'mortero_fijo'])); expect(b.brain!.order).toBe(3);
});
it('defender: llega también a los pisos, al sótano y a lo alto de las ruinas', () => {
  for (const [fort, x, y] of [[1, 220, 698], [0, 520, 264], [0, 680, 100], [2, 722, 100], [2, 320, 250]] as const) {
    const s = make({ seed: 9, forts: [fort, 0], players: [human(0), human(1), bot(0, 'a')] }), b = s.units[2]!; order(s, 0, 3, 0, x, y);
    const { ox, oy } = b.brain!; let near = 0;
    for (let i = 0; i < 3600; i++) { s.step([]); if (Math.abs(b.x - ox) < 40 && Math.abs(b.y - oy) < 40) near++; }
    expect(near, `fortaleza ${fort}, puesto ${x},${y}`).toBeGreaterThan(600);
  }
});
it('un puesto inalcanzable se cambia por el sitio al que ha llegado', () => {
  const { s, b } = game(), x = 900; s.units.splice(4, 1); order(s, 0, 2, 3, x, 100); b.brain!.oy = 60; // en el aire
  for (let i = 0; i < 6000; i++) s.step([]);
  expect(Math.abs(b.brain!.oy - 60)).toBeGreaterThan(20); expect(s.modules.some((m) => m.built && m.team === 0)).toBe(true);
});
it('los bots no se llevan el vehículo de una persona', async () => {
  const { newModule } = await import('../src/sim/sim.ts');
  const s = make({ players: [human(0), human(1), ...['a', 'b', 'c', 'd'].map((n) => bot(0, n))] }), m = newModule('helicoptero', 0, s.gates[0] + 55, s.terrain.ground, 44, 24, 900, true); m.owner = 0; s.modules.push(m);
  for (let i = 0; i < 2500; i++) { s.step([]); expect(s.units.some((u) => s.modules[u.seat] === m)).toBe(false); }
});
it('un bot encajonado en un vehículo sale de él', async () => {
  const { newModule } = await import('../src/sim/sim.ts');
  const s = make({ players: [human(0), human(1), bot(0, 'a')] }), b = s.units[2]!, m = newModule('zepelin', 0, 900, 440, 76, 38, 1800, true); m.owner = 2; s.modules.push(m); b.x = 900; b.y = 440; b.seat = s.modules.length - 1;
  for (let x = 840; x < 960; x++) for (let y = 380; y < 460; y++) s.terrain.set(x, y, x < 850 || x > 950 || y < 392 || y > 441 ? 5 : 0);
  let out = false; for (let i = 0; i < 900; i++) { s.step([]); out ||= b.seat < 0; } expect(out).toBe(true);
});
