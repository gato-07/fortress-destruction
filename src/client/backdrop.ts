import { hash2, noise } from '../sim/math.ts';
import { BIOME, type Biome } from './paint.ts';
import { glow } from './particles.ts';
import { canvas } from './sprites.ts';

const W = 1024, H = 260;
/** Una capa del fondo: cuánto se mueve respecto a la cámara (0 = pegada al cielo, 1 = al terreno) y a qué altura queda. */
interface Layer { cv: HTMLCanvasElement; fx: number; fy: number; base: number; drift: number; fill: string }
const hex = (c: string): [number, number, number] => { const n = parseInt(c.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
const mix = (a: string, b: string, k: number): string => { const p = hex(a), q = hex(b); return `#${p.map((v, i) => Math.round(v + (q[i]! - v) * k).toString(16).padStart(2, '0')).join('')}`; };

/** Cielo y siete planos de paisaje con paralaje en los dos ejes. */
export class Backdrop {
  private readonly b: Biome; private readonly biome: number; private readonly seed: number;
  private sky: HTMLCanvasElement | null = null; private readonly layers: Layer[] = []; private readonly clouds: { cv: HTMLCanvasElement; x: number; y: number; f: number; v: number }[] = [];

  constructor(biome: number, seed: number) {
    this.b = BIOME[biome]!; this.biome = biome; this.seed = seed & 0xffff;
    const haze = this.b.sky[4]!, [far, mid, near] = this.b.hills as [string, string, string];
    // De lejos a cerca: cuanto más lejos, más se funde con el color del horizonte.
    this.ridge(mix(far, haze, 0.62), 0.05, 0.1, -8, 84, 6, 16, 'pico');
    this.ridge(mix(far, haze, 0.3), 0.11, 0.18, 2, 62, 8, 13, 'pico');
    this.ridge(mix(mid, haze, 0.34), 0.19, 0.28, 2, 62, 6, 10, 'castillo');
    this.ridge(mix(mid, haze, 0.1), 0.29, 0.4, 16, 46, 8, 8, 'arbol');
    this.ridge(mix(near, haze, 0.12), 0.42, 0.55, 30, 36, 9, 7, 'arbol');
    this.ridge(near, 0.58, 0.72, 44, 24, 11, 6, 'mata');
    for (let i = 0; i < 11; i++) {
      const deep = i < 5, big = deep ? 0.7 : 1.25, w = Math.round(110 * big), h = Math.round(34 * big), [cv, g] = canvas(w, h);
      const lit = mix(this.b.sky[5]!, '#ffffff', deep ? 0.15 : 0.4), body = mix(this.b.sky[4]!, this.b.sky[5]!, 0.5), low = mix(this.b.sky[3]!, body, 0.45);
      for (const [c, dy] of [[low, 3], [body, 0], [lit, -3]] as const) {
        g.fillStyle = c;
        for (let q = 0; q < 9; q++) {
          const r = (5 + hash2(i, q, 4) * 9) * big * (dy < 0 ? 0.72 : 1), x = w * 0.2 + hash2(i, q, 5) * w * 0.6, y = h * 0.62 + dy;
          for (let k = Math.ceil(-r); k <= (dy > 0 ? r * 0.35 : 0); k++) { const s = Math.round(Math.sqrt(Math.max(0, r * r - k * k)) * 1.25); g.fillRect(Math.round(x - s), Math.round(y + k), s * 2, 1); }
        }
      }
      this.clouds.push({ cv, x: hash2(i, 1, 6) * 1400, y: deep ? 34 + hash2(i, 2, 6) * 70 : 4 + hash2(i, 2, 6) * 46, f: deep ? 0.035 + i * 0.004 : 0.09 + i * 0.012, v: deep ? 0.02 : 0.05 + i * 0.005 });
    }
  }

  /** Dibuja una cadena que encaja consigo misma cada 1024 px. */
  private ridge(col: string, fx: number, fy: number, base: number, amp: number, freq: number, rough: number, deco: 'pico' | 'castillo' | 'arbol' | 'mata'): void {
    const [cv, g] = canvas(W, H), id = this.layers.length, s = this.seed + id * 17, { b } = this, desert = this.biome === 1;
    const loop = (x: number, f: number, z: number): number => { const p = (x / W) * f, a = noise(p, 0, s + z), e = noise(p + f, 0, s + z), k = x / W; return a * k + e * (1 - k); };
    const lit = mix(col, b.sun, 0.22), dark = mix(col, '#0b0a18', 0.16), foot = mix(col, b.sky[4]!, deco === 'mata' ? 0.05 : 0.38);
    const top = new Int16Array(W);
    for (let x = 0; x < W; x++) {
      let n = loop(x, freq, 0);
      if (deco === 'pico') n = 1 - Math.abs(n * 2 - 1); // crestas afiladas
      if (desert && deco === 'castillo') n = Math.min(0.62, Math.max(0.2, n * 1.5 - 0.3)); // mesetas
      top[x] = Math.round(H - 120 - n * amp - loop(x, freq * 5, 3) * rough);
    }
    // Píxel a píxel sobre un búfer: con fillRect esto tardaba segundos.
    const img = g.createImageData(W, H), buf = new Uint32Array(img.data.buffer);
    const u = (c: string): number => { const [r, q, l] = hex(c); return (255 << 24 | l << 16 | q << 8 | r) >>> 0; };
    const C = u(col), L = u(lit), D = u(dark), F = u(foot), S = u(mix('#e8f4ff', col, 0.25 + id * 0.1));
    for (let x = 0; x < W; x++) {
      const y = top[x]!, slope = top[(x + 3) % W]! - top[(x + W - 3) % W]!;
      const snow = b.snow && deco === 'pico' ? Math.round(Math.max(0, 130 - y) * 0.35 + hash2(x >> 1, 1, id) * 7) : 0;
      for (let q = y; q < H; q++) {
        const k = q - y, d = k / 46, t = k < 46 ? hash2(x >> 1, q >> 1, id) : 0;
        // Vertiente iluminada, vertiente en sombra, nieve y niebla al pie.
        let c = k === 0 ? L : slope < -1 && t > 0.5 + d * 1.8 ? L : slope > 1 && t > 0.42 + d * 1.6 ? D : C;
        if (k < snow) c = S;
        if (q >= H - 96 && (q - (H - 96)) / 60 > [0.15, 0.65, 0.9, 0.4][(x & 1) + (q & 1) * 2]!) c = F;
        buf[q * W + x] = c;
      }
    }
    g.putImageData(img, 0, 0);
    const ink = mix(col, '#0b0a18', 0.24);
    if (deco === 'castillo') for (let i = 0; i < 3; i++) this.ruin(g, 120 + i * 330 + hash2(i, 3, s) * 120, top, ink, lit);
    if (deco === 'arbol' || deco === 'mata') {
      const step = deco === 'mata' ? 5 : 8;
      for (let x = 3; x < W - 8; x += step + Math.floor(hash2(x, 5, s) * step * (desert ? 9 : 1.4))) {
        const y = top[x]! + 2, h = (deco === 'mata' ? 7 : 13) + hash2(x, 6, s) * (id * 3), c = hash2(x, 7, s) < 0.5 ? ink : col;
        g.fillStyle = c;
        if (desert) { g.fillRect(x, y - h * 0.8, 3, h * 0.8); g.fillRect(x - 4, y - h * 0.5, 4, 2); g.fillRect(x - 4, y - h * 0.68, 2, h * 0.2); g.fillRect(x + 3, y - h * 0.38, 4, 2); g.fillRect(x + 5, y - h * 0.6, 2, h * 0.24); } else if (b.snow || hash2(x, 8, s) < 0.55) {
          for (let k = 0; k < h; k++) { const w = Math.round((k % 5) * 0.55 + k * 0.24); g.fillRect(x - w, y - h + k, w * 2 + 1, 1); if (b.snow && k % 5 === 0) { g.fillStyle = mix(c, '#ffffff', 0.45); g.fillRect(x - w, y - h + k, w + 1, 1); g.fillStyle = c; } }
        } else { const r = h * 0.38; g.fillRect(x, y - h * 0.5, 2, h * 0.5); for (let k = -r; k <= r; k++) { const w = Math.round(Math.sqrt(r * r - k * k) * 1.15); g.fillRect(x + 1 - w, Math.round(y - h * 0.65 + k), w * 2, 1); } g.fillStyle = lit; g.fillRect(x - 1, Math.round(y - h), 3, 1); }
      }
    }
    this.layers.push({ cv, fx, fy, base, drift: 0, fill: foot });
  }
  /** Castillo lejano en ruinas, con alguna ventana encendida. */
  private ruin(g: CanvasRenderingContext2D, x: number, top: Int16Array, ink: string, lit: string): void {
    x = Math.round(x); const y = Math.max(top[x]!, top[Math.min(W - 1, x + 44)]!) + 4;
    const tower = (dx: number, w: number, h: number): void => {
      g.fillStyle = ink; g.fillRect(x + dx, y - h, w, h + 6);
      for (let k = 0; k < w; k += 4) g.fillRect(x + dx + k, y - h - 3, 2, 3);
      g.fillStyle = lit; g.fillRect(x + dx, y - h, 1, h);
      g.fillStyle = '#ffd98a'; for (let k = 6; k < h - 4; k += 9) if (hash2(x + dx, k, 2) < 0.45) g.fillRect(x + dx + (w >> 1), y - h + k, 1, 2);
    };
    tower(8, 34, 15); tower(0, 10, 34); tower(20, 9, 46); tower(38, 10, 28);
  }

  draw(g: CanvasRenderingContext2D, cx: number, cy: number, vw: number, vh: number, ground: number, time: number): void {
    const { b } = this;
    if (!this.sky || this.sky.width !== vw || this.sky.height !== vh) {
      const [c, q] = canvas(vw, vh), n = b.sky.length;
      for (let y = 0; y < vh; y++) for (let x = 0; x < vw; x += 2) {
        const f = (y / vh) * 1.2 * (n - 1), d = [0.1, 0.6, 0.85, 0.35][((x >> 1) & 1) + (y & 1) * 2]!;
        q.fillStyle = b.sky[Math.min(n - 1, Math.floor(f + d))]!; q.fillRect(x, y, 2, 1);
      }
      this.sky = c;
    }
    g.drawImage(this.sky, 0, 0);
    // Todo se ancla al nivel del suelo en pantalla: al subir la cámara, lo cercano baja más deprisa.
    const horizon = vh * 0.66, dy = ground - cy - horizon;
    if (b.snow) {
      for (let i = 0; i < 110; i++) { if ((time + i * 37) % 200 < 9) continue; g.fillStyle = i % 4 ? '#7fa3c4' : '#ffffff'; const x = (hash2(i, 1) * vw * 1.3 - cx * 0.012 + vw * 4) % (vw * 1.3); g.fillRect(x | 0, (hash2(i, 2) * vh * 0.6 + dy * 0.02) | 0, 1, 1); }
      g.globalCompositeOperation = 'lighter'; // aurora
      for (let x = 0; x < vw; x += 2) { const w = x + cx * 0.02, k = Math.sin(w * 0.013 + time * 0.004) * 16 + Math.sin(w * 0.031 - time * 0.006) * 7, l = 24 + Math.sin(w * 0.05 + time * 0.01) * 12; g.fillStyle = '#0d3a30'; g.fillRect(x, (vh * 0.2 + k) | 0, 2, l); g.fillStyle = '#10264a'; g.fillRect(x, (vh * 0.2 + k - l * 0.6) | 0, 2, l); }
      g.globalCompositeOperation = 'source-over';
    }
    const sx = Math.round(vw * 0.7 - cx * 0.022), sy = Math.round(vh * 0.27 + dy * 0.05);
    g.globalCompositeOperation = 'lighter';
    for (const [r, a] of [[110, 0.22], [58, 0.4]] as const) { g.globalAlpha = a; g.drawImage(glow(b.sun), sx - r, sy - r, r * 2, r * 2); }
    g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; g.fillStyle = b.sun;
    for (let y = -15; y <= 15; y++) { const w = Math.round(Math.sqrt(15.4 * 15.4 - y * y)); if (this.biome === 0 && y > 3 && y % 4 === 0) continue; g.fillRect(sx - w, sy + y, w * 2, 1); }
    if (b.snow) { g.fillStyle = '#c4d8ea'; g.fillRect(sx - 6, sy - 5, 5, 4); g.fillRect(sx + 3, sy + 3, 4, 3); g.fillRect(sx + 2, sy - 9, 3, 2); }
    const cloud = (from: number, to: number): void => { for (let i = from; i < to; i++) { const c = this.clouds[i]!, span = vw + 520, x = (((c.x + time * c.v - cx * c.f) % span) + span) % span - 180; g.drawImage(c.cv, Math.round(x), Math.round(c.y + dy * c.f * 1.6)); } };
    cloud(0, 5);
    this.layers.forEach((l, i) => {
      if (i === 2) { cloud(5, 11); if (!b.snow) this.birds(g, cx, dy, vw, vh, time); }
      const x = -((((cx * l.fx) | 0) % W) + W) % W, y = Math.round(horizon + l.base + dy * l.fy - (H - 100));
      for (let q = x; q < vw; q += W) g.drawImage(l.cv, q, y);
      if (y + H < vh) { g.fillStyle = l.fill; g.fillRect(0, y + H, vw, vh - y - H); }
    });
  }
  private birds(g: CanvasRenderingContext2D, cx: number, dy: number, vw: number, vh: number, time: number): void {
    g.fillStyle = mix(this.b.hills[2]!, this.b.sky[3]!, 0.3);
    for (let i = 0; i < 7; i++) {
      const span = vw + 160, x = Math.round((((time * 0.22 + i * 13 + (i % 3) * 8 - cx * 0.14) % span) + span) % span - 60), y = Math.round(vh * 0.24 + (i % 3) * 7 + i * 2 + Math.sin(time * 0.02 + i) * 4 + dy * 0.16), up = ((time >> 3) + i) % 4;
      g.fillRect(x, y, 2, 1); const w = up === 0 ? -1 : up === 2 ? 1 : 0; g.fillRect(x - 2, y + w, 2, 1); g.fillRect(x + 2, y + w, 2, 1);
    }
  }

  /** Copos, polen o polvo entre la cámara y el terreno: se mueven más que el suelo. `open` evita que caigan en interiores. */
  weather(g: CanvasRenderingContext2D, cx: number, cy: number, vw: number, vh: number, time: number, open: Int16Array): void {
    const n = this.biome === 2 ? 130 : this.biome === 1 ? 60 : 46;
    for (let i = 0; i < n; i++) {
      const z = 0.75 + hash2(i, 1, 11) * 0.8, sw = vw + 40, sh = vh + 40, a = hash2(i, 2, 11), e = hash2(i, 3, 11), wob = Math.sin(time * 0.02 + i) * 9;
      const vx = this.biome === 2 ? -0.35 : this.biome === 1 ? 1.5 : 0.16, vy = this.biome === 2 ? 0.65 : this.biome === 1 ? 0.12 : -0.07;
      const x = ((((a * sw + (time * vx - cx) * z + wob) % sw) + sw) % sw) - 20, y = ((((e * sh + (time * vy - cy) * z) % sh) + sh) % sh) - 20;
      const col = Math.round(x + cx);
      if (col < 0 || col >= open.length || y + cy > open[col]! - 2) continue;
      if (this.biome === 2) { g.fillStyle = z > 1.2 ? '#ffffff' : '#bcd4e6'; const s = z > 1.35 ? 2 : 1; g.fillRect(x | 0, y | 0, s, s); } else if (this.biome === 1) { g.fillStyle = '#f5d89890'; g.fillRect(x | 0, y | 0, z > 1.2 ? 4 : 2, 1); } else { g.fillStyle = i % 5 === 0 ? '#f7b874' : Math.sin(time * 0.05 + i * 2) > 0 ? '#ffe9a8' : '#ffe9a840'; g.fillRect(x | 0, y | 0, i % 5 === 0 ? 2 : 1, 1); }
    }
  }
}
