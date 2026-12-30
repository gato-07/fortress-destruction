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
export const K = { /** cuadrado que rebota */ BIT: 0, BLOOD: 1, /** disco de color plano */ DISC: 2, /** disco tramado que crece y se deshace */ PUFF: 3, /** estela en la dirección de avance */ SPARK: 4, /** brasa que flota */ EMBER: 5, /** resplandor aditivo */ GLOW: 6, /** gira y suelta humo */ CHUNK: 7, /** moneda */ COIN: 8, SHELL: 9, /** trozo de carne que gotea */ GIB: 10 } as const;
export interface Part { k: number; x: number; y: number; vx: number; vy: number; life: number; max: number; g: number; size: number; c: string; ramp: Ramp | null; seed: number }
interface Emitter { life: number; age: number; f: (age: number) => void }
const R = Math.random, MAX = 5200;

const puffs = new Map<string, HTMLCanvasElement>();
/** Disco con borde irregular; `lvl` 0..3 va abriendo la trama hasta deshacerlo. */
function puff(r: number, c: string, lvl: number, seed: number): HTMLCanvasElement {
  const k = `${r}|${c}|${lvl}|${seed}`, hit = puffs.get(k);
  if (hit) return hit;
  const [cv, g] = canvas(r * 2 + 1, r * 2 + 1);
  g.fillStyle = c;
  for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) {
    const d = Math.sqrt(x * x + y * y) / (r + 0.3), n = hash2((x >> 1) + 50, (y >> 1) + 50, seed);
    if (d > 0.72 + n * 0.3) continue;
    const t = ((x & 1) + (y & 1) * 2 + ((x ^ y) & 1)) % 4;
    if (lvl && (lvl === 1 ? t === 3 : lvl === 2 ? t > 1 : t !== 0)) continue;
    g.fillRect(x + r, y + r, 1, 1);
  }
  puffs.set(k, cv);
  return cv;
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

export class Particles {
  list: Part[] = []; private emitters: Emitter[] = [];
  clear(): void { this.list = []; this.emitters = []; }
  add(k: number, x: number, y: number, vx: number, vy: number, life: number, size: number, g: number, c: string | Ramp): void {
    if (this.list.length >= MAX) return;
    life = Math.ceil(life); // entera: hay efectos que saltan cada n pasos
    this.list.push({ k, x, y, vx, vy, life, max: life, g, size, c: typeof c === 'string' ? c : c[0]!, ramp: typeof c === 'string' ? null : c, seed: (R() * 4) | 0 });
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
  glow(x: number, y: number, r: number, life: number, c: string): void { this.add(K.GLOW, x, y, 0, 0, life, r, 0, c); }

  step(t: Terrain, stain: (x: number, y: number, r: number) => void): void {
    for (const e of this.emitters) { e.f(e.age++); e.life--; }
    this.emitters = this.emitters.filter((e) => e.life > 0);
    let n = 0;
    for (const p of this.list) {
      p.life--;
      if (p.life <= 0) continue;
      this.list[n++] = p;
      p.vy += p.g; p.x += p.vx; p.y += p.vy;
      switch (p.k) {
        case K.DISC: case K.PUFF: p.vx *= 0.94; p.vy *= 0.95; break;
        case K.EMBER: p.vx += (R() - 0.5) * 0.16; p.vx *= 0.97; p.vy *= 0.98; break;
        case K.GLOW: break;
        case K.BLOOD:
          p.vx *= 0.99;
          if (t.solid(p.x, p.y)) {
            stain(p.x, p.y, p.size > 1 ? p.size : p.seed & 1);
            // Lo que da en una pared resbala dejando rastro.
            if (p.size > 1 && t.solid(p.x, p.y - 4) && p.seed < 3) { p.x -= p.vx; p.vx = 0; p.vy = 0.25; p.g = 0; p.size = 1; p.life = Math.min(p.life, 30); p.seed = 3; } else p.life = 1;
          } else if (p.g === 0) { stain(p.x + 1, p.y, 0); stain(p.x - 1, p.y, 0); } else if (p.life % 8 === 0 && p.seed < 2) stain(p.x, p.y, p.size - 1); // y salpica la pared del fondo
          break;
        case K.GIB:
          if (t.solid(p.x, p.y)) { p.x -= p.vx; p.y -= p.vy; if (Math.abs(p.vy) > 0.6) stain(p.x, p.y + 2, 1); p.vy *= -0.3; p.vx *= 0.55; } else if (p.life % 4 === 0 && Math.abs(p.vx) + Math.abs(p.vy) > 1) this.add(K.BLOOD, p.x, p.y, p.vx * 0.2, 0.2, 60, 1, 0.14, GORE[2]);
          break;
        default:
          if (!t.solid(p.x, p.y)) { if (p.k === K.CHUNK && p.life % 3 === 0 && Math.abs(p.vx) + Math.abs(p.vy) > 1.2) this.add(K.PUFF, p.x, p.y, 0, -0.1, 18 + R() * 14, 1 + p.size * 0.5, 0, SMOKE); break; }
          p.y -= p.vy; p.x -= p.vx; p.vy *= -0.38; p.vx *= 0.62;
          if (p.k === K.SPARK) p.life -= 6;
      }
    }
    this.list.length = n;
  }

  draw(g: CanvasRenderingContext2D, cx: number, cy: number, vw: number, vh: number): void {
    const see = (p: Part, m: number): boolean => p.x > cx - m && x1 > p.x - m && p.y > cy - m && y1 > p.y - m, x1 = cx + vw, y1 = cy + vh;
    const tone = (p: Part, f: number): string => (p.ramp ? p.ramp[Math.min(p.ramp.length - 1, Math.floor((1 - f) * p.ramp.length))]! : p.c);
    // Humo detrás, luego sólidos y fuego, y al final lo que brilla.
    for (const p of this.list) if (p.k === K.PUFF && see(p, 20)) {
      const f = p.life / p.max, r = Math.max(1, Math.min(18, Math.round(p.size * (1.35 - f * 0.6))));
      g.drawImage(puff(r, tone(p, f), f > 0.7 ? 0 : f > 0.45 ? 1 : f > 0.2 ? 2 : 3, p.seed), Math.round(p.x) - r, Math.round(p.y) - r);
    }
    for (const p of this.list) {
      if (p.k === K.PUFF || p.k === K.SPARK || p.k === K.EMBER || p.k === K.GLOW || !see(p, 16)) continue;
      const f = p.life / p.max, x = Math.round(p.x), y = Math.round(p.y);
      if (p.k === K.DISC) { const r = Math.max(1, Math.min(18, Math.round(p.size * (0.3 + f * 0.7)))); g.drawImage(puff(r, tone(p, f), f > 0.18 ? 0 : 2, p.seed), x - r, y - r); continue; }
      g.fillStyle = tone(p, f);
      if (p.k === K.COIN) { const w = [3, 2, 1, 2][(p.life >> 2) & 3]!; g.fillRect(x - (w >> 1), y - 1, w, 3); if (w === 3) { g.fillStyle = '#fff0a0'; g.fillRect(x - 1, y - 1, 1, 2); } } else if (p.k === K.SHELL) { const h = (p.life >> 2) & 1; g.fillRect(x, y, h ? 2 : 1, h ? 1 : 2); } else if (p.k === K.GIB) { const z = p.size, q = Math.abs(p.vx) > 0.2 ? (p.life >> 2) & 1 : 0; g.fillRect(x - 1, y - 1, z + q, z + 1 - q); g.fillStyle = '#5c1717'; g.fillRect(x - 1, y - 2 + z, z, 1); } else if (p.k === K.CHUNK) { const z = Math.round(p.size), q = (p.life >> 2) & 1; g.fillRect(x - (z >> 1), y - (z >> 1), z + q, z + 1 - q); g.fillStyle = '#00000050'; g.fillRect(x - (z >> 1), y + (z >> 1), z + q, 1); } else g.fillRect(x - (p.size >> 1), y - (p.size >> 1), p.size, p.size);
    }
    g.globalCompositeOperation = 'lighter';
    for (const p of this.list) {
      const f = p.life / p.max;
      if (p.k === K.GLOW) { if (!see(p, p.size)) continue; const r = p.size * (0.7 + 0.3 * f); g.globalAlpha = f * 0.75; g.drawImage(glow(p.c), Math.round(p.x - r), Math.round(p.y - r), Math.round(r * 2), Math.round(r * 2)); g.globalAlpha = 1; continue; }
      if ((p.k !== K.SPARK && p.k !== K.EMBER) || !see(p, 10)) continue;
      g.fillStyle = tone(p, p.k === K.EMBER ? 0.3 + f * 0.6 : f);
      if (p.k === K.EMBER) { if (f > 0.25 || p.life & 2) g.fillRect(Math.round(p.x), Math.round(p.y), 1, 1); continue; }
      const n = Math.max(1, Math.min(6, Math.ceil(Math.hypot(p.vx, p.vy) * 1.6)));
      for (let i = 0; i < n; i++) g.fillRect(Math.round(p.x - (p.vx * i) / 2), Math.round(p.y - (p.vy * i) / 2), 1, 1);
    }
    g.globalCompositeOperation = 'source-over';
  }
}
