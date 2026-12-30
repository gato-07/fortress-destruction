import { FORT_W, buildFort, type FortPlan, type Shaft } from './fortress.ts';
import { BG, M } from './materials.ts';
import { noise, Rng, sin } from './math.ts';
import { buildRuins, SITES } from './ruins.ts';
import { Terrain } from './terrain.ts';

export const WORLD_W = 2112, WORLD_H = 768, GROUND = 448, BEDROCK_Y = 752;
export const BIOMES = ['Pradera', 'Desierto', 'Tundra'] as const;

export function buildWorld(seed: number, forts: [number, number]): { terrain: Terrain; plans: [FortPlan, FortPlan]; ladders: Shaft[] } {
  const t = new Terrain(WORLD_W, WORLD_H, GROUND);
  const rng = new Rng(seed ^ 0x51ed), half = WORLD_W / 2;
  // Relieve: la mitad izquierda se genera y se refleja para que el mapa sea justo.
  const a1 = rng.range(10, 24), a2 = rng.range(5, 12), p1 = rng.range(0, 6), p2 = rng.range(0, 6), f = rng.range(0.012, 0.02);
  const veins: [number, number, number][] = [];
  for (let i = 0; i < 44; i++) veins.push([rng.range(20, half), rng.range(20, 280), rng.range(3.5, 8.5)]);
  const caves: [number, number, number, number][] = [];
  for (let i = 0; i < 5; i++) caves.push([rng.range(FORT_W + 80, half), rng.range(60, 230), rng.range(24, 46), rng.range(10, 18)]);
  const nseed = rng.int(1, 1e6);
  const tops = new Float64Array(half);
  for (let x = 0; x < half; x++) {
    let k = (x - FORT_W) / 110;
    k = k < 0 ? 0 : k > 1 ? 1 : k * k * (3 - 2 * k);
    tops[x] = Math.min(GROUND + 5, GROUND - Math.round(k * (a1 * sin(x * f + p1) + a2 * sin(x * f * 2.7 + p2) + a1 * 0.8)));
  }
  // Los solares de las ruinas son llanos y se funden con el relieve a los lados.
  const base = SITES.map(([x0, x1]) => {
    let sum = 0;
    for (let x = x0; x < x1; x++) sum += tops[x]!;
    const y = Math.min(GROUND, Math.round(sum / (x1 - x0) / 4) * 4), edge = 34;
    for (let x = x0 - edge; x < Math.min(half, x1 + edge); x++) {
      const d = Math.max(0, x0 - x, x - x1 + 1) / edge;
      if (d < 1) tops[x] = Math.round(y + (tops[x]! - y) * d * d * (3 - 2 * d));
    }
    return y;
  });
  for (let x = 0; x < half; x++) {
    const top = tops[x]!;
    // Solo las vetas y cuevas que tocan esta columna: recorrerlas todas por píxel era lo más lento de cargar.
    const near = veins.filter(([vx, , r]) => (x - vx) * (x - vx) < r * r * 1.4), hollow = caves.filter(([cx, , rx]) => (x - cx) * (x - cx) < rx * rx * 1.2);
    for (let y = Math.min(top, GROUND); y < WORLD_H; y++) {
      const depth = y - top;
      let m: number = M.AIR;
      if (depth >= 0) {
        m = depth < 4 ? M.GRASS : M.DIRT;
        if (depth > 14 && noise(x / 26, y / 15, nseed) > 0.66 - Math.min(depth, 170) * 0.0014) m = M.STONE;
        for (const [vx, vd, r] of near) {
          const dx = x - vx, dy = depth - vd;
          if (dx * dx + dy * dy < r * r * 1.4 && dx * dx + dy * dy < r * r * (0.6 + 0.8 * noise(x / 3, y / 3, nseed + 1))) m = M.GOLD;
        }
        for (const [cx, cd, rx, ry] of hollow) {
          const dx = (x - cx) / rx, dy = (depth - cd) / ry;
          if (dx * dx + dy * dy < 1.2 && dx * dx + dy * dy < 0.7 + 0.5 * noise(x / 9, y / 9, nseed + 2)) m = M.AIR;
        }
        if (y >= BEDROCK_Y - Math.round(5 * noise(x / 7, 0, nseed + 3))) m = M.BEDROCK;
      }
      const X = WORLD_W - 1 - x;
      if (depth >= 0) { t.bg[y * WORLD_W + x] = BG.EARTH; t.bg[y * WORLD_W + X] = BG.EARTH; }
      if (m) { t.set(x, y, m); t.set(X, y, m); }
    }
  }
  const ruins = buildRuins(t, rng, base);
  const before = t.mat.slice();
  const plans = ([0, 1] as const).map((team) => buildFort(t, team, forts[team])) as [FortPlan, FortPlan];
  // El plano de reparación guarda solo lo construido.
  for (let i = 0; i < t.mat.length; i++) if (t.mat[i] !== before[i]) t.blue[i] = t.mat[i]!;
  const ladders = [...ruins, ...([0, 1] as const).flatMap((team) => plans[team].ladders.map((l) => ({ x: team === 0 ? l.x : WORLD_W - l.x, y0: GROUND + l.y0, y1: GROUND + l.y1 })))];
  return { terrain: t, plans, ladders };
}
