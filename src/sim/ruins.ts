import type { Shaft } from './fortress.ts';
import { BG, M } from './materials.ts';
import type { Rng } from './math.ts';
import type { Terrain } from './terrain.ts';

// Ruinas de la tierra de nadie. Dan altura, cobertura y varios pisos al centro del mapa, y su
// sillería aguanta más que la tierra. Se dibujan en la mitad izquierda y se reflejan.

/** Tramos que el relieve debe dejar llanos: [desde, hasta]. */
export const SITES = [[664, 760], [820, 1056]] as const;
// Los vanos van con columnas (C): se cruzan andando, pero siguen sosteniendo lo de arriba.
const U = M.RUIN, P = M.PLATFORM, A = M.AIR, C = M.COLUMN, FLOOR = 52;

class Mason {
  private readonly t: Terrain; private readonly base: number; readonly ladders: Shaft[] = [];
  constructor(t: Terrain, base: number) { this.t = t; this.base = base; }
  /** y=0 es el suelo del solar; negativa hacia arriba. */
  rect(x0: number, y0: number, x1: number, y1: number, m: number, bg = -1): void {
    const { t, base } = this;
    for (let y = base + y0; y < base + y1; y++) for (let x = x0; x < x1; x++) for (const X of [x, t.w - 1 - x]) { t.set(X, y, m); if (bg >= 0) t.bg[y * t.w + X] = bg; }
  }
  ladder(x: number, y0: number, y1: number, lid = 0): void {
    this.rect(x - 4, y0 + lid, x + 4, y1, M.LADDER);
    this.ladders.push({ x, y0: this.base + y0, y1: this.base + y1 });
  }
  hatch(x: number, y: number, thick: number, floor: number): void { this.rect(x - 12, y, x + 12, y + thick, A); this.rect(x - 12, y, x + 12, y + 4, P); this.ladder(x, y, floor, 4); }
  /** Coronación mellada. */
  crown(x0: number, x1: number, y: number, rng: Rng): void { for (let x = x0; x < x1; x += 8) { const h = rng.int(0, 3) * 4; if (h) this.rect(x, y - h, Math.min(x1, x + 8), y, U); } }
}

function tower(b: Mason, rng: Rng): void {
  const [x0, x1] = [668, 756];
  b.rect(x0, -3 * FLOOR, x1, 12, U, BG.RUIN);
  for (let f = 0; f < 3; f++) {
    const y = -f * FLOOR;
    b.rect(x0 + 8, y - FLOOR + 8, x1 - 8, y, A);
    if (f) for (const x of [x0, x1 - 8]) b.rect(x, y - 36, x + 8, y - 12, C); else for (const x of [x0, x1 - 8]) b.rect(x, -40, x + 8, 0, C);
    b.hatch(f % 2 ? x1 - 24 : x0 + 24, y - FLOOR, 8, y);
  }
  b.crown(x0, x0 + 8, -3 * FLOOR, rng); b.crown(x1 - 16, x1, -3 * FLOOR, rng);
}
function temple(b: Mason, rng: Rng): void {
  const [x0, x1] = [664, 760];
  b.rect(x0, 0, x1, 12, U);
  for (let f = 0; f < 2; f++) {
    const y = -f * 60, k = f * 12;
    b.rect(x0 + k, y - 60, x1 - k, y, A, BG.RUIN); b.rect(x0 + k, y - 60, x1 - k, y - 48, U);
    for (let x = x0 + k + 4; x + 8 <= x1 - k; x += 20 - f * 4) b.rect(x, y - 48, x + 8, y, C);
  }
  b.hatch(696, -60, 12, 0); b.hatch(724, -120, 12, -60);
  b.crown(x0 + 12, x0 + 28, -120, rng); b.crown(x1 - 28, x1 - 12, -120, rng);
}
function wall(b: Mason, rng: Rng): void {
  b.rect(832, -FLOOR, 904, 12, U, BG.RUIN); b.rect(848, -42, 888, 0, A);
  b.ladder(824, -FLOOR, 0); b.crown(836, 852, -FLOOR, rng);
}
function house(b: Mason, rng: Rng): void {
  b.rect(828, -2 * FLOOR, 904, 12, U, BG.RUIN);
  b.rect(836, -FLOOR + 8, 896, 0, A); b.rect(836, -2 * FLOOR + 8, 896, -FLOOR, A);
  for (const x of [828, 896]) b.rect(x, -40, x + 8, 0, C);
  b.rect(828, -2 * FLOOR + 16, 836, -FLOOR - 12, C); b.rect(896, -2 * FLOOR + 12, 904, -FLOOR, C);
  b.hatch(852, -FLOOR, 8, 0); b.hatch(880, -2 * FLOOR, 8, -FLOOR); b.crown(828, 860, -2 * FLOOR, rng);
}
/** Torreón central, compartido por las dos mitades, con galería subterránea. */
function keep(b: Mason, rng: Rng, gold: number): void {
  const x0 = 976, mid = 1056;
  b.rect(x0, -4 * FLOOR, mid, 12, U, BG.RUIN);
  for (let f = 0; f < 4; f++) {
    const y = -f * FLOOR;
    b.rect(x0 + 12, y - FLOOR + 8, mid, y, A); b.rect(mid - 20, y - FLOOR + 8, mid - 12, y, C);
    if (f === 0) b.rect(x0, -40, x0 + 12, 0, C); else b.rect(x0, y - (f === 1 ? 40 : 34), x0 + 12, y - (f === 1 ? 0 : 12), C);
    b.hatch(f % 2 ? x0 + 48 : x0 + 26, y - FLOOR, 8, y);
  }
  b.crown(x0, x0 + 12, -4 * FLOOR, rng); b.crown(mid - 16, mid, -4 * FLOOR, rng);
  b.rect(904, -FLOOR, x0, -FLOOR + 4, P); // puente de madera hasta la ruina vecina
  // Galería: un pozo por lado y un depósito de oro en cada punta.
  b.rect(884, 84, mid, 140, U, BG.RUIN); b.rect(892, 92, mid, 132, A);
  b.rect(mid - 40, 12, mid, 84, U, BG.RUIN); // macizo entre los dos pozos: el torreón no se hunde con ellos
  b.rect(x0 + 30, 0, x0 + 66, 92, U, BG.RUIN); b.rect(x0 + 36, 0, x0 + 60, 92, A); b.rect(x0 + 36, 0, x0 + 60, 4, P); b.ladder(x0 + 48, 0, 132, 4);
  b.rect(892, 132 - gold, 908, 132, M.GOLD);
  b.rect(mid - 12, 92, mid, 132, C); // sostiene el macizo
  for (const x of [930, 966]) b.rect(x, 92, x + 8, 132, C);
}

/** Levanta las ruinas; `base` es la cota de cada solar. Devuelve las escaleras de ambas mitades. */
export function buildRuins(t: Terrain, rng: Rng, base: readonly number[]): Shaft[] {
  const a = new Mason(t, base[0]!), b = new Mason(t, base[1]!);
  rng.pick([tower, temple])(a, rng); rng.pick([wall, house])(b, rng); keep(b, rng, rng.int(3, 5) * 4);
  return [...a.ladders, ...b.ladders].flatMap((l) => [l, { ...l, x: t.w - l.x }]);
}
