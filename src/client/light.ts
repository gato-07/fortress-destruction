import { glow } from './particles.ts';
import { canvas } from './sprites.ts';

export interface Light { x: number; y: number; r: number; c: string; /** Intensidad 0..1. */ k: number; /** Halo visible además de iluminar. */ halo: number }
const Q = 4; // píxeles de juego por celda de luz

/** Penumbra en interiores y bajo tierra, con focos de color. Se calcula a un cuarto de resolución. */
export class LightMap {
  private cv: HTMLCanvasElement | null = null; private g!: CanvasRenderingContext2D; private img!: ImageData; private buf!: Uint32Array;
  readonly lights: Light[] = [];
  add(x: number, y: number, r: number, c: string, k = 1, halo = 0): void { this.lights.push({ x, y, r, c, k, halo }); }

  /** `open[x]` es la primera fila sólida de cada columna: por encima hay cielo abierto. */
  draw(g: CanvasRenderingContext2D, cx: number, cy: number, vw: number, vh: number, open: Int16Array, halos = true): void {
    const w = Math.ceil(vw / Q) + 2, h = Math.ceil(vh / Q) + 2, n = open.length;
    if (!this.cv || this.cv.width !== w || this.cv.height !== h) { [this.cv, this.g] = canvas(w, h); this.img = this.g.createImageData(w, h); this.buf = new Uint32Array(this.img.data.buffer); }
    const ox = Math.floor(cx / Q) * Q, oy = Math.floor(cy / Q) * Q;
    for (let i = 0; i < w; i++) {
      // La luz del cielo se cuela un poco de lado: cuenta la mejor columna cercana.
      const x = ox + i * Q; let top = -1;
      for (let d = -3; d <= 3; d++) { const q = Math.max(0, Math.min(n - 1, x + d * 7)); top = Math.max(top, open[q]! - Math.abs(d) * 9); }
      for (let j = 0; j < h; j++) {
        const d = oy + j * Q - top, f = d < 8 ? 0 : Math.min(1, (d - 8) / 110), v = Math.round((1 - f * 0.56) * 24) / 24;
        this.buf[j * w + i] = (255 << 24 | Math.min(255, 255 * (v + f * 0.09)) << 16 | (255 * (v + f * 0.01)) << 8 | (255 * v)) >>> 0;
      }
    }
    const q = this.g;
    q.putImageData(this.img, 0, 0);
    q.globalCompositeOperation = 'lighter';
    for (const l of this.lights) {
      const r = l.r / Q, x = (l.x - ox) / Q, y = (l.y - oy) / Q;
      if (x < -r || y < -r || x > w + r || y > h + r) continue;
      q.globalAlpha = Math.min(1, l.k); q.drawImage(glow(l.c), x - r, y - r, r * 2, r * 2);
    }
    q.globalAlpha = 1; q.globalCompositeOperation = 'source-over';
    g.imageSmoothingEnabled = true; g.globalCompositeOperation = 'multiply';
    g.drawImage(this.cv, ox - cx - Q / 2, oy - cy - Q / 2, w * Q, h * Q);
    g.imageSmoothingEnabled = false; g.globalCompositeOperation = 'lighter';
    for (const l of this.lights) {
      if (!halos || !l.halo || l.x < cx - l.r || l.y < cy - l.r || l.x > cx + vw + l.r || l.y > cy + vh + l.r) continue;
      const r = Math.round(l.r * 0.6);
      g.globalAlpha = Math.min(1, l.halo); g.drawImage(glow(l.c), Math.round(l.x - cx) - r, Math.round(l.y - cy) - r, r * 2, r * 2);
    }
    g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    this.lights.length = 0;
  }
}
