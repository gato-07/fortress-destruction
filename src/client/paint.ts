import { FORT_W } from '../sim/fortress.ts';
import { BG, HP, LOOSE, M } from '../sim/materials.ts';
import { hash2 } from '../sim/math.ts';
import { RCHUNK, type Terrain } from '../sim/terrain.ts';
import { canvas } from './sprites.ts';

export interface Biome { sky: string[]; sun: string; hills: string[]; dirt: string[]; grass: string[]; stone: string[]; earth: string[]; snow: boolean }
export const BIOME: Biome[] = [
  { sky: ['#20264f', '#3a3f78', '#6a5590', '#a86a8f', '#e08a7c', '#f7b874', '#ffdf96'], sun: '#fff0b8', hills: ['#7a5f8f', '#4d4a78', '#2f3a5c'], dirt: ['#4a2e24', '#6b4430', '#85573a', '#9c6b45'], grass: ['#2f6b35', '#4a9440', '#79c050'], stone: ['#4b4a5c', '#646379', '#7f7f95'], earth: ['#1f1520', '#291b26', '#33222b'], snow: false },
  { sky: ['#2c6fa8', '#4a91c0', '#78b4cc', '#a9cfca', '#d9dfb8', '#f3dca0', '#f7c987'], sun: '#ffffff', hills: ['#d3a878', '#b9805a', '#8c5647'], dirt: ['#8a5a35', '#b27a45', '#cb9558', '#dfb070'], grass: ['#c99a58', '#e3bb74', '#f5d898'], stone: ['#7c5547', '#9a6c57', '#b58870'], earth: ['#33201f', '#402925', '#4d332b'], snow: false },
  { sky: ['#0c1230', '#131f47', '#1c335f', '#27507a', '#3b7590', '#64a0a6', '#a0cdc4'], sun: '#e8f4ff', hills: ['#3c5f80', '#2a4566', '#1b2d49'], dirt: ['#3a3444', '#4e4658', '#63596b', '#776c7c'], grass: ['#a9c4d8', '#d5e6f0', '#ffffff'], stone: ['#3f5168', '#566c85', '#7389a0'], earth: ['#131422', '#1a1b2c', '#222436'], snow: true },
];
const pack = (hex: string, k = 1): number => {
  const n = parseInt(hex.slice(1), 16), c = (v: number): number => Math.max(0, Math.min(255, Math.round(v * k)));
  return (255 << 24 | c(n & 255) << 16 | c((n >> 8) & 255) << 8 | c(n >> 16)) >>> 0;
};
const mul = (c: number, k: number): number => {
  const f = (s: number): number => Math.min(255, ((c >> s) & 255) * k) | 0;
  return (255 << 24 | f(16) << 16 | f(8) << 8 | f(0)) >>> 0;
};
/** Ruido suave que encaja consigo mismo cada 256 píxeles. */
function tile(x: number, y: number): number {
  const X = Math.floor(x), Y = Math.floor(y), s = (v: number): number => v * v * (3 - 2 * v), fx = s(x - X), fy = s(y - Y);
  const v = (i: number, j: number): number => hash2((X + i) & 63, (Y + j) & 63, 9);
  return (v(0, 0) * (1 - fx) + v(1, 0) * fx) * (1 - fy) + (v(0, 1) * (1 - fx) + v(1, 1) * fx) * fy;
}
const NT = 256, N1 = new Uint8Array(NT * NT), N2 = new Uint8Array(NT * NT);
for (let y = 0; y < NT; y++) for (let x = 0; x < NT; x++) { N1[y * NT + x] = hash2(x, y, 3) * 255; N2[y * NT + x] = tile(x / 4, y / 4) * 255; }

const BRICKS = [['#5d6b8c', '#71809f', '#8b9ab6'], ['#8f5a4a', '#a96c55', '#c28669']].map((r) => r.map((c) => pack(c)));
const MORTAR = [pack('#3a4460'), pack('#583530')];
const CONC = ['#76767e', '#85858c', '#9696a0'].map((c) => pack(c)), METAL = ['#4e586c', '#606c82', '#8d9bb3'].map((c) => pack(c));
const WOOD = ['#5f3b22', '#7a4d2a', '#936238'].map((c) => pack(c)), GOLDC = ['#c98a1b', '#f2b632', '#fff0a0'].map((c) => pack(c));
const RUB = ['#5c5864', '#76717d', '#918c97'].map((c) => pack(c)), TEAMC = [pack('#4f8fe8'), pack('#e2593f')], BED = ['#15131d', '#221f2d', '#2f2b3d'].map((c) => pack(c));
const RUINC = ['#6f6a5e', '#8a8474', '#a39c88'].map((c) => pack(c)), MOSS = ['#4c6b3a', '#6d8f4a'].map((c) => pack(c)), JOINT = pack('#47443c');
const BLOOD = [0, pack('#6b141a'), pack('#8f1f24'), pack('#b32a2a')], DRIED = [0, pack('#4a1016'), pack('#62151b'), pack('#7c1d20')];

/** Dibuja el terreno por trozos de 64x64 y solo rehace los que cambian. */
export class TerrainPainter {
  private readonly t: Terrain; private readonly chunks: [HTMLCanvasElement, CanvasRenderingContext2D][] = [];
  private readonly img = new ImageData(RCHUNK, RCHUNK); private readonly buf = new Uint32Array(this.img.data.buffer);
  readonly stain: Uint8Array;
  /** Primera fila no vacía de cada columna: por encima se ve el cielo aunque antes hubiera tierra. */
  readonly open: Int16Array;
  private readonly dirt: number[]; private readonly grass: number[]; private readonly stone: number[]; private readonly earth: number[];
  constructor(t: Terrain, biome: number) {
    this.t = t; this.stain = new Uint8Array(t.w * t.h); this.open = new Int16Array(t.w);
    const b = BIOME[biome]!;
    this.dirt = b.dirt.map((c) => pack(c)); this.grass = b.grass.map((c) => pack(c)); this.stone = b.stone.map((c) => pack(c)); this.earth = b.earth.map((c) => pack(c));
    for (let i = 0; i < t.rw * t.rh; i++) this.chunks.push(canvas(RCHUNK, RCHUNK));
    t.renderDirty.fill(1);
  }
  /** Salpicadura de sangre. También mancha las paredes de fondo. */
  splat(x: number, y: number, r: number): void {
    for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) if (i * i + j * j <= r * r + 0.5 && (r < 1 || N1[((y + j) & 255) * NT + ((x + i) & 255)]! > 50)) this.addStain(x + i, y + j);
  }
  private addStain(x: number, y: number): void {
    x |= 0; y |= 0;
    const t = this.t;
    if (x < 0 || y < 0 || x >= t.w || y >= t.h) return;
    const i = y * t.w + x;
    if (!t.mat[i] && t.bg[i]! <= BG.EARTH) return;
    const n = N1[(y & 255) * NT + (x & 255)]!;
    this.stain[i] = n < 70 ? 1 : n < 170 ? 2 : 3;
    t.renderDirty[(y >> 6) * t.rw + (x >> 6)] = 1;
  }
  /** Color de un material aislado, para escombros y partículas. */
  color(m: number, x: number, y: number, side: number): number { return this.solid(m, x, y, side); }

  private solid(m: number, x: number, y: number, side: number): number {
    const n = N1[(y & 255) * NT + (x & 255)]!, n2 = N2[(y & 255) * NT + (x & 255)]!, s = n < 60 ? 0 : n < 205 ? 1 : 2;
    switch (m) {
      case M.DIRT: return this.dirt[(n2 >> 6) + (n < 24 ? -1 : 0) < 0 ? 0 : (n2 >> 6) - (n < 24 && n2 >> 6 ? 1 : 0)]!;
      case M.LOOSE_DIRT: return this.dirt[1 + s]!;
      case M.GRASS: return this.grass[s]!;
      case M.STONE: return this.stone[n2 < 95 ? 0 : n2 < 165 ? 1 : 2]!;
      case M.GOLD: return n < 80 ? this.dirt[1]! : GOLDC[n < 170 ? 0 : n < 230 ? 1 : 2]!;
      case M.BEDROCK: return BED[n2 < 100 ? 0 : n2 < 160 ? 1 : 2]!;
      case M.BRICK: {
        const row = Math.floor(y / 5), bx = x + (row & 1 ? 5 : 0);
        if (y % 5 === 0 || bx % 10 === 0) return MORTAR[side]!;
        const v = N1[((row * 7) & 255) * NT + (Math.floor(bx / 10) & 255)]!;
        return BRICKS[side]![y % 5 === 1 ? 2 : v < 70 ? 0 : v < 220 || s < 2 ? 1 : 2]!;
      }
      case M.CONCRETE: return y % 16 === 0 || x % 24 === 0 ? mul(CONC[0]!, 0.75) : y % 16 === 1 ? CONC[2]! : CONC[s === 2 ? 1 : n2 < 110 ? 0 : 1]!;
      case M.METAL: {
        const px = x % 12, py = y % 12;
        if (px === 0 || py === 0) return METAL[0]!;
        if ((px === 2 || px === 10) && (py === 2 || py === 10)) return METAL[2]!;
        return px === 1 || py === 1 ? METAL[2]! : METAL[1]!;
      }
      case M.WOOD: return WOOD[(x + (n >> 7)) % 4 === 0 ? 0 : s]!;
      case M.PLATFORM: return y % 4 === 3 || x % 9 === 0 ? WOOD[0]! : WOOD[y % 4 === 0 ? 2 : 1]!;
      case M.DOOR0: case M.DOOR1: return y % 14 < 3 ? METAL[y % 14 === 1 ? 2 : 0]! : x % 4 === 0 ? WOOD[0]! : y % 14 === 8 ? TEAMC[m - M.DOOR0]! : WOOD[s ? 1 : 2]!;
      case M.RUIN: {
        // Sillares grandes e irregulares con musgo.
        const row = Math.floor(y / 8), bx = x + (row & 1 ? 7 : 0) + (N1[(row * 11) & 255]! & 3), v = N1[((row * 5) & 255) * NT + (Math.floor(bx / 14) & 255)]!;
        if (n2 > 172 && n > 90) return MOSS[n & 1]!;
        if (y % 8 === 0 || bx % 14 === 0) return JOINT;
        return RUINC[y % 8 === 1 ? 2 : v < 90 ? 0 : s === 2 ? 2 : 1]!;
      }
      case M.LADDER: return WOOD[y % 5 === 0 ? 2 : 1]!;
      case M.COLUMN: if (x > FORT_W && x < this.t.w - FORT_W) return mul(RUINC[1]!, x % 4 === 0 ? 0.42 : x % 4 === 1 ? 0.85 : 0.62); return mul(side ? BRICKS[1]![1]! : BRICKS[0]![1]!, x % 4 === 0 ? 0.45 : x % 4 === 1 ? 0.92 : 0.7);
      default: return RUB[s]!;
    }
  }

  private repaint(k: number): void {
    const { t, buf, stain } = this, { w, h, mat, hp, bg } = t;
    const ox = (k % t.rw) * RCHUNK, oy = Math.floor(k / t.rw) * RCHUNK;
    const sky = new Int16Array(RCHUNK);
    for (let i = 0; i < RCHUNK; i++) { let m = h; for (let q = Math.max(0, ox + i - 7); q <= Math.min(w - 1, ox + i + 7); q++) m = Math.min(m, this.open[q]!); sky[i] = m; }
    for (let j = 0; j < RCHUNK; j++) for (let i = 0; i < RCHUNK; i++) {
      const x = ox + i, y = oy + j, o = j * RCHUNK + i;
      if (x >= w || y >= h) { buf[o] = 0; continue; }
      const q = y * w + x, m = mat[q]!, side = x < w / 2 ? 0 : 1;
      // Entre los peldaños de una escalera se ve el fondo.
      const rail = m === M.LADDER && (mat[q - 1] !== M.LADDER || mat[q + 1] !== M.LADDER || y % 5 === 0);
      if (!m || (m === M.LADDER && !rail)) {
        const b = bg[q]!;
        if (!b || (b === BG.EARTH && y < sky[i]!)) { buf[o] = 0; continue; }
        let c = b === BG.EARTH ? this.earth[N2[(y & 255) * NT + (x & 255)]! >> 7 ? 1 : N1[(y & 255) * NT + (x & 255)]! < 40 ? 2 : 0]!
          : mul(this.solid(b === BG.BRICK ? M.BRICK : b === BG.METAL ? M.METAL : b === BG.RUIN ? M.RUIN : M.CONCRETE, x, y, side), 0.36);
        // Sombra del techo y de la pared izquierda, que se difumina en unos píxeles.
        let sh = 1;
        for (let d = 1; d <= 6 && sh === 1; d++) if ((y >= d && mat[q - w * d]) || (d < 4 && x >= d && mat[q - d] && mat[q - d] !== M.LADDER)) sh = 0.5 + d * 0.075;
        if (sh < 1) c = mul(c, sh);
        if (stain[q] && b > BG.EARTH) c = DRIED[stain[q]!]!;
        buf[o] = c;
        continue;
      }
      let c = this.solid(m, x, y, side);
      const up = y > 0 && !mat[q - w], dn = y < h - 1 && !mat[q + w], sd = (x > 0 && !mat[q - 1]) || (x < w - 1 && !mat[q + 1]);
      if (m !== M.COLUMN && m !== M.LADDER) { if (up) c = mul(c, 1.32); else if (dn || sd) c = mul(c, 0.58); else if (y > 1 && !mat[q - 2 * w]) c = mul(c, 1.14); else if ((x > 1 && !mat[q - 2]) || (x < w - 2 && !mat[q + 2]) || (y < h - 2 && !mat[q + 2 * w])) c = mul(c, 0.82); }
      const f = hp[q]! / HP[m]!;
      if (f < 0.75 && N1[((y * 3) & 255) * NT + ((x * 5) & 255)]! > 90 + f * 180) c = mul(c, 0.55);
      if (stain[q]) c = BLOOD[stain[q]!]!;
      buf[o] = c;
    }
    this.chunks[k]![1].putImageData(this.img, 0, 0);
  }

  /** Recalcula las columnas de los trozos modificados y repinta debajo si se abren o se cierran al cielo. */
  private refreshOpen(): void {
    const { t, open } = this, { w, h, mat } = t;
    for (let c = 0; c < t.rw; c++) {
      let dirty = false, changed = false;
      for (let r = 0; r < t.rh; r++) if (t.renderDirty[r * t.rw + c]) { dirty = true; break; }
      if (!dirty) continue;
      for (let x = c * RCHUNK; x < Math.min(w, (c + 1) * RCHUNK); x++) {
        let y = 0; while (y < h && (!mat[y * w + x] || LOOSE[mat[y * w + x]!] || mat[y * w + x] === M.LADDER)) y++; // los escombros en caída no tapan el cielo
        if (open[x] !== y) { if (Math.max(y, open[x]!) > t.ground - 60) changed = true; open[x] = y; }
      }
      if (changed) for (let r = Math.floor((t.ground - 60) / RCHUNK); r < t.rh; r++) for (let q = Math.max(0, c - 1); q <= Math.min(t.rw - 1, c + 1); q++) t.renderDirty[r * t.rw + q] = 1;
    }
  }

  draw(g: CanvasRenderingContext2D, cx: number, cy: number, vw: number, vh: number): void {
    const { t } = this;
    this.refreshOpen();
    const x0 = Math.max(0, cx >> 6), x1 = Math.min(t.rw - 1, (cx + vw) >> 6), y0 = Math.max(0, cy >> 6), y1 = Math.min(t.rh - 1, (cy + vh) >> 6);
    for (let r = y0; r <= y1; r++) for (let c = x0; c <= x1; c++) {
      const k = r * t.rw + c;
      if (t.renderDirty[k]) { t.renderDirty[k] = 0; this.repaint(k); }
      g.drawImage(this.chunks[k]![0], c * RCHUNK - cx, r * RCHUNK - cy);
    }
  }
}

export const css = (c: number): string => `rgb(${c & 255},${(c >> 8) & 255},${(c >> 16) & 255})`;
