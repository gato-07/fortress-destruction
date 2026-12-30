import type { Terrain } from './terrain.ts';
import { M } from './materials.ts';

// Esqueleto Verlet: 0 cabeza, 1 cuello, 2 cadera, 3-4 brazo izq., 5-6 brazo der., 7-8 pierna izq., 9-10 pierna der.
export const LIMB = { HEAD: 1, ARM_L: 2, ARM_R: 4, LEG_L: 8, LEG_R: 16, TORSO: 32 } as const;
export const ALL_LIMBS = 63;
export const SEVERABLE = [LIMB.HEAD, LIMB.ARM_L, LIMB.ARM_R, LIMB.LEG_L, LIMB.LEG_R] as const;
export const NP = 11;
/** [a, b, longitud, extremidad] */
export const STICKS: readonly (readonly [number, number, number, number])[] = [
  [0, 1, 4.6, LIMB.HEAD], [1, 2, 8, LIMB.TORSO],
  [1, 3, 4.6, LIMB.ARM_L], [3, 4, 4.6, LIMB.ARM_L], [1, 5, 4.6, LIMB.ARM_R], [5, 6, 4.6, LIMB.ARM_R],
  [2, 7, 5.75, LIMB.LEG_L], [7, 8, 5.75, LIMB.LEG_L], [2, 9, 5.75, LIMB.LEG_R], [9, 10, 5.75, LIMB.LEG_R],
];
/** Distancias mínimas que evitan que el muñeco se pliegue del todo: [a, b, mínimo, máscara]. */
const LIMITS: readonly (readonly [number, number, number, number])[] = [
  [0, 2, 11, LIMB.HEAD | LIMB.TORSO], [2, 8, 5.75, LIMB.LEG_L], [2, 10, 5.75, LIMB.LEG_R],
  [1, 7, 6.9, LIMB.TORSO | LIMB.LEG_L], [1, 9, 6.9, LIMB.TORSO | LIMB.LEG_R], [1, 4, 3.4, LIMB.ARM_L], [1, 6, 3.4, LIMB.ARM_R],
];
/** Puntos que usa cada extremidad (el primero es el de unión con el torso). */
export const LIMB_PTS: Record<number, readonly number[]> = {
  [LIMB.HEAD]: [1, 0], [LIMB.ARM_L]: [1, 3, 4], [LIMB.ARM_R]: [1, 5, 6],
  [LIMB.LEG_L]: [2, 7, 8], [LIMB.LEG_R]: [2, 9, 10], [LIMB.TORSO]: [1, 2],
};
const MAXV = 9;

/** Un cuerpo físico: jugador derribado, cadáver o extremidad suelta (según `mask`). */
export class Body {
  readonly id: number;
  readonly team: number;
  readonly unit: number;
  readonly x = new Float64Array(NP); readonly y = new Float64Array(NP);
  readonly ox = new Float64Array(NP); readonly oy = new Float64Array(NP);
  mask: number;
  ttl: number;
  /** Ticks que sigue sangrando por los muñones. */
  bleed = 0;
  helmet = false;
  /** Lleva la mochila cohete puesta. */
  pack = false;
  facing = 1;
  constructor(id: number, team: number, unit: number, mask: number, ttl: number) {
    this.id = id; this.team = team; this.unit = unit; this.mask = mask; this.ttl = ttl;
  }

  uses(p: number): boolean {
    for (const s of STICKS) if (this.mask & s[3] && (s[0] === p || s[1] === p)) return true;
    return false;
  }
  push(vx: number, vy: number): void {
    for (let i = 0; i < NP; i++) { this.ox[i]! -= vx; this.oy[i]! -= vy; }
  }
  impulseFrom(cx: number, cy: number, r: number, force: number): void {
    for (let i = 0; i < NP; i++) {
      const dx = this.x[i]! - cx, dy = this.y[i]! - 3 - cy, d = Math.sqrt(dx * dx + dy * dy) + 0.01;
      if (d > r) continue;
      const f = force * (1 - d / r);
      this.ox[i]! -= (dx / d) * f; this.oy[i]! -= (dy / d) * f;
    }
  }
  speed(p: number): number {
    const dx = this.x[p]! - this.ox[p]!, dy = this.y[p]! - this.oy[p]!;
    return Math.sqrt(dx * dx + dy * dy);
  }

  private shift(t: Terrain, i: number, dx: number, dy: number): void {
    const x = this.x[i]!, y = this.y[i]!;
    if (!t.solid(x + dx, y + dy)) { this.x[i] = x + dx; this.y[i] = y + dy; }
    else if (!t.solid(x + dx, y)) this.x[i] = x + dx;
    else if (!t.solid(x, y + dy)) this.y[i] = y + dy;
  }

  step(t: Terrain, g: number): void {
    for (let i = 0; i < NP; i++) {
      if (!this.uses(i)) continue;
      let vx = (this.x[i]! - this.ox[i]!) * 0.99, vy = (this.y[i]! - this.oy[i]!) * 0.99 + g;
      const v = Math.sqrt(vx * vx + vy * vy);
      if (v > MAXV) { vx *= MAXV / v; vy *= MAXV / v; }
      let x = this.x[i]!, y = this.y[i]!;
      if (t.solid(x, y)) {
        // Enterrado por escombros: empujar hacia arriba sin velocidad.
        if (t.get(x, y - 1) !== M.BEDROCK) y -= 1;
        this.x[i] = this.ox[i] = x; this.y[i] = this.oy[i] = y;
        continue;
      }
      const n = Math.max(1, Math.ceil(Math.max(Math.abs(vx), Math.abs(vy))));
      let sx = vx / n, sy = vy / n;
      for (let k = 0; k < n; k++) {
        if (sx && t.solid(x + sx, y)) { sx = 0; vx *= -0.35; } else x += sx;
        if (sy && t.solid(x, y + sy)) { sy = 0; vy *= -0.3; vx *= 0.65; sx *= 0.65; } else y += sy;
      }
      this.x[i] = x; this.y[i] = y; this.ox[i] = x - vx; this.oy[i] = y - vy;
    }
    for (let it = 0; it < 4; it++) {
      for (const [a, b, l, m] of STICKS) if (this.mask & m) this.link(t, a, b, l, false);
      for (const [a, b, l, m] of LIMITS) if ((this.mask & m) === m) this.link(t, a, b, l, true);
    }
    if (this.bleed > 0) this.bleed--;
  }

  private link(t: Terrain, a: number, b: number, l: number, min: boolean): void {
    let dx = this.x[b]! - this.x[a]!, dy = this.y[b]! - this.y[a]!;
    let d = Math.sqrt(dx * dx + dy * dy);
    if (min && d >= l) return;
    if (d < 0.001) { dx = 0.01; dy = 0.01; d = 0.0142; }
    const f = ((d - l) / d) * 0.5;
    this.shift(t, a, dx * f, dy * f); this.shift(t, b, -dx * f, -dy * f);
  }

  /** Separa una extremidad y la devuelve como cuerpo propio. */
  detach(limb: number, id: number): Body | null {
    if (!(this.mask & limb) || this.mask === limb) return null;
    const b = new Body(id, this.team, this.unit, limb, 900);
    b.x.set(this.x); b.y.set(this.y); b.ox.set(this.ox); b.oy.set(this.oy);
    b.facing = this.facing; b.helmet = this.helmet && limb === LIMB.HEAD;
    this.mask &= ~limb; b.bleed = 200; this.bleed = 320;
    return b;
  }
}
