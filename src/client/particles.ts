import { SOLID } from '../sim/materials.ts';
import { hash2 } from '../sim/math.ts';
import type { Terrain } from '../sim/terrain.ts';
import { canvas } from './sprites.ts';

export const FIRE = ['#ffffff', '#fff3a8', '#ffc53d', '#f5812a', '#c23a2e', '#5b2a35', '#3a3140'] as const;
export const SMOKE = ['#8a8494', '#6d6875', '#575263', '#423e4e'] as const;
export const DUST = ['#c9b79c', '#a8957d', '#857563'] as const;
export const VOID = ['#ffffff', '#d8b2ff', '#8a4fd0', '#3c1f66'] as const;
export const BOLT = ['#ffffff', '#bff2ff', '#4cc3e6', '#28508f'] as const;
type Ramp = readonly string[];

export const GORE = ['#d8433f', '#b32a2a', '#8f1f24', '#6b141a'] as const;

/** Formas de partícula. */
export const K = { /** cuadrado que rebota */ BIT: 0, BLOOD: 1, /** disco de color plano */ DISC: 2, /** disco tramado que crece y se deshace */ PUFF: 3, /** estela en la dirección de avance */ SPARK: 4, /** brasa que flota */ EMBER: 5, /** gira y suelta humo */ CHUNK: 7, /** moneda */ COIN: 8, SHELL: 9, /** trozo de carne que gotea */ GIB: 10 } as const;
export interface Glow { x: number; y: number; size: number; life: number; max: number; c: string }
interface Emitter { life: number; age: number; f: (age: number) => void }
const R = Math.random, MAX = 5200;

const packs = new Map<string, number>();
/** '#rrggbb' al entero que entiende un ImageData. */
const pack = (c: string): number => {
  let v = packs.get(c);
  if (v === undefined) { const n = parseInt(c.slice(1), 16); packs.set(c, v = (255 << 24 | (n & 255) << 16 | (n & 0xff00) | n >> 16) >>> 0); }
  return v;
};
/** Colores por los que pasa una partícula a lo largo de su vida. */
const ramps: Uint32Array[] = [new Uint32Array(1)], rampId = new WeakMap<Ramp, number>(), rampKey = new Map<string, number>();
function rampOf(r: Ramp): number {
  let i = rampId.get(r);
  if (i === undefined) {
    // Dos listas iguales comparten rampa: una lista creada al vuelo no gasta otra en cada llamada.
    const key = r.join(); i = rampKey.get(key);
    if (i === undefined) { i = ramps.push(Uint32Array.from(r, pack)) - 1; rampKey.set(key, i); }
    rampId.set(r, i);
  }
  return i;
}
/** Discos con borde irregular, como tramos horizontales [fila, inicio, fin]; `lvl` 0..3 va abriendo la trama hasta deshacerlo. */
const puffs: (Int8Array | undefined)[] = [];
function puff(r: number, lvl: number, seed: number): Int8Array {
  const k = (r * 4 + lvl) * 4 + seed, hit = puffs[k];
  if (hit) return hit;
  const out: number[] = [];
  for (let y = -r; y <= r; y++) {
    let from = 99;
    for (let x = -r; x <= r + 1; x++) {
      const d = Math.sqrt(x * x + y * y) / (r + 0.3), t = ((x & 1) + (y & 1) * 2 + ((x ^ y) & 1)) % 4;
      const on = x <= r && d <= 0.72 + hash2((x >> 1) + 50, (y >> 1) + 50, seed) * 0.3 && !(lvl && (lvl === 1 ? t === 3 : lvl === 2 ? t > 1 : t !== 0));
      if (on && from === 99) from = x; else if (!on && from !== 99) { out.push(y, from, x); from = 99; }
    }
  }
  return puffs[k] = Int8Array.from(out);
}
const glows = new Map<string, HTMLCanvasElement>();
/** Resplandor radial por escalones, para que siga pareciendo pixel art. */
export function glow(c: string): HTMLCanvasElement {
  const hit = glows.get(c);
  if (hit) return hit;
  const [cv, g] = canvas(64, 64), n = parseInt(c.slice(1), 16), rgb = `${n >> 16},${(n >> 8) & 255},${n & 255}`, steps = 9;
  const img = g.createImageData(64, 64), [cr, cg, cb] = rgb.split(',').map(Number) as [number, number, number];
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
    const d = Math.hypot(x - 31.5, y - 31.5) / 32, v = Math.max(0, 1 - d), q = Math.floor(v * v * steps + ((x + y) & 1) * 0.5) / steps, o = (y * 64 + x) * 4;
    img.data[o] = cr; img.data[o + 1] = cg; img.data[o + 2] = cb; img.data[o + 3] = Math.min(255, q * 255);
  }
  g.putImageData(img, 0, 0);
  glows.set(c, cv);
  return cv;
}

/** Decorativas: las primeras que se sacrifican si el equipo no da para más o si no se ven. */
const SOFT = [1, 0, 1, 1, 1, 1, 1, 1, 0, 1, 0];

/** Partículas en arrays planos, pintadas por software en un único búfer que se vuelca de una vez. */
export class Particles {
  /** Partículas vivas. */ n = 0;
  readonly glows: Glow[] = []; private emitters: Emitter[] = [];
  /** Fracción de partículas decorativas que se crean. */ density = 1;
  /** Zona visible: lo decorativo que nace lejos de ella no se crea. */ vx0 = -1e9; vy0 = -1e9; vx1 = 1e9; vy1 = 1e9;
  private readonly k = new Uint8Array(MAX); private readonly x = new Float32Array(MAX); private readonly y = new Float32Array(MAX); private readonly vx = new Float32Array(MAX); private readonly vy = new Float32Array(MAX);
  private readonly life = new Int16Array(MAX); private readonly max = new Int16Array(MAX); private readonly g = new Float32Array(MAX); private readonly size = new Float32Array(MAX);
  private readonly col = new Uint32Array(MAX); private readonly ramp = new Uint16Array(MAX); private readonly seed = new Uint8Array(MAX);
  private cv: HTMLCanvasElement | null = null; private cg!: CanvasRenderingContext2D; private img!: ImageData; private buf!: Uint32Array; private W = 0; private H = 0;
  clear(): void { this.n = 0; this.glows.length = 0; this.emitters = []; }
  add(k: number, x: number, y: number, vx: number, vy: number, life: number, size: number, g: number, c: string | number | Ramp): void {
    if (this.n >= MAX) return;
    const soft = SOFT[k] === 1, far = soft ? 90 : 420;
    if (x < this.vx0 - far || x > this.vx1 + far || y < this.vy0 - far || y > this.vy1 + far || (soft && this.density < 1 && R() > this.density)) return;
    const i = this.n++;
    life = Math.min(32000, Math.ceil(life)); // entera: hay efectos que saltan cada n pasos
    this.k[i] = k; this.x[i] = x; this.y[i] = y; this.vx[i] = vx; this.vy[i] = vy; this.life[i] = life; this.max[i] = life; this.g[i] = g; this.size[i] = size;
    this.ramp[i] = typeof c === 'object' ? rampOf(c) : 0; this.col[i] = typeof c === 'number' ? c : typeof c === 'string' ? pack(c) : 0; this.seed[i] = (R() * 4) | 0;
  }
  emit(life: number, f: (age: number) => void): void { if (this.emitters.length < 60) this.emitters.push({ life, age: 0, f }); }

  smoke(x: number, y: number, n: number, size: number, spread: number, ramp: Ramp = SMOKE, up = 0.35): void {
    for (let i = 0; i < n; i++) this.add(K.PUFF, x + (R() - 0.5) * spread, y + (R() - 0.5) * spread * 0.7, (R() - 0.5) * 0.7, -up * (0.4 + R()), 45 + R() * 60, size * (0.6 + R() * 0.8), -0.003, ramp);
  }
  sparks(x: number, y: number, n: number, v: number, c: string | Ramp = FIRE, a0 = 0, arc = 6.283, g = 0.1): void {
    for (let i = 0; i < n; i++) { const a = a0 + (R() - 0.5) * arc, s = v * (0.35 + R() * 0.85); this.add(K.SPARK, x, y, Math.cos(a) * s, Math.sin(a) * s, 14 + R() * 26, 1, g, c); }
  }
  embers(x: number, y: number, n: number, spread: number, c: string | Ramp = FIRE): void {
    for (let i = 0; i < n; i++) this.add(K.EMBER, x + (R() - 0.5) * spread, y + (R() - 0.5) * spread, (R() - 0.5) * 1.4, -0.3 - R() * 1.1, 60 + R() * 90, 1, -0.004, c);
  }
  /** Chorro de sangre en una dirección. */
  spray(x: number, y: number, n: number, a: number, arc: number, v: number): void {
    for (let i = 0; i < n; i++) { const q = a + (R() - 0.5) * arc, s = v * (0.25 + R()), z = R(); this.add(K.BLOOD, x, y, Math.cos(q) * s, Math.sin(q) * s, 70 + R() * 70, z < 0.12 ? 3 : z < 0.45 ? 2 : 1, 0.16, GORE[(R() * GORE.length) | 0]!); }
  }
  gibs(x: number, y: number, n: number, v: number): void {
    for (let i = 0; i < n; i++) this.add(K.GIB, x + (R() - 0.5) * 6, y + (R() - 0.5) * 8, (R() - 0.5) * v * 2, -R() * v * 1.3, 220 + R() * 260, R() < 0.35 ? 3 : 2, 0.17, R() < 0.18 ? '#e8dcc8' : GORE[(R() * 3) | 0]!);
  }
  glow(x: number, y: number, r: number, life: number, c: string): void {
    if (this.glows.length < 160 && x > this.vx0 - r && x < this.vx1 + r && y > this.vy0 - r && y < this.vy1 + r) { life = Math.ceil(life); this.glows.push({ x, y, size: r, life, max: life, c }); }
  }

  step(t: Terrain, stain: (x: number, y: number, r: number) => void): void {
    for (const e of this.emitters) { e.f(e.age++); e.life--; }
    this.emitters = this.emitters.filter((e) => e.life > 0);
    let live = 0;
    for (const q of this.glows) if (--q.life > 0) this.glows[live++] = q;
    this.glows.length = live;
    const { k: K1, x: X, y: Y, vx: VX, vy: VY, life: L, max, g: G, size: S, col, ramp, seed } = this, { mat, w, h } = t;
    const solid = (x: number, y: number): boolean => { const a = Math.floor(x), b = Math.floor(y); return b >= 0 && (a < 0 || a >= w || b >= h || SOLID[mat[b * w + a]!] === 1); };
    let n = 0;
    for (let i = 0; i < this.n; i++) { // las que nacen durante el recorrido quedan al final y también se compactan
      if (--L[i]! <= 0) continue;
      const k = K1[i]!, vy = VY[i]! + G[i]!, vx = VX[i]!, x = X[i]! + vx, y = Y[i]! + vy, life = L[i]!;
      VY[i] = vy; X[i] = x; Y[i] = y;
      switch (k) {
        case K.DISC: case K.PUFF: VX[i] = vx * 0.94; VY[i] = vy * 0.95; break;
        case K.EMBER: VX[i] = (vx + (R() - 0.5) * 0.16) * 0.97; VY[i] = vy * 0.98; break;
        case K.BLOOD:
          VX[i] = vx * 0.99;
          if (solid(x, y)) {
            stain(x, y, S[i]! > 1 ? S[i]! : seed[i]! & 1);
            // Lo que da en una pared resbala dejando rastro.
            if (S[i]! > 1 && solid(x, y - 4) && seed[i]! < 3) { X[i] = x - vx; VX[i] = 0; VY[i] = 0.25; G[i] = 0; S[i] = 1; L[i] = Math.min(life, 30); seed[i] = 3; } else L[i] = 1;
          } else if (G[i] === 0) { stain(x + 1, y, 0); stain(x - 1, y, 0); } else if (life % 8 === 0 && seed[i]! < 2) stain(x, y, S[i]! - 1); // y salpica la pared del fondo
          break;
        case K.GIB:
          if (solid(x, y)) { X[i] = x - vx; Y[i] = y - vy; if (Math.abs(vy) > 0.6) stain(x - vx, y - vy + 2, 1); VY[i] = vy * -0.3; VX[i] = vx * 0.55; } else if (life % 4 === 0 && Math.abs(vx) + Math.abs(vy) > 1) this.add(K.BLOOD, x, y, vx * 0.2, 0.2, 60, 1, 0.14, GORE[2]!);
          break;
        default:
          if (!solid(x, y)) { if (k === K.CHUNK && life % 3 === 0 && Math.abs(vx) + Math.abs(vy) > 1.2) this.add(K.PUFF, x, y, 0, -0.1, 18 + R() * 14, 1 + S[i]! * 0.5, 0, SMOKE); break; }
          Y[i] = y - vy; X[i] = x - vx; VY[i] = vy * -0.38; VX[i] = vx * 0.62;
          if (k === K.SPARK) L[i] = Math.max(1, life - 6);
      }
      if (n !== i) { K1[n] = k; X[n] = X[i]!; Y[n] = Y[i]!; VX[n] = VX[i]!; VY[n] = VY[i]!; L[n] = L[i]!; max[n] = max[i]!; G[n] = G[i]!; S[n] = S[i]!; col[n] = col[i]!; ramp[n] = ramp[i]!; seed[n] = seed[i]!; }
      n++;
    }
    this.n = n;
  }

  draw(g: CanvasRenderingContext2D, cx: number, cy: number, vw: number, vh: number): void {
    if (this.n) {
      if (!this.cv || this.W !== vw || this.H !== vh) { this.W = vw; this.H = vh; [this.cv, this.cg] = canvas(vw, vh); this.img = this.cg.createImageData(vw, vh); this.buf = new Uint32Array(this.img.data.buffer); }
      this.buf.fill(0);
      if (this.raster(cx, cy)) { this.cg.putImageData(this.img, 0, 0); g.drawImage(this.cv, cx, cy); }
    }
    if (!this.glows.length) return;
    g.globalCompositeOperation = 'lighter';
    for (const p of this.glows) {
      const f = p.life / p.max, r = p.size * (0.7 + 0.3 * f);
      if (p.x < cx - r || p.x > cx + vw + r || p.y < cy - r || p.y > cy + vh + r) continue;
      g.globalAlpha = f * 0.75; g.drawImage(glow(p.c), Math.round(p.x - r), Math.round(p.y - r), Math.round(r * 2), Math.round(r * 2));
    }
    g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
  }
  /** Pinta las partículas visibles en el búfer. Devuelve cuántas. */
  private raster(cx: number, cy: number): number {
    const { buf, W, H, k: K1, x: X, y: Y, vx: VX, vy: VY, life: L, max, size: S, col, ramp, seed } = this;
    let seen = 0;
    const tone = (i: number, f: number): number => { const r = ramp[i]!; if (!r) return col[i]!; const q = ramps[r]!; return q[Math.min(q.length - 1, Math.floor((1 - f) * q.length))]!; };
    const box = (x: number, y: number, w: number, h: number, c: number): void => {
      const x0 = x < 0 ? 0 : x, x1 = x + w > W ? W : x + w, y1 = y + h > H ? H : y + h;
      for (let j = y < 0 ? 0 : y; j < y1; j++) for (let i = x0, o = j * W + x0; i < x1; i++) buf[o++] = c;
    };
    const disc = (x: number, y: number, r: number, lvl: number, sd: number, c: number): void => {
      const m = puff(r, lvl, sd);
      for (let q = 0; q < m.length; q += 3) {
        const j = y + m[q]!;
        if (j < 0 || j >= H) continue;
        const a = Math.max(0, x + m[q + 1]!), b = Math.min(W, x + m[q + 2]!), o = j * W;
        for (let i = a; i < b; i++) buf[o + i] = c;
      }
    };
    // Humo detrás, luego sólidos y fuego, y al final lo que brilla.
    for (let pass = 0; pass < 3; pass++) for (let i = 0; i < this.n; i++) {
      const k = K1[i]!;
      if ((k === K.PUFF ? 0 : k === K.SPARK || k === K.EMBER ? 2 : 1) !== pass) continue;
      const x = Math.round(X[i]!) - cx, y = Math.round(Y[i]!) - cy;
      if (x < -20 || y < -20 || x > W + 20 || y > H + 20) continue;
      seen++;
      const f = L[i]! / max[i]!, life = L[i]!, z = Math.round(S[i]!);
      switch (k) {
        case K.PUFF: disc(x, y, Math.max(1, Math.min(18, Math.round(S[i]! * (1.35 - f * 0.6)))), f > 0.7 ? 0 : f > 0.45 ? 1 : f > 0.2 ? 2 : 3, seed[i]!, tone(i, f)); break;
        case K.DISC: disc(x, y, Math.max(1, Math.min(18, Math.round(S[i]! * (0.3 + f * 0.7)))), f > 0.18 ? 0 : 2, seed[i]!, tone(i, f)); break;
        case K.COIN: { const q = (life >> 2) & 3, w = q === 0 ? 3 : q === 2 ? 1 : 2; box(x - (w >> 1), y - 1, w, 3, tone(i, f)); if (w === 3) box(x - 1, y - 1, 1, 2, SHINE); break; }
        case K.SHELL: { const h = (life >> 2) & 1; box(x, y, h ? 2 : 1, h ? 1 : 2, tone(i, f)); break; }
        case K.GIB: { const q = Math.abs(VX[i]!) > 0.2 ? (life >> 2) & 1 : 0; box(x - 1, y - 1, z + q, z + 1 - q, tone(i, f)); box(x - 1, y - 2 + z, z, 1, CLOT); break; }
        case K.CHUNK: { const q = (life >> 2) & 1, c = tone(i, f); box(x - (z >> 1), y - (z >> 1), z + q, z + 1 - q, c); box(x - (z >> 1), y + (z >> 1), z + q, 1, (((c >>> 1) & 0x7f7f7f) | 0xff000000) >>> 0); break; }
        case K.EMBER: if (f > 0.25 || life & 2) box(x, y, 1, 1, tone(i, 0.3 + f * 0.6)); break;
        case K.SPARK: {
          const vx = VX[i]!, vy = VY[i]!, c = tone(i, 0.3 + f * 0.7), n = Math.max(1, Math.min(6, Math.ceil(Math.sqrt(vx * vx + vy * vy) * 1.6)));
          for (let q = 0; q < n; q++) box(Math.round(X[i]! - (vx * q) / 2) - cx, Math.round(Y[i]! - (vy * q) / 2) - cy, 1, 1, c);
          break;
        }
        default: box(x - (z >> 1), y - (z >> 1), z, z, tone(i, f));
      }
    }
    return seen;
  }
}
const SHINE = pack('#fff0a0'), CLOT = pack('#5c1717');
