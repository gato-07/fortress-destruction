import { Sim, type MatchConfig, type Module, type PlayerSetup } from '../src/sim/sim.ts';
import type { Input, Unit } from '../src/sim/unit.ts';
import { encodeBuild } from '../src/sim/build.ts';
import { M } from '../src/sim/materials.ts';

export const human = (team: 0 | 1): PlayerSetup => ({ name: `h${team}`, team, bot: false, skill: 1 });
export const bots = (n: number): PlayerSetup[] => Array.from({ length: n * 2 }, (_, i) => ({ name: `b${i}`, team: (i % 2) as 0 | 1, bot: true, skill: 1 }));
export const make = (o: Partial<MatchConfig> = {}): Sim => new Sim({ seed: 5, biome: 0, forts: [0, 0], players: [human(0), human(1)], ...o });
/** Avanza n ticks; `f` decide la entrada del primer jugador. */
export function run(s: Sim, n: number, f: (u: Unit) => Partial<Input> = () => ({})): void {
  for (let i = 0; i < n; i++) { const u = s.units[0]!; s.step([{ b: 0, x: u.x + 50, y: u.y - 14, ...f(u) }]); }
}

/** Partida entre bots que vigila invariantes en cada tick. Devuelve las bajas totales. */
export function soak(seed: number, forts: [number, number], ticks: number): number {
  const s = make({ seed, forts, startGold: 2500, players: bots(3) });
  for (let i = 0; i < ticks && s.winner === null; i++) {
    s.step([]);
    for (const u of s.units) if (!(Number.isFinite(u.x + u.y + u.vx + u.vy + u.hp + u.gold) && u.gold >= 0 && u.x >= 0 && u.x <= s.terrain.w && u.cur >= 0 && u.cur < u.inv.length)) throw new Error(`tick ${i}: ${JSON.stringify([u.id, u.x, u.y, u.hp, u.gold, u.cur, u.inv])}`);
    if (s.bodies.length > 71 || s.chunks.length > 430 || s.projs.length > 900) throw new Error('fuga de objetos');
  }
  return s.units.reduce((a, u) => a + u.kills, 0);
}

/** Llano despejado, sin ruinas, entre las dos murallas. */
export function field(o: Parameters<typeof make>[0] = {}): { s: Sim; u: Unit } {
  const s = make({ startGold: 9000, ...o }), u = s.units[0]!, t = s.terrain;
  for (let x = 580; x < 1532; x++) for (let y = 150; y < t.ground + 6; y++) t.set(x, y, y < t.ground ? M.AIR : M.STONE);
  u.x = 700; u.y = t.ground; run(s, 14);
  return { s, u };
}
export const cmd = (s: Sim, u: Unit, id: number, dx: number, dy: number, flip = false): void => { s.step([{ b: 0, x: 0, y: 0, c: [encodeBuild(id, flip, u.x + dx, u.y + dy)] }]); };
export const last = (s: Sim): Module => s.modules[s.modules.length - 1]!;

