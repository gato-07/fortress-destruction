import { BG, BURN, COST, FORT, HP, LOOSE, M, SOIL, SOLID } from './materials.ts';
import { hash2 } from './math.ts';

export const RCHUNK = 64; // trozo de render
const ACH = 32; // trozo de actividad del autómata
export const BLOCK = 4; // bloque estructural
const BUDGET = 150; // voladizo máximo acumulado
const INF = 999;
/** Bloques de peso que aguanta un píxel de cada material de obra (0 = sin límite). */
const LOADCAP = new Float32Array(HP.length);
LOADCAP[M.BRICK] = 42; LOADCAP[M.CONCRETE] = 68; LOADCAP[M.METAL] = 104; LOADCAP[M.COLUMN] = 73; LOADCAP[M.WOOD] = 39; LOADCAP[M.PLATFORM] = 39; LOADCAP[M.DOOR0] = 39; LOADCAP[M.DOOR1] = 39; LOADCAP[M.LADDER] = 39; LOADCAP[M.RUIN] = 60;
/** Parte del área de una explosión que llega a arrancar lo que no es fortaleza: así el campo de batalla dura más. */
const SOIL_BLAST = 0.6;

export interface BlastResult { cells: number; gold: number; fort: [number, number] }
/** Trozo de estructura que se desprende: rectángulo de materiales con huecos (0). */
export interface Piece { x: number; y: number; w: number; h: number; cells: Uint8Array; n: number }

/** Mapa destructible píxel a píxel. */
export class Terrain {
  readonly w: number;
  readonly h: number;
  readonly ground: number;
  readonly mat: Uint8Array;
  readonly hp: Uint8Array;
  readonly bg: Uint8Array;
  /** Plano original de las fortalezas, usado por el kit de reparación. */
  blue: Uint8Array;
  readonly rw: number; readonly rh: number;
  readonly renderDirty: Uint8Array;
  /** Fila más alta modificada en cada columna desde la última vez que se pintó. Solo la usa el cliente. */
  readonly colTop: Int16Array;
  private readonly aw: number; private readonly ah: number;
  private active: Uint8Array; private nextActive: Uint8Array;
  private readonly bw: number; private readonly bh: number;
  private readonly bCount: Uint8Array; private readonly bCost: Uint8Array; private readonly bDirty: Uint8Array; private readonly bNat: Uint8Array; private readonly bLad: Uint8Array;
  /** Contacto de cada bloque con el de arriba y el de la izquierda, recalculado solo al cambiar. */
  private readonly bUp: Uint8Array; private readonly bLeft: Uint8Array;
  private readonly dist: Int16Array;
  private readonly bgDist: Uint8Array; private readonly bg32: Uint32Array;
  /** Resistencia al peso de cada bloque, y cola reutilizable para recorrerlos. */
  private readonly bCap: Float32Array; private readonly queue: Int32Array; private readonly mark: Uint8Array;
  /** Bloques modificados desde el último cálculo (los que tienen bDirty). */
  private readonly dirty: Int32Array; private dirtyN = 0;
  /** Árbol de apoyos: de qué bloque cuelga cada uno, en orden de visita, y peso que soporta. */
  private readonly parent: Int32Array; private readonly order: Int32Array; private readonly load: Float32Array;
  /** Bloque de fortaleza más forzado en el último cálculo (1 = al límite). */
  stress = 0;
  private crushed = 0;
  private seen = 0;
  private readonly buckets: number[][] = Array.from({ length: BUDGET + 1 }, () => []);
  supportDirty = true;
  /** Ha cambiado algo de la obra en superficie: hay que revisar las paredes de fondo. */
  private facade = true;
  /** Versión que cambia con cada modificación (para el minimapa). */
  rev = 0;

  constructor(w: number, h: number, ground: number) {
    this.w = w; this.h = h; this.ground = ground;
    const n = w * h;
    this.mat = new Uint8Array(n); this.hp = new Uint8Array(n); this.bg = new Uint8Array(n); this.blue = new Uint8Array(n);
    this.bg32 = new Uint32Array(this.bg.buffer);
    this.rw = Math.ceil(w / RCHUNK); this.rh = Math.ceil(h / RCHUNK);
    this.renderDirty = new Uint8Array(this.rw * this.rh).fill(1);
    this.aw = Math.ceil(w / ACH); this.ah = Math.ceil(h / ACH);
    this.active = new Uint8Array(this.aw * this.ah); this.nextActive = new Uint8Array(this.aw * this.ah);
    this.bw = Math.ceil(w / BLOCK); this.bh = Math.ceil(h / BLOCK);
    const b = this.bw * this.bh;
    this.bCount = new Uint8Array(b); this.bCost = new Uint8Array(b); this.bDirty = new Uint8Array(b).fill(1);
    this.dirty = Int32Array.from({ length: b }, (_, i) => i); this.dirtyN = b;
    this.bNat = new Uint8Array(b); this.bLad = new Uint8Array(b); this.bUp = new Uint8Array(b); this.bLeft = new Uint8Array(b);
    this.dist = new Int16Array(b); this.bgDist = new Uint8Array(b);
    this.bCap = new Float32Array(b); this.queue = new Int32Array(b); this.mark = new Uint8Array(b); this.colTop = new Int16Array(w);
    this.parent = new Int32Array(b); this.order = new Int32Array(b); this.load = new Float32Array(b);
  }

  get(x: number, y: number): number {
    x = Math.floor(x); y = Math.floor(y);
    if (x < 0 || x >= this.w || y >= this.h) return M.BEDROCK;
    if (y < 0) return M.AIR;
    return this.mat[y * this.w + x]!;
  }
  /** Sólido para proyectiles y cuerpos (las puertas y plataformas también frenan). */
  solid(x: number, y: number): boolean { return SOLID[this.get(x, y)] === 1; }
  /** Sólido para un jugador: atraviesa plataformas y las puertas de su equipo. */
  solidUnit(x: number, y: number, team: number): boolean {
    const m = this.get(x, y);
    if (m === M.AIR || m === M.COLUMN || m === M.PLATFORM || m === M.LADDER) return false;
    return m !== (team === 0 ? M.DOOR0 : M.DOOR1);
  }
  /** Proyectiles aliados cruzan las puertas y plataformas propias. */
  solidShot(x: number, y: number, team: number): boolean {
    const m = this.get(x, y);
    return SOLID[m] === 1 && m !== M.PLATFORM && m !== (team === 0 ? M.DOOR0 : M.DOOR1);
  }

  private touch(x: number, y: number): void {
    const { w, h } = this;
    this.rev++;
    if (y < this.colTop[x]!) this.colTop[x] = y;
    // El borde iluminado depende de los vecinos: marcar también los trozos contiguos.
    const c0 = Math.max(0, x - 2) >> 6, c1 = Math.min(w - 1, x + 3) >> 6;
    const r0 = Math.max(0, y - 2) >> 6, r1 = Math.min(h - 1, y + 6) >> 6; // las sombras bajan unos píxeles
    this.renderDirty[r0 * this.rw + c0] = 1; this.renderDirty[r1 * this.rw + c1] = 1;
    this.renderDirty[r0 * this.rw + c1] = 1; this.renderDirty[r1 * this.rw + c0] = 1;
    const a0 = Math.max(0, x - 1) >> 5, a1 = Math.min(w - 1, x + 1) >> 5;
    const b0 = Math.max(0, y - 1) >> 5, b1 = Math.min(h - 1, y + 1) >> 5;
    this.nextActive[b0 * this.aw + a0] = 1; this.nextActive[b0 * this.aw + a1] = 1;
    this.nextActive[b1 * this.aw + a0] = 1; this.nextActive[b1 * this.aw + a1] = 1;
  }

  set(x: number, y: number, m: number): void {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = y * this.w + x, old = this.mat[i]!;
    this.mat[i] = m; this.hp[i] = HP[m]!;
    this.touch(x, y);
    if (!LOOSE[old] || !LOOSE[m]) {
      this.stale((y >> 2) * this.bw + (x >> 2));
      this.supportDirty = true;
      if (y < this.ground && LOADCAP[old]) this.facade = true;
    }
  }

  private stale(b: number): void { if (!this.bDirty[b]) { this.bDirty[b] = 1; this.dirty[this.dirtyN++] = b; } }

  /** Daña un píxel; devuelve el material destruido o 0. */
  hit(x: number, y: number, dmg: number): number {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return 0;
    const i = y * this.w + x, m = this.mat[i]!;
    if (m === M.AIR || m === M.BEDROCK || dmg <= 0) return 0;
    const left = this.hp[i]! - dmg;
    if (left > 0) {
      this.hp[i] = left;
      this.renderDirty[(y >> 6) * this.rw + (x >> 6)] = 1;
      return 0;
    }
    this.set(x, y, M.AIR);
    return m;
  }

  /** Daño circular. falloff=0 aplica el mismo daño en todo el disco; `spare` protege la estructura de ese equipo, pero no sus escombros. */
  blast(cx: number, cy: number, r: number, power: number, falloff = 1, fire = false, spare = -1): BlastResult {
    const out: BlastResult = { cells: 0, gold: 0, fort: [0, 0] };
    const x0 = Math.max(0, Math.floor(cx - r)), x1 = Math.min(this.w - 1, Math.ceil(cx + r));
    const y0 = Math.max(0, Math.floor(cy - r)), y1 = Math.min(this.h - 1, Math.ceil(cy + r));
    const r2 = r * r;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const dx = x + 0.5 - cx, dy = y + 0.5 - cy, d = (dx * dx + dy * dy) / r2;
      if (d > 1) continue;
      const i = y * this.w + x;
      if (falloff && d < 0.6 && this.bg[i]! > BG.EARTH) { this.bg[i] = y < this.ground ? BG.NONE : BG.EARTH; this.touch(x, y); }
      const m = this.mat[i]!;
      if (m === M.AIR || (FORT[m] && spare === (x < this.w / 2 ? 0 : 1) && this.blue[i] === m) || (falloff && d > SOIL_BLAST && !FORT[m] && !LOOSE[m])) continue;
      let p = power * (1 - falloff * d) * (0.85 + 0.3 * hash2(x, y, 7));
      if (fire) p = BURN[m] ? p : 0;
      const k = this.hit(x, y, p);
      if (!k) continue;
      out.cells++;
      if (k === M.GOLD) out.gold++;
      if (FORT[k] && this.blue[i] === k) out.fort[x < this.w / 2 ? 0 : 1]++;
    }
    return out;
  }

  /** Devuelve al plano original las celdas vacías cercanas. */
  repair(cx: number, cy: number, r: number, blocked: (x: number, y: number) => boolean): number {
    let n = 0;
    for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) {
      if (x < 0 || y < 0 || x >= this.w || y >= this.h) continue;
      const dx = x - cx, dy = y - cy;
      if (dx * dx + dy * dy > r * r) continue;
      const i = y * this.w + x, b = this.blue[i]!;
      if (!b) continue;
      const m = this.mat[i]!;
      if (m === b) { if (this.hp[i]! < HP[b]!) { this.hp[i] = HP[b]!; this.touch(x, y); n++; } continue; }
      if (blocked(x, y)) continue; // también sustituye los escombros que ocupan el sitio
      this.set(x, y, b); n++;
    }
    return n;
  }

  /** Autómata de escombros: caen y forman montones. */
  stepLoose(tick: number): void {
    const t = this.active; this.active = this.nextActive; this.nextActive = t; t.fill(0);
    const { w, h, mat, hp, aw, ah } = this;
    const ltr = (tick & 1) === 0;
    for (let ay = ah - 1; ay >= 0; ay--) {
      let any = false;
      for (let ax = 0; ax < aw; ax++) if (this.active[ay * aw + ax]) { any = true; break; }
      if (!any) continue;
      const yTop = ay * ACH, yBot = Math.min(h - 2, yTop + ACH - 1);
      for (let y = yBot; y >= yTop; y--) for (let k = 0; k < aw; k++) {
        const ax = ltr ? k : aw - 1 - k;
        if (!this.active[ay * aw + ax]) continue;
        const xa = ax * ACH, xb = Math.min(w, xa + ACH);
        for (let q = xa; q < xb; q++) {
          const x = ltr ? q : xa + xb - 1 - q, i = y * w + x, m = mat[i]!;
          if (!LOOSE[m]) continue;
          let j = i;
          for (let s = 0; s < 3 && j + w < mat.length && mat[j + w] === M.AIR; s++) j += w;
          if (j === i) {
            const d = hash2(x, y, tick) < 0.5 ? -1 : 1;
            for (const s of [d, -d]) {
              const nx = x + s;
              if (nx >= 0 && nx < w && mat[i + s] === M.AIR && mat[i + s + w] === M.AIR) { j = i + s + w; break; }
            }
            if (j === i) continue;
          }
          mat[j] = m; hp[j] = hp[i]!; mat[i] = M.AIR; hp[i] = 0;
          this.touch(x, y); this.touch(j % w, (j / w) | 0);
        }
      }
    }
  }

  private refreshBlocks(): void {
    const { bw, bh, w, h, mat } = this;
    for (let k = 0; k < this.dirtyN; k++) {
      const b = this.dirty[k]!, bx = b % bw, by = (b / bw) | 0;
      this.bDirty[b] = 0;
      let n = 0, c = 0, nat = 0, lad = 0, cap = 0;
      for (let y = by * BLOCK; y < Math.min(h, by * BLOCK + BLOCK); y++) for (let x = bx * BLOCK; x < Math.min(w, bx * BLOCK + BLOCK); x++) {
        const m = mat[y * w + x]!;
        if (m !== M.AIR && !LOOSE[m]) { n++; cap += LOADCAP[m]!; c += COST[m]!; nat += SOIL[m]!; if (m === M.LADDER) lad++; }
      }
      this.bCap[b] = cap; this.bCount[b] = n; this.bNat[b] = nat * 2 > n ? 1 : 0; this.bLad[b] = lad * 2 > n ? 1 : 0; this.bCost[b] = n ? Math.max(1, Math.round(c / n)) : 0;
      this.touchUp(bx, by); this.touchLeft(bx, by);
      if (by + 1 < bh) this.touchUp(bx, by + 1);
      if (bx + 1 < bw) this.touchLeft(bx + 1, by);
    }
    this.dirtyN = 0;
  }
  private struct(x: number, y: number): boolean {
    const m = this.mat[y * this.w + x]!;
    return m !== M.AIR && !LOOSE[m];
  }
  /** ¿Se tocan dos bloques contiguos? dir: 0 arriba, 1 abajo, 2 izquierda, 3 derecha. */
  private contact(b: number, dir: number): boolean {
    return (dir === 0 ? this.bUp[b] : dir === 1 ? this.bUp[b + this.bw] : dir === 2 ? this.bLeft[b] : this.bLeft[b + 1]) === 1;
  }
  private touchUp(bx: number, by: number): void {
    const x = bx * BLOCK, y = by * BLOCK;
    let hit = 0;
    if (by > 0) for (let k = 0; k < BLOCK && !hit; k++) if (this.struct(x + k, y) && this.struct(x + k, y - 1)) hit = 1;
    this.bUp[by * this.bw + bx] = hit;
  }
  private touchLeft(bx: number, by: number): void {
    const x = bx * BLOCK, y = by * BLOCK;
    let hit = 0;
    if (bx > 0) for (let k = 0; k < BLOCK && !hit; k++) if (this.struct(x, y + k) && this.struct(x - 1, y + k)) hit = 1;
    this.bLeft[by * this.bw + bx] = hit;
  }

  /**
   * Integridad estructural. Desde la roca madre se propaga el apoyo: subir es gratis,
   * avanzar en horizontal o colgar consume presupuesto según el material. Lo que no
   * llega a recibir apoyo se desprende y se devuelve partido en trozos.
   */
  updateSupport(): Piece[] {
    this.supportDirty = false;
    this.refreshBlocks();
    const { bw, bh, bCount, dist, buckets } = this;
    this.seen = 0; dist.fill(INF); this.parent.fill(-1);
    // Lo que sube en vertical desde la roca madre no gasta nada: se resuelve por columnas, que es casi todo el mapa.
    const { bLad, bUp, bLeft, bCost, parent, order } = this;
    let n = 0;
    for (let b = (bh - 1) * bw; b < bh * bw; b++) if (bCount[b]) { dist[b] = 0; order[n++] = b; }
    for (let b = (bh - 1) * bw - 1; b >= 0; b--) {
      const q = b + bw;
      if (dist[q] === 0 && bCount[b] && bUp[q] && bCount[q]! >= 3 && (!bLad[q] || bLad[b])) { dist[b] = 0; parent[b] = q; order[n++] = b; }
    }
    this.seen = n;
    for (let k = 0; k < n; k++) {
      const b = order[k]!;
      if (bCount[b]! < 3) continue;
      if (dist[b - 1] && b % bw && bLeft[b] && bCost[b - 1]! < dist[b - 1]! && bCount[b - 1] && (!bLad[b] || bLad[b - 1])) { const c = dist[b - 1] = bCost[b - 1]!; parent[b - 1] = b; buckets[c]!.push(b - 1); }
      if (dist[b + 1] && (b + 1) % bw && bLeft[b + 1] && bCost[b + 1]! < dist[b + 1]! && bCount[b + 1] && (!bLad[b] || bLad[b + 1])) { const c = dist[b + 1] = bCost[b + 1]!; parent[b + 1] = b; buckets[c]!.push(b + 1); }
    }
    this.propagate();
    for (let k = 0; k < 4 && this.arch(); k++) this.propagate();
    this.crush(this.seen);
    return this.detach();
  }

  private propagate(): void {
    const { bw, bh, bCount, bCost, bLad, dist, buckets } = this;
    for (let d = 0; d <= BUDGET; d++) {
      const q = buckets[d]!;
      while (q.length) {
        const b = q.pop()!;
        if (dist[b] !== d) continue;
        const bx = b % bw, by = (b / bw) | 0;
        this.order[this.seen++] = b;
        if (bCount[b]! < 3) continue; // demasiado fino para sostener nada
        for (let dir = 0; dir < 4; dir++) {
          if ((dir === 0 && by === 0) || (dir === 1 && by === bh - 1) || (dir === 2 && bx === 0) || (dir === 3 && bx === bw - 1)) continue;
          const n = dir === 0 ? b - bw : dir === 1 ? b + bw : dir === 2 ? b - 1 : b + 1;
          if (!bCount[n] || (bLad[b] && !bLad[n])) continue;
          const nd = dir === 0 ? d : d + bCost[n]!;
          if (nd > BUDGET || nd >= dist[n]! || !this.contact(b, dir)) continue;
          dist[n] = nd; this.parent[n] = b; buckets[nd]!.push(n);
        }
      }
    }
  }

  /**
   * Efecto arco: una masa grande de tierra aguanta sobre un túnel (hueco de hasta 40 px) aunque
   * este la separe por completo del suelo. Sobre cavidades mayores sí se hunde.
   */
  private arch(): boolean {
    const { bw, bh, bCount, bNat, dist, buckets } = this;
    const mark = this.mark; mark.fill(0);
    let any = false;
    for (let s = dist.length - 1; s >= 0; s--) {
      if (dist[s] !== INF || !bNat[s] || !bCount[s] || mark[s]) continue;
      const comp = [s]; mark[s] = 1;
      let bottoms = 0, held = 0;
      for (let k = 0; k < comp.length; k++) {
        const b = comp[k]!, bx = b % bw, by = (b / bw) | 0;
        for (let dir = 0; dir < 4; dir++) {
          if ((dir === 0 && by === 0) || (dir === 1 && by === bh - 1) || (dir === 2 && bx === 0) || (dir === 3 && bx === bw - 1)) continue;
          const n = dir === 0 ? b - bw : dir === 1 ? b + bw : dir === 2 ? b - 1 : b + 1;
          if (!mark[n] && bCount[n] && bNat[n] && dist[n] === INF && this.contact(b, dir)) { mark[n] = 1; comp.push(n); }
        }
      }
      if (comp.length < 150) continue;
      for (const b of comp) {
        if (b + bw < dist.length && mark[b + bw] && bCount[b + bw]) continue;
        bottoms++;
        for (let k = 1; k <= 10 && b + bw * k < dist.length; k++) if (bCount[b + bw * k]) { if (dist[b + bw * k] !== INF) held++; break; }
      }
      if (held < bottoms * 0.55) continue;
      any = true;
      for (const b of comp) { dist[b] = 30; buckets[30]!.push(b); }
    }
    return any;
  }

  /** Reparte el peso por el árbol de apoyos y revienta los bloques de fortaleza que no lo aguantan. */
  private crush(seen: number): void {
    const { load, order, parent, bCount, bw, w, mat } = this;
    load.fill(0); this.stress = 0;
    const broken: number[] = [];
    for (let k = seen - 1; k >= 0; k--) {
      const b = order[k]!, y = ((b / bw) | 0) * BLOCK;
      // Lo enterrado ya está contenido por la tierra: solo cuenta la obra en superficie.
      if (y >= this.ground) continue;
      load[b]! += bCount[b]! / 16;
      const cap = this.bCap[b]!;
      if (cap > 0) {
        const s = load[b]! / cap;
        if (s > this.stress) this.stress = s;
        if (s > 1) broken.push(b);
      }
      const p = parent[b]!;
      if (p >= 0) load[p]! += load[b]!;
    }
    for (const b of broken) {
      const x = (b % bw) * BLOCK, y = ((b / bw) | 0) * BLOCK;
      for (let j = y; j < y + BLOCK; j++) for (let i = x; i < x + BLOCK; i++) if (LOADCAP[mat[j * w + i]!]) this.set(i, j, hash2(i, j, 5) < 0.5 ? M.RUBBLE : M.AIR);
    }
    this.crushed = broken.length;
  }

  private detach(): Piece[] {
    const { bw, bCount, dist, w, mat } = this;
    const groups = new Map<number, number[]>();
    const G = 9; // tamaño medio de trozo, en bloques: grande, para que se reconozca lo que cae
    for (let b = 0; b < dist.length; b++) {
      if (!bCount[b] || dist[b] !== INF) continue;
      const bx = b % bw, by = (b / bw) | 0;
      const gx = Math.floor(bx / G), gy = Math.floor(by / G);
      let best = 1e9, key = 0; // Voronoi irregular
      for (let j = gy - 1; j <= gy + 1; j++) for (let i = gx - 1; i <= gx + 1; i++) {
        const dx = (i + hash2(i, j, 1)) * G - bx, dy = (j + hash2(i, j, 2)) * G - by, e = dx * dx + dy * dy;
        if (e < best) { best = e; key = (j + 1) * 4096 + i + 1; }
      }
      const g = groups.get(key);
      if (g) g.push(b); else groups.set(key, [b]);
    }
    const out: Piece[] = [];
    for (const list of groups.values()) {
      let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
      for (const b of list) {
        const bx = b % bw, by = (b / bw) | 0;
        x0 = Math.min(x0, bx); x1 = Math.max(x1, bx); y0 = Math.min(y0, by); y1 = Math.max(y1, by);
      }
      const p: Piece = { x: x0 * BLOCK, y: y0 * BLOCK, w: (x1 - x0 + 1) * BLOCK, h: (y1 - y0 + 1) * BLOCK, cells: new Uint8Array(0), n: 0 };
      p.cells = new Uint8Array(p.w * p.h);
      for (const b of list) {
        const ox = (b % bw) * BLOCK, oy = ((b / bw) | 0) * BLOCK;
        for (let y = oy; y < oy + BLOCK; y++) for (let x = ox; x < ox + BLOCK; x++) {
          const m = mat[y * w + x]!;
          if (m === M.AIR || LOOSE[m]) continue;
          if (y < this.ground && LOADCAP[m]) this.facade = true; // sus paredes de fondo también se quedan sin apoyo
          p.cells[(y - p.y) * p.w + x - p.x] = m; p.n++;
          mat[y * w + x] = M.AIR; this.hp[y * w + x] = 0;
        }
        // Se vacía el bloque entero: basta con avisar en sus esquinas y en la fila de arriba.
        for (let x = ox; x < ox + BLOCK; x++) this.touch(x, oy);
        this.touch(ox, oy + BLOCK - 1); this.touch(ox + BLOCK - 1, oy + BLOCK - 1);
        this.stale(b);
      }
      if (p.n) out.push(p);
    }
    if (this.facade) { this.facade = false; this.collapseBackground(); }
    this.supportDirty = this.crushed > 0; // si algo reventó, el derrumbe sigue en la próxima pasada
    return out;
  }

  /** Las paredes de fondo sin estructura cercana también desaparecen. */
  private collapseBackground(): void {
    const { bw, w, bg, bgDist, dist } = this;
    const gy = Math.floor(this.ground / BLOCK);
    const has = (b: number): boolean => bg[((b / bw) | 0) * BLOCK * w + (b % bw) * BLOCK + w + 1]! > BG.EARTH;
    bgDist.fill(255);
    // Solo interesan las paredes que ya no tienen obra encima: se mide a cuántos pasos queda la más cercana.
    const list = this.order, q = this.queue, lim = bw * gy;
    let k = 0, n = 0;
    for (let b = 0; b < lim; b++) {
      if (dist[b] !== INF) continue;
      const o = (((b / bw) | 0) * BLOCK * w + (b % bw) * BLOCK) >> 2, row = w >> 2;
      if (this.bg32[o]! | this.bg32[o + row]! | this.bg32[o + row * 2]! | this.bg32[o + row * 3]!) list[k++] = b; // queda algo de pared en el bloque
    }
    const next = (b: number, dir: number): number => (dir === 0 ? (b % bw ? b - 1 : -1) : dir === 1 ? (b % bw < bw - 1 ? b + 1 : -1) : dir === 2 ? b - bw : b + bw);
    for (let i = 0; i < k; i++) if (has(list[i]!)) for (let dir = 0; dir < 4; dir++) { const m = next(list[i]!, dir); if (m >= 0 && dist[m] !== INF) { bgDist[list[i]!] = 1; q[n++] = list[i]!; break; } }
    for (let i = 0; i < n; i++) {
      const b = q[i]!, d = bgDist[b]! + 1;
      if (d > 18) break; // la cola sale ordenada por distancia
      for (let dir = 0; dir < 4; dir++) { const m = next(b, dir); if (m >= 0 && m < lim && bgDist[m] === 255 && dist[m] === INF && has(m)) { bgDist[m] = d; q[n++] = m; } }
    }
    for (let i = 0; i < k; i++) {
      const b = list[i]!;
      if (bgDist[b] !== 255) continue;
      const ox = (b % bw) * BLOCK, oy = ((b / bw) | 0) * BLOCK;
      for (let y = oy; y < oy + BLOCK; y++) for (let x = ox; x < ox + BLOCK; x++) {
        const i = y * w + x;
        if (bg[i]! > BG.EARTH) { bg[i] = BG.NONE; this.touch(x, y); }
      }
    }
  }
}
