import { ALL_LIMBS, LIMB, STICKS, type Body } from '../sim/body.ts';
import { B, BUILD_RANGE, BUILDS, muzzle, nearSeat, spot } from '../sim/build.ts';
import type { Chunk, Projectile } from '../sim/combat.ts';
import type { Decor } from '../sim/fortress.ts';
import { BG, FORT, M } from '../sim/materials.ts';
import { hash2 } from '../sim/math.ts';
import type { GameEvent, Module, Sim } from '../sim/sim.ts';
import { MAX_HP, MID, PACK_HP, pose, type Unit } from '../sim/unit.ts';
import { P, W, WEAPONS } from '../sim/weapons.ts';
import { landed, riding, VEHICLE } from '../sim/vehicles.ts';
import { Backdrop } from './backdrop.ts';
import { LightMap } from './light.ts';
import { BIOME, css, TerrainPainter } from './paint.ts';
import { BOLT, DUST, FIRE, GORE, K, Particles, SMOKE, VOID } from './particles.ts';
import { drawVehicle, hull } from './vehicles.ts';
import { canvas, drawRot, sprite, TEAM, text } from './sprites.ts';

interface Label { x: number; y: number; t: string; c: string; life: number }
interface Bolt { x: number; y: number; x2: number; y2: number; life: number; max: number; kind: 'riel' | 'arco' | 'haz' | 'orbital' }
/** Pieza que el jugador está a punto de colocar. */
export interface Ghost { id: number; flip: boolean; x: number; y: number }
const OUT = '#17131f';
const BIG = 1.15; // los sprites del cuerpo crecen lo mismo que el esqueleto
const px = new Float64Array(11), py = new Float64Array(11);
const R = Math.random;
const GORE_MIST = GORE.slice(1), WAVE = ['#e8fbff', '#bff2ff', '#7fc4d8'] as const, GILT = ['#ffffff', '#ffe48a', '#f2b632'] as const, STEAM = ['#ffffff', '#dfe6ee', '#a9b4c2'] as const, STEEL = ['#ffffff', '#cfd6e4'] as const, HAZE = ['#ffffff', '#a9b4c2'] as const;

/** Dibuja la partida. Lee la simulación, pero nunca la modifica. */
export class Renderer {
  readonly canvas: HTMLCanvasElement; private g: CanvasRenderingContext2D;
  scale = 3; vw = 480; vh = 270; zoom = 0;
  camX = 0; camY = 0; shake = 0; gore = true; shakeOn = true; ghost: Ghost | null = null;
  /** Nivel de efectos: 2 todo, 1 menos partículas, 0 lo mínimo. */ level = 2; /** Muestra dónde está destinado cada bot aliado. */ orders = false;
  private sim: Sim | null = null; private paint: TerrainPainter | null = null; private back: Backdrop | null = null;
  private readonly fx = new Particles(); private readonly light = new LightMap(); private labels: Label[] = []; private bolts: Bolt[] = [];
  private rings: { x: number; y: number; r: number; life: number; max: number; c: string }[] = [];
  private readonly chunkImg = new WeakMap<Chunk, HTMLCanvasElement>(); private readonly still = new WeakMap<Body, { key: number; cv: HTMLCanvasElement | null; x: number; y: number }>();
  private frame = 0; private flash = 0; private vignette: HTMLCanvasElement | null = null;

  constructor(c: HTMLCanvasElement) { this.canvas = c; this.g = c.getContext('2d', { alpha: false })!; this.resize(); }
  resize(): void {
    const w = Math.max(320, innerWidth), h = Math.max(200, innerHeight), base = Math.max(1, Math.floor(Math.min(w / 400, h / 240)));
    this.scale = Math.max(1, base - this.zoom);
    this.vw = Math.ceil(w / this.scale); this.vh = Math.ceil(h / this.scale);
    this.canvas.width = this.vw; this.canvas.height = this.vh;
    this.canvas.style.width = `${this.vw * this.scale}px`; this.canvas.style.height = `${this.vh * this.scale}px`;
    this.g.imageSmoothingEnabled = false; this.vignette = null;
  }
  attach(s: Sim): void {
    this.sim = s; this.paint = new TerrainPainter(s.terrain, s.cfg.biome); this.back = new Backdrop(s.cfg.biome, s.cfg.seed);
    this.fx.clear(); this.labels = []; this.bolts = []; this.rings = []; this.shake = 0; this.flash = 0; this.ghost = null; this.live = [];
    // Las lámparas se cuelgan justo del techo que tengan encima.
    this.ornaments = s.decor.map((d) => { let y = d.y; if (d.type === 'lampara') for (let k = 0; k < 12 && !s.terrain.solid(d.x, y - 1); k++) y--; return { ...d, y }; });
  }
  toWorld(mx: number, my: number): [number, number] { return [this.camX + mx / this.scale, this.camY + my / this.scale]; }
  look(x: number, y: number, k = 0.14): void {
    const s = this.sim!;
    const tx = x - this.vw / 2, ty = y - this.vh / 2;
    this.camX += (tx - this.camX) * k; this.camY += (ty - this.camY) * k;
    this.camX = Math.max(0, Math.min(s.terrain.w - this.vw, this.camX)); if (this.vw > s.terrain.w) this.camX = (s.terrain.w - this.vw) / 2;
    this.camY = Math.max(-140, Math.min(s.terrain.h - this.vh, this.camY));
  }

  private blood(x: number, y: number, n: number, dx = 0, dy = 0): void {
    if (!this.gore) { for (let i = 0; i < Math.min(n, 24); i++) this.fx.add(K.SPARK, x, y, (R() - 0.5) * 2, (R() - 0.7) * 2, 14, 1, 0.1, '#ffffff'); return; }
    for (let i = 0; i < n; i++) { const z = R(); this.fx.add(K.BLOOD, x, y, dx + (R() - 0.5) * 3, dy + (R() - 0.8) * 2.6, 60 + R() * 60, z < 0.1 ? 3 : z < 0.4 ? 2 : 1, 0.16, GORE[(R() * GORE.length) | 0]!); }
    if (n > 10) this.fx.smoke(x, y, Math.min(9, n >> 3) + 2, 3.5, 9, GORE_MIST, 0.1);
  }
  private tint(m: number, x: number, y: number): number { return (this.paint!.color(m, (x + R() * 40) | 0, (y + R() * 40) | 0, x < this.sim!.terrain.w / 2 ? 0 : 1)); }
  private debris(x: number, y: number, m: number, n: number, v = 1.6, big = 0.3): void {
    if (!m || !this.paint) return;
    for (let i = 0; i < n; i++) {
      const b = R() < big;
      this.fx.add(b ? K.CHUNK : K.BIT, x + (R() - 0.5) * 4, y + (R() - 0.5) * 4, (R() - 0.5) * v * 2, (R() - 0.75) * v * 1.6, 34 + R() * 50, b ? 2 + ((R() * v * 0.6) | 0) : 1, 0.16, this.tint(m, x, y));
    }
  }
  /** Explosión por capas: destello, bola de fuego, chispas, brasas, escombros y humo que se queda. */
  private boom(x: number, y: number, r: number, kind: number, mat: number): void {
    const { fx } = this, big = r / 28, dark = kind === 2, ramp = dark ? VOID : FIRE, n = Math.min(4, big);
    fx.glow(x, y, r * 3.2, 10 + big * 5, dark ? '#a060ff' : '#ffb04a'); fx.glow(x, y, r * 1.5, 6, '#ffffff');
    this.rings.push({ x, y, r: r * 1.6, life: 13, max: 13, c: dark ? '#d8b2ff' : '#ffc53d' }, { x, y, r: r * 1.05, life: 9, max: 9, c: '#ffffff' });
    for (let i = 0; i < 20 * n + 6; i++) { const a = R() * 6.283, v = R() * 1.7 * Math.sqrt(big), d = R() * r * 0.45; fx.add(K.DISC, x + Math.cos(a) * d, y + Math.sin(a) * d, Math.cos(a) * v, Math.sin(a) * v - 0.3, 14 + R() * 20 * Math.min(2, big), 2.5 + R() * 4.5 * Math.min(2.2, Math.sqrt(big)), -0.012, ramp); }
    fx.sparks(x, y, 16 * n + 5, 3.2 * Math.sqrt(big) + 0.8, dark ? VOID : FIRE); fx.embers(x, y, 12 * n, r * 0.9, dark ? VOID : FIRE);
    fx.smoke(x, y - r * 0.2, 9 * n + 2, 4 + 2.4 * Math.sqrt(big), r * 1.1, dark ? VOID : SMOKE, 0.45);
    // Polvo que corre a ras de suelo.
    for (const s of [-1, 1]) for (let i = 0; i < 5 * n; i++) fx.add(K.PUFF, x + s * R() * 6, y + r * 0.5, s * (1 + R() * 2.4) * Math.sqrt(big), -R() * 0.35, 26 + R() * 30, 2 + R() * 3, -0.002, DUST);
    this.debris(x, y, mat, 14 * n, 3.6 * Math.sqrt(big), 0.45);
  }

  /** Convierte los sucesos de un tick en efectos. */
  consume(events: readonly GameEvent[], me: Unit | null): void {
    const s = this.sim!, { fx } = this;
    for (const e of events) {
      const near = Math.hypot(e.x - (this.camX + this.vw / 2), e.y - (this.camY + this.vh / 2)), on = near < this.vw * 0.9;
      const quake = (v: number): void => { this.shake = Math.max(this.shake, v * Math.max(0, 1 - near / 620)); };
      switch (e.t) {
        case 'boom': {
          const big = e.a / 28;
          quake(Math.min(14, 9 * big));
          if (e.b === 3) { // hongo nuclear
            this.flash = 18; const { x, y } = e;
            fx.emit(110, (t) => {
              const top = y - 30 - t * 1.5, w = 14 + t * 0.55;
              for (let i = 0; i < 4; i++) { const a = R() * 6.283; fx.add(K.DISC, x + Math.cos(a) * w, top + Math.sin(a) * w * 0.45, Math.cos(a) * 0.9, -0.5, 26 + R() * 26, 6 + R() * 7, -0.006, FIRE); }
              fx.add(K.DISC, x + (R() - 0.5) * 16, y - R() * t * 1.4, 0, -1.2, 24, 5 + R() * 5, 0, FIRE); fx.smoke(x, top, 2, 11, w * 2.2); if (t % 12 === 0) fx.glow(x, top, 150, 14, '#ff9a3a');
            });
          }
          if (on || big > 2) this.boom(e.x, e.y, e.a, e.b, s.terrain.get(e.x, e.y + e.a) || M.DIRT);
          break;
        }
        case 'shot': {
          const w = WEAPONS[e.a]!, c = Math.cos(e.c), n = Math.sin(e.c);
          if (!on || !['bullet', 'proj', 'rail', 'machine'].includes(w.kind)) break;
          const heavy = w.cat === 'explosivo' || w.id === W.MORTERO_FIJO, blast = heavy || w.dmg * w.pellets > 60;
          fx.glow(e.x + c * 3, e.y + n * 3, blast ? 34 : 20, 4, '#ffcf6a'); fx.sparks(e.x, e.y, blast ? 8 : 3, blast ? 3.4 : 2.6, FIRE, e.c, 0.7, 0.02);
          for (let i = 0; i < (blast ? 5 : 2); i++) fx.add(K.DISC, e.x + c * i * 2, e.y + n * i * 2, c * (0.6 + R()), n * (0.6 + R()), 4 + R() * 4, blast ? 3 : 1.6, 0, FIRE);
          if (blast) fx.smoke(e.x + c * 5, e.y + n * 5, heavy ? 5 : 3, 2.5, 5, SMOKE, 0.15);
          if (heavy) for (let i = 0; i < 4; i++) fx.add(K.PUFF, e.x - c * 14, e.y - n * 14, -c * (1 + R() * 1.6), -n * (1 + R()) - 0.1, 20 + R() * 14, 2 + R() * 2, 0, SMOKE);
          if (w.kind === 'bullet' || w.id === W.NIDO) fx.add(K.SHELL, e.x - c * 6, e.y, -c * 0.8 + (R() - 0.5), -1.5 - R(), 60, 1, 0.16, w.pellets > 1 ? '#c23a2e' : '#f2b632');
          break;
        }
        case 'launch': fx.glow(e.x, e.y, 80, 9, '#ffb04a'); fx.sparks(e.x, e.y, 26, 5, FIRE, e.c, 0.8); fx.smoke(e.x, e.y, 16, 6, 16, SMOKE, 0.2); quake(6); this.rings.push({ x: e.x, y: e.y, r: 30, life: 10, max: 10, c: '#ffffff' }); break;
        case 'spark': if (on) { this.debris(e.x, e.y, e.a, 3, 1.6, 0.1); fx.sparks(e.x, e.y, e.a === M.METAL || e.a === M.STONE || e.a === M.CONCRETE ? 5 : 2, 2.2); if (R() < 0.4) fx.smoke(e.x, e.y, 1, 2, 2, DUST, 0.1); } break;
        case 'dig': if (on) {
          const m = e.b > 0 ? M.GOLD : s.terrain.get(e.x, e.y) || M.DIRT, hard = m === M.STONE || m === M.METAL || m === M.CONCRETE || m === M.BRICK;
          this.debris(e.x, e.y, m, Math.min(10, 2 + e.a / 12), 1.5, 0.25);
          if (hard && s.terrain.solid(e.x, e.y)) { fx.sparks(e.x, e.y, 4, 2.4); fx.glow(e.x, e.y, 14, 4, '#ffcf6a'); }
          if (e.a > 30) fx.smoke(e.x, e.y, 2, 3, 8, DUST, 0.08);
          for (let i = 0; i < Math.min(6, e.b); i++) fx.add(K.COIN, e.x, e.y, (R() - 0.5) * 2, -1.4 - R(), 44, 1, 0.12, '#f2b632');
        } break;
        case 'slam': if (on) { this.debris(e.x, e.y, s.terrain.get(e.x, e.y) || M.STONE, Math.min(16, 3 + e.a / 14), 3, 0.5); fx.smoke(e.x, e.y, 4, 4, 14, DUST, 0.15); if (e.a) { quake(3.5); fx.sparks(e.x, e.y, 6, 3, FIRE, e.c, 2); } this.rings.push({ x: e.x, y: e.y, r: 18, life: 7, max: 7, c: '#ffffff' }); } break;
        case 'hit': if (on) { this.blood(e.x, e.y, Math.min(34, 5 + e.a * 0.8), Math.cos(e.c) * 1.2, Math.sin(e.c)); if (this.gore && e.a > 5) { fx.spray(e.x, e.y, Math.min(30, e.a), e.c, 0.8, 4.2); if (e.a > 30) fx.gibs(e.x, e.y, 3, 2); } if (e.a >= 4) this.label(e.x + (R() - 0.5) * 10, e.y - 14, String(Math.round(e.a)), me && e.b === me.id ? '#ff7a5c' : '#ffffff'); } break;
        case 'sever': this.blood(e.x, e.y, 60, 0, -0.8); if (this.gore) { fx.gibs(e.x, e.y, 6, 2.4); fx.emit(50, (t) => { if (t % 2 === 0) fx.spray(e.x, e.y, 2, -1.57 + Math.sin(t * 0.3) * 0.5, 0.5, 3.4 * (1 - t / 60)); }); } break;
        case 'kill': this.blood(e.x, e.y, 80, 0, -0.7); if (this.gore) { fx.spray(e.x, e.y, 50, -1.57, 3, 4.6); fx.gibs(e.x, e.y, 16, 3.2); if (on) quake(2); } break;
        case 'pack': fx.sparks(e.x, e.y, 26, 4.4, FIRE); fx.emit(26, () => { fx.add(K.DISC, e.x + (R() - 0.5) * 8, e.y - R() * 12, (R() - 0.5) * 2, -1.4 - R(), 16, 3, 0, FIRE); fx.smoke(e.x, e.y - 6, 1, 4, 8); }); for (let i = 0; i < 8; i++) fx.add(K.CHUNK, e.x, e.y, (R() - 0.5) * 5, -2 - R() * 3, 90, 3, 0.16, i % 2 ? '#7a8299' : '#c23a2e'); this.label(e.x, e.y - 20, 'mochila rota', '#ff9a84', 70); break;
        case 'empty': if (me && e.b === me.id) this.label(e.x, e.y - 8, 'sin municion', '#ff9a84', 34); break;
        case 'helmet': fx.add(K.CHUNK, e.x, e.y, (R() - 0.5) * 3, -3, 80, 4, 0.16, '#62a354'); fx.sparks(e.x, e.y, 8, 2.6); this.label(e.x, e.y - 8, 'casco', '#a6e08a'); break;
        case 'gold': if (me && e.b === me.id) { this.label(e.x, e.y, `+${e.a}`, '#ffd75e', 70); for (let i = 0; i < Math.min(12, 4 + e.a / 25); i++) fx.add(K.COIN, e.x, e.y + 8, (R() - 0.5) * 2.4, -1.2 - R() * 1.4, 46, 1, 0.12, '#f2b632'); } break;
        case 'thud': if (on) { quake(Math.min(4, e.a / 160)); fx.smoke(e.x, e.y + 6, Math.min(9, 1 + e.a / 30), 3, 18, DUST, 0.12); } break;
        case 'collapse': quake(Math.min(10, e.a / 600)); fx.smoke(e.x, e.y, Math.min(46, e.a / 50), 7, 70, DUST, 0.3); this.debris(e.x, e.y, M.RUBBLE, Math.min(30, e.a / 90), 2.6, 0.5); break;
        case 'rail': this.bolts.push({ x: e.x, y: e.y, x2: e.a, y2: e.b, life: 22, max: 22, kind: 'riel' }); quake(4); for (let i = 0; i < 40; i++) { const k = R(); fx.add(K.EMBER, e.x + (e.a - e.x) * k, e.y + (e.b - e.y) * k, (R() - 0.5), (R() - 0.5), 30 + R() * 40, 1, 0, BOLT); } break;
        case 'arc': if (on) { this.bolts.push({ x: e.x, y: e.y, x2: e.a, y2: e.b, life: 6, max: 6, kind: 'arco' }); fx.sparks(e.a, e.b, 6, 2.4, BOLT); fx.glow(e.a, e.b, 26, 5, '#6fd4ff'); } break;
        case 'beam': if (on) { this.bolts.push({ x: e.x, y: e.y, x2: e.a, y2: e.b, life: 4, max: 4, kind: 'haz' }); fx.sparks(e.a, e.b, 3, 2.2); fx.glow(e.a, e.b, 24, 5, '#ff5a4a'); if (R() < 0.5) fx.smoke(e.a, e.b, 1, 2.5, 3); } break;
        case 'orbital': this.bolts.push({ x: e.x, y: -400, x2: e.x, y2: e.y, life: 5, max: 5, kind: 'orbital' }); quake(5); fx.glow(e.x, e.y, 90, 7, '#8fe0ff'); fx.sparks(e.x, e.y, 9, 4.5, BOLT, -1.57, 2.4); fx.smoke(e.x, e.y, 2, 5, 16); this.debris(e.x, e.y, s.terrain.get(e.x, e.y + 14) || M.DIRT, 4, 4); break;
        case 'sonic': for (let i = 1; i <= 4; i++) this.rings.push({ x: e.x + Math.cos(e.c) * i * 9, y: e.y + Math.sin(e.c) * i * 9, r: 14 + i * 13, life: 8 + i * 3, max: 8 + i * 3, c: i % 2 ? '#bff2ff' : '#4cc3e6' }); quake(3); for (let i = 0; i < 16; i++) { const a = e.c + (R() - 0.5) * 1.3; fx.add(K.PUFF, e.x, e.y, Math.cos(a) * (3 + R() * 4), Math.sin(a) * (3 + R() * 4), 20 + R() * 14, 3, 0, WAVE); } break;
        case 'ignite': fx.glow(e.x, e.y, 60, 10, '#ff9a3a'); fx.embers(e.x, e.y, 20, 14); break;
        case 'repair': for (let i = 0; i < 14; i++) fx.add(K.EMBER, e.x + (R() - 0.5) * 26, e.y + (R() - 0.5) * 26, 0, -0.4, 34, 1, 0, i % 2 ? '#a6e08a' : '#ffffff'); fx.glow(e.x, e.y, 24, 8, '#7fd06a'); break;
        case 'build': { const r = e.c / 2; fx.smoke(e.x, e.y + r * 0.6, 8, 3.5, e.c, DUST, 0.12); fx.sparks(e.x, e.y, 10, 2.4, GILT); if (e.b >= 0 && me && e.b === me.id) this.label(e.x, e.y - r - 6, BUILDS[e.a]!.name, '#ffe48a', 60); break; }
        case 'mine': if (on) for (let i = 0; i < 3; i++) fx.add(K.COIN, e.x, e.y - 14, (R() - 0.5) * 1.8, -1.2 - R(), 40, 1, 0.12, '#f2b632'); break;
        case 'boing': fx.smoke(e.x, e.y, 5, 2.5, 16, DUST, 0.1); break;
        case 'steam': fx.smoke(e.x, e.y, 12, 4, 10, STEAM, 0.9); break;
        case 'jump': if (on) fx.smoke(e.x, e.y - 1, 2, 2, 6, DUST, 0.06); break;
        case 'siren': this.label(e.x, this.camY + 60, 'peligro', '#ff7a5c', 90); break;
        case 'module': fx.sparks(e.x, e.y, 30, 4); fx.embers(e.x, e.y, 24, 20); break;
      }
    }
  }
  private label(x: number, y: number, t: string, c: string, life = 40): void { if (this.labels.length < 60) this.labels.push({ x, y, t, c, life }); }

  /** Avanza las partículas a ritmo de simulación. */
  tickFx(): void {
    this.frame++;
    const s = this.sim!, { fx, frame } = this;
    fx.density = [0.3, 0.6, 1][this.level]!; fx.vx0 = this.camX; fx.vy0 = this.camY; fx.vx1 = this.camX + this.vw; fx.vy1 = this.camY + this.vh;
    fx.step(s.terrain, (x, y, z) => this.paint!.splat(x | 0, y | 0, z));
    for (const l of this.labels) { l.life--; l.y -= 0.35; } this.labels = this.labels.filter((l) => l.life > 0);
    for (const r of this.bolts) r.life--; this.bolts = this.bolts.filter((r) => r.life > 0);
    for (const r of this.rings) r.life--; this.rings = this.rings.filter((r) => r.life > 0);
    for (const u of s.units) {
      if (!u.alive) continue;
      if (u.jet) { const jx = u.x - u.facing * 8; for (const o of [-2, 2]) for (let k = 0; k < 2; k++) fx.add(K.DISC, jx + o, u.y - 7, (R() - 0.5) * 0.6, 2 + R() * 1.4, 10 + R() * 7, 2.8, 0, FIRE); if (frame % 2 === 0) fx.add(K.PUFF, jx, u.y + 1, (R() - 0.5) * 0.5, 0.8, 30, 2.6, -0.004, SMOKE); if (frame % 3 === 0) fx.sparks(jx, u.y - 4, 1, 2, FIRE, 1.57, 0.8); }
      if (u.pack > 0 && u.pack < PACK_HP * 0.6 && frame % 6 === 0) { fx.smoke(u.x - u.facing * 8, u.y - 20, 1, 2.4, 3); if (R() < 0.4) fx.sparks(u.x - u.facing * 8, u.y - 15, 3, 2, BOLT); }
      if (u.fly) { fx.add(K.DISC, u.x - u.vx, u.y - 10 - u.vy, (R() - 0.5) * 0.4, (R() - 0.5) * 0.4, 14 + R() * 10, 4, 0, FIRE); fx.add(K.PUFF, u.x - u.vx * 1.5, u.y - 10 - u.vy * 1.5, 0, -0.1, 40, 4, 0, SMOKE); fx.sparks(u.x, u.y - 10, 1, 1.5); }
      if (u.burn > 0 && frame % 2 === 0) { fx.add(K.DISC, u.x + (R() - 0.5) * 8, u.y - R() * 20, 0, -0.6, 16, 2.4, 0, FIRE); if (frame % 6 === 0) fx.embers(u.x, u.y - 12, 1, 8); }
      if (u.bleed > 0 && frame % 4 === 0) this.blood(u.x, u.y - 10, 2); else if (u.hp < 35 && frame % 16 === 0) this.blood(u.x, u.y - MID, 1);
      if (u.ground && !u.body && Math.abs(u.vx) > 1.5 && frame % 9 === u.id % 9) fx.add(K.PUFF, u.x - u.facing * 3, u.y - 1, -u.vx * 0.15, -0.15, 18 + R() * 10, 1.6, 0, DUST);
    }
    for (const b of s.bodies) if (b.bleed > 0 && b.mask) {
      const st = STICKS.find((q) => b.mask & q[3])!, x = b.x[st[0]]!, y = b.y[st[0]]!;
      if (frame % 3 === 0) this.blood(x, y, 1);
      // El muñón bombea a latidos.
      if (this.gore && frame % 26 < 7) this.fx.spray(x, y, 1, Math.atan2(y - b.y[st[1]]!, x - b.x[st[1]]!), 0.5, 2.6);
    }
    for (const p of s.projs) {
      const jet = p.type === P.ROCKET || p.type === P.PIERCE || p.type === P.GUIDED || p.type === P.MICRO;
      if (jet || p.type === P.NUKE || p.type === P.METEOR) { const z = p.type === P.NUKE || p.type === P.METEOR ? 5 : p.type === P.MICRO ? 1.6 : 2.6; fx.add(K.DISC, p.x, p.y, (R() - 0.5) * 0.4, (R() - 0.5) * 0.4, 9 + R() * 8, z, -0.01, FIRE); if (frame % 2 === 0) fx.add(K.PUFF, p.x, p.y, (R() - 0.5) * 0.3, -0.05, 26 + R() * 26, z * 0.9, -0.002, SMOKE); }
      if (p.type === P.SHELL && frame % 2 === 0) fx.add(K.PUFF, p.x, p.y, 0, 0, 24, 1.8, 0, SMOKE);
      if ((p.type === P.MOLOTOV || p.type === P.DYNAMITE || p.type === P.CLUSTER || p.type === P.NAPALM) && frame % 2 === 0) fx.sparks(p.x, p.y - 3, 1, 1.2, FIRE, -1.57, 2);
      if (p.type === P.DISC && frame % 3 === 0) fx.sparks(p.x, p.y, 1, 1.4, STEEL);
      if (p.type === P.FLAME && p.n && p.age % 5 === p.id % 5) { if (p.age % 3 === 0) fx.embers(p.x, p.y, 1, 3); if (p.age % 4 === 0) fx.smoke(p.x, p.y - 4, 1, 2, 3); }
      if (p.type === P.HOLE && p.mode) { for (let i = 0; i < 2; i++) { const a = R() * 6.28, d = 40 + R() * 40; fx.add(K.SPARK, p.x + Math.cos(a) * d, p.y + Math.sin(a) * d, -Math.cos(a) * 3.4 - Math.sin(a), -Math.sin(a) * 3.4 + Math.cos(a), 16, 1, 0, VOID); } }
    }
    for (const c of s.chunks) if (c.vy > 1.5 && frame % 4 === c.id % 4) fx.add(K.PUFF, c.x + (R() - 0.5) * c.w, c.y - c.h * 0.3, 0, 0.2, 30 + R() * 20, 2.4, 0, DUST);
    const riders = new Set(s.units.map((u) => u.seat));
    for (const [i, m] of s.modules.entries()) {
      if (m.hp <= 0) { if (!m.gone && !VEHICLE[m.type] && frame % 14 === 0 && s.tick - m.hitT < 1200) fx.smoke(m.x, m.y - 5, 1, 3.5, m.w * 0.6); continue; }
      if (m.hp < m.max * 0.45 && frame % 7 === 0) { fx.smoke(m.x, m.y - m.h, 1, 3.5, m.w); if (R() < 0.3) fx.sparks(m.x + (R() - 0.5) * m.w, m.y - m.h * 0.6, 4, 2.2, BOLT); }
      if (m.type === 'topo' && m.heat > 25 && frame % 3 === 0) { const a = m.aim + (R() - 0.5), c = Math.cos(a), n = Math.sin(a); this.debris(m.x + c * 20, m.y - 11 + n * 20, s.terrain.get(m.x + c * 25, m.y - 11 + n * 25) || M.DIRT, 2, 2, 0.3); fx.smoke(m.x - m.face * 12, m.y - 20, 1, 2, 3); }
      if (m.type === 'helicoptero' && s.terrain.solid(m.x, m.y + 34) && frame % 4 === 0 && riders.has(i)) fx.add(K.PUFF, m.x + (R() - 0.5) * 30, m.y + 32, (R() - 0.5) * 4, -0.1, 26, 2.6, 0, DUST);
      if (m.heat > 120 && frame % 5 === 0) fx.smoke(m.x + Math.cos(m.aim) * 12, m.y - 13, 1, 1.6, 2, HAZE, 0.5);
    }
    for (const d of this.decor()) if (d.type === 'antorcha' && frame % 7 === (d.x | 0) % 7 && Math.abs(d.x - this.camX - this.vw / 2) < this.vw * 0.6) { fx.add(K.DISC, d.x + (R() - 0.5), d.y - 5, 0, -0.35, 14 + R() * 8, 1.4, -0.008, FIRE); if (R() < 0.12) fx.embers(d.x, d.y - 6, 1, 2); }
    this.shake *= 0.88; if (this.flash > 0) this.flash--;
  }
  /** Adornos cuya pared de fondo sigue en pie. */
  private decor(): Decor[] {
    const s = this.sim!, t = s.terrain;
    if (this.frame % 20 === 0 || !this.live.length) this.live = this.ornaments.filter((d) => d.type === 'bandera' ? FORT[t.get(d.x, d.y + 1)] : t.bg[Math.floor(d.y) * t.w + Math.floor(d.x)]! > BG.EARTH && (d.type !== 'lampara' || t.solid(d.x, d.y - 1)));
    return this.live;
  }
  private live: Decor[] = []; private ornaments: Decor[] = [];

  draw(me: Unit | null, names: boolean): void {
    const s = this.sim!, g = this.g, k = this.shakeOn ? this.shake : 0, open = this.paint!.open;
    const cx = Math.round(this.camX + (R() - 0.5) * k), cy = Math.round(this.camY + (R() - 0.5) * k);
    this.back!.draw(g, cx, cy, this.vw, this.vh, s.terrain.ground, this.frame);
    this.paint!.draw(g, cx, cy, this.vw, this.vh);
    g.save(); g.translate(-cx, -cy);
    const vis = (x: number, y: number, r = 40): boolean => x > cx - r && x < cx + this.vw + r && y > cy - r && y < cy + this.vh + r;
    for (const d of this.decor()) if (vis(d.x, d.y, 50)) this.ornament(d);
    for (const m of s.modules) if (vis(m.x, m.y, 60)) this.module(m);
    for (const c of s.crates) this.crate(c.x, Math.round(c.y), c.open);
    for (const b of s.bodies) if (vis(b.x[2]!, b.y[2]!) && !(b.ttl < 60 && this.frame % 4 < 2)) this.corpse(b);
    for (const u of s.units) if (u.alive && vis(u.x, u.y)) this.unit(u, u === me, names);
    if (this.level) this.grass(cx, cy);
    for (const c of s.chunks) if (vis(c.x, c.y)) this.chunk(c);
    for (const p of s.projs) if (vis(p.x, p.y, 80)) this.proj(p);
    this.fx.draw(g, cx, cy, this.vw, this.vh);
    g.restore();
    if (this.level) this.back!.weather(g, cx, cy, this.vw, this.vh, this.frame, open);
    this.lights(me, vis);
    this.light.draw(g, cx, cy, this.vw, this.vh, open, this.level > 0);
    if (!this.vignette) this.vignette = this.makeVignette();
    g.drawImage(this.vignette, 0, 0);
    // Lo que brilla o informa va por encima de la penumbra.
    g.save(); g.translate(-cx, -cy);
    for (const r of this.rings) this.ring(r.x, r.y, r.r * (1 - (r.life / r.max) ** 2), r.c);
    for (const r of this.bolts) this.bolt(r);
    for (const st of s.strikes) if (this.frame % 20 < 12) { g.fillStyle = st.type === P.ORBITAL ? '#8fe0ff' : '#ff5a3c'; for (let y = cy; y < cy + this.vh; y += 6) g.fillRect(Math.round(st.x), y, 1, 3); if (st.type === P.NUKE) text(g, 'peligro', st.x, cy + 40, '#ff7a5c'); }
    if (me) this.aids(me);
    for (const l of this.labels) text(g, l.t, l.x, l.y, l.c);
    g.restore();
    if (this.flash > 0) { g.globalAlpha = Math.min(1, this.flash / 10); g.fillStyle = '#ffffff'; g.fillRect(0, 0, this.vw, this.vh); g.globalAlpha = 1; }
  }

  private makeVignette(): HTMLCanvasElement {
    const [c, g] = canvas(this.vw, this.vh), img = g.createImageData(this.vw, this.vh);
    for (let y = 0; y < this.vh; y++) for (let x = 0; x < this.vw; x++) {
      const dx = (x / this.vw - 0.5) * 2, dy = (y / this.vh - 0.5) * 2, d = Math.max(0, dx * dx * 0.7 + dy * dy * 0.6 - 0.62), o = (y * this.vw + x) * 4;
      img.data[o] = 12; img.data[o + 1] = 8; img.data[o + 2] = 24; img.data[o + 3] = Math.floor(d * 12 + ((x + y) & 1) * 0.5) * 14;
    }
    g.putImageData(img, 0, 0);
    return c;
  }
  /** Focos de este fotograma. */
  private lights(me: Unit | null, vis: (x: number, y: number, r?: number) => boolean): void {
    const s = this.sim!, L = this.light, f = this.frame, flick = (i: number): number => 0.86 + Math.sin(f * 0.21 + i * 1.7) * 0.07 + Math.sin(f * 0.47 + i) * 0.07;
    if (me) L.add(me.x, me.y - 12, 120, '#8a8494', 0.75);
    for (const u of s.units) if (u.alive && u !== me && vis(u.x, u.y, 60)) { L.add(u.x, u.y - 12, 60, '#6f6a80', 0.6); if (u.jet || u.fly) L.add(u.x, u.y - 6, 70, '#ff9a3a', 0.7, 0.25); }
    for (const d of this.decor()) if (vis(d.x, d.y, 90)) { if (d.type === 'antorcha') L.add(d.x, d.y - 5, 96, '#ff9d4a', flick(d.x), 0.34); else if (d.type === 'lampara') L.add(d.x, d.y + 5, 92, '#ffe2a0', 0.8, 0.22); }
    for (const m of s.modules) {
      if (m.hp <= 0 || !vis(m.x, m.y, 100)) continue;
      const c = TEAM[m.team].main;
      if (m.type === 'nucleo') L.add(m.x, m.y - 16, 130, c, 0.95, 0.5 + Math.sin(f * 0.08) * 0.1); else if (m.type === 'generador') L.add(m.x, m.y - 12, 76, c, 0.8, 0.28); else if (m.type === 'boveda') L.add(m.x, m.y - 9, 60, '#ffcf6a', 0.7, 0.16); else L.add(m.x, m.y - 9, 54, '#8a8494', 0.6);
    }
    for (const p of s.projs) {
      if (!vis(p.x, p.y, 80)) continue;
      if (p.type === P.FLAME) { if ((p.id & 3) === 0) L.add(p.x, p.y, 58, '#ff8a2a', 0.55, 0.16); } else if (p.type === P.BULLET) L.add(p.x, p.y, 26, '#ffcf6a', 0.5, 0.18); else if (p.type === P.HOLE) L.add(p.x, p.y, 120, '#8a4fd0', 0.9, 0.5); else if ([P.ROCKET, P.GUIDED, P.MICRO, P.PIERCE, P.NUKE, P.METEOR, P.MOLOTOV].includes(p.type as 3)) L.add(p.x, p.y, 74, '#ffa040', 0.8, 0.34);
    }
    for (const p of this.fx.glows) if (p.size > 18) L.add(p.x, p.y, p.size * 1.7, p.c, p.life / p.max);
    for (const b of this.bolts) if (b.kind !== 'riel') L.add(b.x2, b.y2, 70, b.kind === 'haz' ? '#ff5a4a' : '#6fd4ff', 0.8);
  }
  /** Los cuerpos posados no cambian de un fotograma a otro: se guardan dibujados. */
  private corpse(b: Body): void {
    let key = b.mask * 8 + +b.helmet * 4 + +b.pack * 2 + +this.gore;
    for (let i = 0; i < 11; i++) key = Math.imul(key, 31) + Math.round(b.x[i]! * 2) * 4096 + Math.round(b.y[i]! * 2) | 0;
    const old = this.still.get(b), g = this.g;
    if (!old || old.key !== key) { this.still.set(b, { key, cv: null, x: 0, y: 0 }); this.figure(b.x, b.y, b.mask, b.team, b.facing, b.helmet, true, false, b.pack); return; }
    if (!old.cv) {
      const Z = 72, [cv, q] = canvas(Z, Z), st = STICKS.find((s) => b.mask & s[3])!;
      old.x = Math.round(b.x[st[0]]!) - Z / 2; old.y = Math.round(b.y[st[0]]!) - Z / 2; old.cv = cv;
      q.translate(-old.x, -old.y); this.g = q; this.figure(b.x, b.y, b.mask, b.team, b.facing, b.helmet, true, false, b.pack); this.g = g;
    }
    g.drawImage(old.cv, old.x, old.y);
  }
  private bolt(b: Bolt): void {
    const g = this.g, f = b.life / b.max;
    g.globalCompositeOperation = 'lighter';
    if (b.kind === 'riel') { const w = Math.ceil(f * 6); this.line(b.x, b.y, b.x2, b.y2, w + 2, '#1d5a70'); this.line(b.x, b.y, b.x2, b.y2, w, '#bff2ff'); } else if (b.kind === 'haz') { this.line(b.x, b.y, b.x2, b.y2, 5, '#5a1410'); this.line(b.x, b.y, b.x2, b.y2, 3, '#c23a2e'); this.line(b.x, b.y, b.x2, b.y2, 1, '#ffffff'); } else if (b.kind === 'orbital') { const w = 6 + ((this.frame * 5) % 5); this.line(b.x, Math.max(b.y, this.camY - 20), b.x2, b.y2, w + 8, '#12384a'); this.line(b.x, Math.max(b.y, this.camY - 20), b.x2, b.y2, w, '#4cc3e6'); this.line(b.x, Math.max(b.y, this.camY - 20), b.x2, b.y2, 4, '#ffffff'); } else for (let q = 0; q < 2; q++) {
      const n = Math.max(2, Math.ceil(Math.hypot(b.x2 - b.x, b.y2 - b.y) / 9)); let x = b.x, y = b.y;
      for (let i = 1; i <= n; i++) { const j = i === n ? 0 : 7, nx = b.x + ((b.x2 - b.x) * i) / n + (R() - 0.5) * j, ny = b.y + ((b.y2 - b.y) * i) / n + (R() - 0.5) * j; this.line(x, y, nx, ny, q ? 1 : 2, q ? '#ffffff' : '#4cc3e6'); x = nx; y = ny; }
    }
    g.globalCompositeOperation = 'source-over';
  }

  /** Hierba y flores que se mecen sobre la superficie. */
  private grass(cx: number, cy: number): void {
    const g = this.g, t = this.sim!.terrain, { open } = this.paint!, b = BIOME[this.sim!.cfg.biome]!, biome = this.sim!.cfg.biome;
    for (let x = Math.max(0, cx); x < Math.min(t.w, cx + this.vw); x++) {
      const y = open[x]!, n = hash2(x, 3, 21);
      if (y < cy - 6 || y > cy + this.vh || n > (biome === 0 ? 0.62 : 0.16) || t.mat[y * t.w + x] !== M.GRASS) continue;
      const h = 1 + Math.floor(hash2(x, 4, 21) * (biome === 0 ? 5 : 4)), sway = Math.round(Math.sin(this.frame * 0.035 + x * 0.09) * h * 0.22);
      g.fillStyle = b.grass[n < 0.2 ? 0 : n < 0.45 ? 1 : 2]!;
      g.fillRect(x, y - (h >> 1), 1, h >> 1); g.fillRect(x + sway, y - h, 1, h - (h >> 1));
      if (biome === 0 && n < 0.022) { g.fillStyle = OUT; g.fillStyle = ['#ffffff', '#ff7a9c', '#ffe48a', '#b67bf0'][x & 3]!; g.fillRect(x + sway - 1, y - h - 2, 3, 2); g.fillStyle = '#f2b632'; g.fillRect(x + sway, y - h - 1, 1, 1); }
    }
  }
  private ornament(d: Decor): void {
    const g = this.g, x = Math.round(d.x), y = Math.round(d.y), T = TEAM[d.x < this.sim!.terrain.w / 2 ? 0 : 1], box = (a: number, b: number, w: number, h: number, c: string): void => { g.fillStyle = c; g.fillRect(x + a, y + b, w, h); };
    if (d.type === 'antorcha') { box(-1, -2, 3, 8, OUT); box(0, -1, 1, 6, '#a3682f'); box(-2, -4, 5, 3, '#474b5e'); } else if (d.type === 'lampara') { box(0, -1, 1, 3, OUT); box(-4, 2, 9, 3, OUT); box(-3, 2, 7, 1, '#7a8299'); box(-2, 4, 5, 2, '#fff0b8'); } else if (d.type === 'estandarte') {
      box(-7, -1, 15, 2, '#a3682f');
      for (let i = 0; i < 24; i++) { const w = i > 18 ? 6 - (i - 18) : 6, o = Math.round(Math.sin(this.frame * 0.03 + i * 0.25 + x) * 0.6); box(-w + o, i + 1, w * 2 + 1, 1, i % 24 > 19 ? T.dark : T.main); box(-w + o, i + 1, 1, 1, '#f2b632'); box(w + o, i + 1, 1, 1, '#f2b632'); }
      box(-2, 8, 5, 5, '#f2b632'); box(-1, 9, 3, 3, T.dark);
    } else {
      box(-1, -34, 3, 34, OUT); box(0, -33, 1, 33, '#cfd6e4'); box(-1, -36, 3, 3, '#f2b632');
      for (let i = 0; i < 24; i++) { const o = Math.round(Math.sin(this.frame * 0.09 - i * 0.32) * (i * 0.11)), h = 13 - (i > 17 ? Math.abs(6 - ((i * 2) % 12)) * 0.4 : 0); box(2 + i, -32 + o, 1, h, Math.sin(this.frame * 0.09 - i * 0.32) > 0.3 ? T.light : i % 9 < 7 ? T.main : T.dark); }
    }
  }

  /** Ayudas para el jugador: trayectoria, máquinas a mano y silueta de construcción. */
  private aids(me: Unit): void {
    const g = this.g, s = this.sim!, t = s.terrain, seat = s.modules[me.seat];
    if (this.orders) this.posts(me);
    if (seat && VEHICLE[seat.type]) { if (me.seatT < 260) text(g, 'f: salir', seat.x, seat.y + 8, '#ffe48a'); return; }
    if (seat) {
      const z = muzzle(seat, me.ax, me.ay), c = seat.cd > 0 ? '#b8a9c9' : '#ffe48a';
      if (z.g) {
        let x = z.x, y = z.y, vx = Math.cos(z.a) * z.v, vy = Math.sin(z.a) * z.v;
        for (let i = 0; i < 260; i++) { vy += z.g; x += vx; y += vy; if (y > 0 && t.solidShot(x, y, me.team)) { x = Math.round(x); y = Math.round(y); g.fillStyle = OUT; g.fillRect(x - 5, y - 1, 11, 3); g.fillRect(x - 1, y - 5, 3, 11); g.fillStyle = c; g.fillRect(x - 4, y, 9, 1); g.fillRect(x, y - 4, 1, 9); break; } if ((i + (this.frame >> 2)) % 4 === 0) { g.fillStyle = OUT; g.fillRect(Math.round(x) - 1, Math.round(y) - 1, 3, 3); g.fillStyle = c; g.fillRect(Math.round(x), Math.round(y), 1, 1); } }
        const w = 30, f = (z.v - 5) / 9; g.fillStyle = OUT; g.fillRect(seat.x - w / 2 - 1, seat.y + 4, w + 2, 5); g.fillStyle = f > 0.75 ? '#ff7a5c' : '#ffc53d'; g.fillRect(seat.x - w / 2, seat.y + 5, Math.round(w * f), 3);
      }
      text(g, seat.cd > 0 ? 'cargando' : 'clic: fuego   f: salir', seat.x, seat.y + 12, c);
      return;
    }
    if (this.ghost) { this.phantom(me, this.ghost); return; }
    const i = me.body || me.fly ? -1 : nearSeat(s, me);
    if (i >= 0) { const m = s.modules[i]!; text(g, 'f: usar', m.x, m.y - m.h - 18, '#ffe48a'); }
  }
  /** Banderines de los puestos y blancos asignados a los bots del equipo. */
  private posts(me: Unit): void {
    const g = this.g, seen = new Map<string, string[]>();
    for (const u of this.sim!.units) {
      const b = u.brain;
      if (!b || !u.bot || !b.order || u.team !== me.team) continue;
      const m = b.order === 1 && b.mark >= 0 ? this.sim!.modules[b.mark]! : null, x = Math.round(m ? m.x : b.ox), y = Math.round(m ? m.y - m.h / 2 : b.oy), k = `${b.order},${x},${y}`;
      if (b.order === 1 && !m) continue;
      const who = seen.get(k); if (who) who.push(u.name); else seen.set(k, [u.name]);
    }
    for (const [k, who] of seen) {
      const [o, x, y] = k.split(',').map(Number) as [number, number, number], c = ['', '#ff7a5c', '#ffc53d', '#7fd06a'][o]!;
      if (o === 1) this.ring(x, y, 17 + Math.sin(this.frame * 0.1) * 2, c);
      else { g.fillStyle = OUT; g.fillRect(x - 1, y - 22, 3, 22); g.fillRect(x + 1, y - 23, 11, 9); g.fillStyle = '#cfd6e4'; g.fillRect(x, y - 21, 1, 21); g.fillStyle = c; g.fillRect(x + 1, y - 22, 10, 7); }
      text(g, who.join(', '), x, y - (o === 1 ? 28 : 31), c);
    }
  }
  private phantom(me: Unit, q: Ghost): void {
    const g = this.g, d = BUILDS[q.id]!, p = spot(this.sim!, me, q.id, q.flip, q.x, q.y), ok = !p.deny, c = ok ? '#7fd06a' : '#ff5a3c';
    g.fillStyle = '#ffffff60';
    for (let i = 0; i < 90; i++) { const a = (i / 90) * 6.283 + this.frame * 0.003; g.fillRect(Math.round(me.x + Math.cos(a) * BUILD_RANGE), Math.round(me.y - 10 + Math.sin(a) * BUILD_RANGE), 1, 1); }
    g.globalAlpha = 0.45 + Math.sin(this.frame * 0.12) * 0.12;
    let top = p.y - 8, mid = p.x;
    if (d.kind === 'estructura') {
      mid = p.x + d.w / 2;
      g.fillStyle = c;
      if (p.cells.length) for (let i = 0; i < p.cells.length; i += 3) g.fillRect(p.cells[i]!, p.cells[i + 1]!, 1, 1);
      else for (let j = 0; j < d.h; j += 2) for (let i = 0; i < d.w; i += 2) if (d.cell(q.flip ? d.w - 1 - i : i, j)) g.fillRect(p.x + i, p.y + j, 2, 2);
    } else if (d.kind === 'maquina' && VEHICLE[d.type!]) { const im = hull(d.type!, me.team), w = im.width; g.fillStyle = c; g.fillRect(p.x - d.w / 2, p.y - d.h, d.w, d.h); g.globalAlpha = 0.85; g.save(); g.translate(Math.round(p.x), p.y - d.h - (im.height - d.h) / 2); g.scale(me.team ? -1 : 1, 1); g.drawImage(im, -w / 2, 0); g.restore(); top = p.y - d.h - 14;
    } else if (d.kind === 'maquina') { const im = sprite(d.key), z = 2; g.fillStyle = c; g.fillRect(p.x - d.w / 2, p.y - d.h, d.w, d.h); g.globalAlpha = 0.9; g.drawImage(im, Math.round(p.x - (im.width * z) / 2), Math.round(p.y - im.height * z), im.width * z, im.height * z); top = p.y - im.height * z - 8; } else { g.fillStyle = c; g.fillRect(p.x - 12, p.y - 20, 24, 20); top = p.y - 28; }
    g.globalAlpha = 1;
    text(g, p.deny || (q.id === B.QUITAR ? 'desmontar' : `${d.price} de oro`), mid, top, ok ? '#d5ffc8' : '#ff9a84');
  }

  private line(x0: number, y0: number, x1: number, y1: number, w: number, c: string): void {
    const g = this.g, n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)))), o = (w - 1) / 2;
    g.fillStyle = c;
    for (let i = 0; i <= n; i++) g.fillRect(Math.round(x0 + ((x1 - x0) * i) / n - o), Math.round(y0 + ((y1 - y0) * i) / n - o), w, w);
  }
  private ring(x: number, y: number, r: number, c: string): void {
    const n = Math.max(8, Math.ceil(r * 2.2)); this.g.fillStyle = c;
    for (let i = 0; i < n; i++) { const a = (i / n) * 6.283; this.g.fillRect(Math.round(x + Math.cos(a) * r), Math.round(y + Math.sin(a) * r), 1, 1); }
  }

  /** Mochila cohete de dos bombonas, pegada a la espalda (del cuello a la cadera). */
  private jetpack(x1: number, y1: number, x2: number, y2: number, f: number): void {
    const l = Math.hypot(x2 - x1, y2 - y1) + 0.01, c = (x2 - x1) / l, n = (y2 - y1) / l, bx = -n * f, by = c * f; // eje de la espalda
    const at = (d: number, o: number): [number, number] => [x1 + c * d + bx * o, y1 + n * d + by * o], bar = (a: number, b: number, o: number, w: number, k: string): void => this.line(...at(a, o), ...at(b, o), w, k);
    bar(-1, 10, 5.5, 8, OUT); bar(0, 9, 7, 3, '#7a8299'); bar(0, 9, 3.6, 3, '#5d6378'); bar(0, 7, 7.6, 1, '#cfd6e4'); bar(3, 4, 5.5, 5, '#c23a2e');
    bar(10, 12, 7, 3, '#474b5e'); bar(10, 12, 3.6, 3, '#474b5e');
  }
  /** Dibuja un muñeco articulado, entero o por partes. */
  private figure(x: Float64Array, y: Float64Array, mask: number, team: number, f: number, helmet: boolean, dead: boolean, hide = false, pack = false): void {
    if (hide) return;
    if (pack && mask & LIMB.TORSO) this.jetpack(x[1]!, y[1]!, x[2]!, y[2]!, f);
    const T = TEAM[team]!, seg = (a: number, b: number, w: number, c: string): void => this.line(x[a]!, y[a]!, x[b]!, y[b]!, w, c);
    // Contorno, y luego de atrás hacia delante.
    for (const [a, b, , m] of STICKS) if (mask & m && m !== LIMB.HEAD) seg(a, b, m === LIMB.TORSO ? 8 : 4, OUT);
    const arm = (e: number, h: number, c: string): void => { seg(1, e, 2, c); seg(e, h, 2, c); this.g.fillStyle = '#e0a67a'; this.g.fillRect(Math.round(x[h]! - 1), Math.round(y[h]! - 1), 2, 2); };
    const leg = (k: number, q: number, c: string): void => { seg(2, k, 2, c); seg(k, q, 2, c); this.g.fillStyle = '#2a2433'; this.g.fillRect(Math.round(x[q]! - 1), Math.round(y[q]! - 1), 3, 2); };
    if (mask & LIMB.ARM_L) arm(3, 4, T.dark);
    if (mask & LIMB.LEG_R) leg(9, 10, '#3d3a52');
    if (mask & LIMB.LEG_L) leg(7, 8, '#545070');
    if (mask & LIMB.TORSO) {
      seg(1, 2, 6, T.main);
      this.line(x[1]! - f, y[1]! + 1, x[2]! - f, y[2]! - 1, 2, T.dark);
      this.g.fillStyle = '#2a2433'; this.g.fillRect(Math.round(x[2]! - 2), Math.round(y[2]! - 1), 6, 1);
      if (this.gore) {
        this.g.fillStyle = '#b32a2a';
        for (const [l, p] of [[LIMB.HEAD, 1], [LIMB.ARM_L, 1], [LIMB.ARM_R, 1], [LIMB.LEG_L, 2], [LIMB.LEG_R, 2]] as const) if (!(mask & l)) { const o = l === LIMB.ARM_L || l === LIMB.LEG_L ? -2 : l === LIMB.HEAD ? -1 : 1; this.g.fillRect(Math.round(x[p]! + o), Math.round(y[p]! + (l === LIMB.HEAD ? -3 : 0)), 2, 2); }
      }
    } else if (this.gore) { const st = STICKS.find((q) => mask & q[3])!; this.g.fillStyle = '#b32a2a'; this.g.fillRect(Math.round(x[st[0]]! - 1), Math.round(y[st[0]]! - 1), 3, 3); }
    if (mask & LIMB.HEAD) {
      const a = Math.atan2(y[0]! - y[1]!, x[0]! - x[1]!) + Math.PI / 2;
      drawRot(this.g, helmet ? 'casco0' : dead ? 'ojosx' : 'cabeza' + team, team, x[0]!, y[0]! - 0.5, f > 0 ? a : a + Math.PI, f < 0, 3.5, 3.5, BIG);
    }
    if (mask & LIMB.ARM_R && dead) arm(5, 6, T.main);
  }

  private unit(u: Unit, me: boolean, names: boolean): void {
    const g = this.g;
    if (u.protect > 0 && this.frame % 6 < 2) return;
    const seat = u.seat >= 0 ? this.sim!.modules[u.seat]!.type : '', ride = riding(this.sim!, u), up = ride ? this.sim!.modules[u.seat]!.h - 14 : 0;
    if (ride) { /* se le ve la cabeza por la cabina: lo dibuja el vehículo */ } else if (u.body) this.figure(u.body.x, u.body.y, u.limbs, u.team, u.facing, u.helmet, true, false, u.pack > 0);
    else if (seat === 'canon') { // solo asoma la cabeza por la boca
      const x = u.x + Math.cos(u.aim) * 17, y = u.y - 12 + Math.sin(u.aim) * 17, a = u.aim + Math.PI / 2;
      drawRot(g, u.helmet ? 'casco0' : 'cabeza' + u.team, u.team, x, y, u.facing > 0 ? a : a + Math.PI, u.facing < 0, 3.5, 3.5, BIG);
    } else if (u.fly) { // en plancha, con los brazos por delante
      const c = Math.cos(u.aim), n = Math.sin(u.aim), w = Math.sin(this.frame * 0.5) * 1.5, put = (i: number, d: number, o: number): void => { px[i] = u.x + c * d - n * o; py[i] = u.y - MID + n * d + c * o; };
      put(0, 9, 0); put(1, 5, 0); put(2, -2, 0); put(3, 8, 3); put(4, 13, 2); put(5, 8, -3); put(6, 13, -2); put(7, -7, 1.5); put(8, -12, 2 + w); put(9, -7, -1.5); put(10, -12, -2 - w);
      this.figure(px, py, u.limbs, u.team, u.facing, u.helmet, false);
      if (u.limbs & LIMB.ARM_R) this.line(px[1]!, py[1]!, px[6]!, py[6]!, 2, TEAM[u.team].light);
    } else {
      pose(u, px, py);
      this.figure(px, py, u.limbs, u.team, u.facing, u.helmet, false, false, u.pack > 0);
      if (u.armor > 0) { g.fillStyle = '#35603f'; g.fillRect(Math.round(px[1]! - 2), Math.round(py[1]! + 1), 6, 6); g.fillStyle = '#62a354'; g.fillRect(Math.round(px[1]! - 2), Math.round(py[1]! + 1), 6, 1); }
      const digging = u.swing > 0 && u.inv[u.cur]!.id !== W.MAZO, id = digging ? (u.owns(W.TALADRO) ? W.TALADRO : W.PICO) : u.inv[u.cur]!.id, c = Math.cos(u.aim), n = Math.sin(u.aim);
      const sw = (digging && id === W.PICO) || (id === W.MAZO && u.swing > 0) ? Math.sin(u.swing * 0.5) * 1.1 * u.facing : 0, jig = (id === W.TALADRO && digging) || id === W.MOTOSIERRA ? R() - 0.5 : 0;
      const h = u.limbs & LIMB.ARM_R ? 6 : 4;
      if (!seat && u.limbs & (LIMB.ARM_R | LIMB.ARM_L)) drawRot(g, WEAPONS[id]!.key, 0, px[h]! - c * 2 + jig, py[h]! - n * 2 + jig, u.aim - sw, u.facing < 0, 4, 2.5, BIG);
      if (u.limbs & LIMB.ARM_R) { this.line(px[1]!, py[1]! + 1, px[5]!, py[5]!, 2, TEAM[u.team].light); this.line(px[5]!, py[5]!, px[6]!, py[6]!, 2, TEAM[u.team].main); g.fillStyle = '#e0a67a'; g.fillRect(Math.round(px[6]! - 1), Math.round(py[6]! - 1), 2, 2); }
    }
    if (me) { g.fillStyle = '#ffffff'; const y = Math.round(u.y - 37 - up + Math.sin(this.frame * 0.1)), x = Math.round(u.x); g.fillRect(x - 2, y, 5, 1); g.fillRect(x - 1, y + 1, 3, 1); g.fillRect(x, y + 2, 1, 1); } else if (names) {
      text(g, u.name, u.x, u.y - 38 - up, TEAM[u.team].light);
      if (u.hp < MAX_HP || u.limbs !== ALL_LIMBS) { const x = Math.round(u.x - 7), y = Math.round(u.y - 31 - up); g.fillStyle = OUT; g.fillRect(x - 1, y - 1, 16, 3); g.fillStyle = u.hp > 40 ? '#7fd06a' : '#ff5a3c'; g.fillRect(x, y, Math.ceil((14 * u.hp) / MAX_HP), 1); }
    }
  }

  private module(m: Module): void {
    const g = this.g, x = Math.round(m.x - m.w / 2), y = Math.round(m.y - m.h), T = TEAM[m.team], box = (a: number, b: number, w: number, h: number, c: string): void => { g.fillStyle = c; g.fillRect(x + a, y + b, w, h); };
    if (m.hp <= 0 && (m.gone || (m.built && this.sim!.tick - m.hitT > 900))) return;
    if (VEHICLE[m.type]) {
      if (m.hp <= 0) return;
      const i = this.sim!.modules.indexOf(m), u = this.sim!.units.find((q) => q.alive && q.seat === i);
      drawVehicle(g, (...a) => this.line(...a), m, this.frame, !!u || (m.type !== 'topo' && !landed(this.sim!, m)), this.sim!.tick - m.hitT < 4, u ? (hx, hy) => drawRot(g, u.helmet ? 'casco0' : 'cabeza' + u.team, u.team, hx, hy, 0, m.face < 0, 3.5, 3.5) : null);
      if (m.hp < m.max) { const w = Math.min(44, m.w); box((m.w - w) / 2, -11, w, 3, OUT); box((m.w - w) / 2 + 1, -10, Math.max(1, Math.round(((w - 2) * m.hp) / m.max)), 1, m.hp > m.max * 0.4 ? '#7fd06a' : '#ff5a3c'); }
      return;
    }
    if (m.hp <= 0) { box(1, m.h - 4, m.w - 2, 4, '#322f3d'); box(3, m.h - 6, 5, 3, '#474b5e'); return; }
    const hit = this.sim!.tick - m.hitT < 4, t = this.frame, c = Math.cos(m.aim), n = Math.sin(m.aim), wheel = (a: number, b: number, r: number): void => { for (let j = -r; j <= r; j++) { const w = Math.round(Math.sqrt(r * r - j * j)); box(a - w, b + j, w * 2 + 1, 1, Math.abs(j) === r || w < 2 ? OUT : '#6a3f25'); } box(a - r + 1, b, r * 2 - 1, 1, '#a3682f'); box(a, b - r + 1, 1, r * 2 - 1, '#a3682f'); box(a - 1, b - 1, 3, 3, '#f2b632'); };
    /** Tubo grueso con brillo, banda de equipo y boca. */
    const tube = (oy: number, back: number, len: number, w: number): void => {
      const X = m.x, Y = m.y - oy, at = (a: number, b: number, k: number, col: string, off = 0): void => this.line(X + c * a - n * off, Y + n * a + c * off, X + c * b - n * off, Y + n * b + c * off, k, col);
      const up = c >= 0 ? -1 : 1; // el brillo, siempre por arriba
      at(-back, len, w + 2, OUT); at(-back, len, w, '#474b5e'); at(-back, len, Math.max(1, w - 4), '#5d6378', up); at(-back + 1, len, 1, '#cfd6e4', up * (w / 2 - 1)); 
      const ring = (a: number, k: number, half: number, col: string): void => this.line(X + c * a - n * half, Y + n * a + c * half, X + c * a + n * half, Y + n * a - c * half, k, col);
      ring(len, 5, w / 2, OUT); ring(len, 3, w / 2, '#9aa2b8'); ring(3, 3, w / 2 - 1, T.main); ring(3, 1, w / 2 - 1, T.light);
    };
    switch (m.type) {
      case 'nucleo': {
        box(0, m.h - 6, 26, 6, OUT); box(1, m.h - 5, 24, 4, '#7a8299'); box(1, m.h - 5, 24, 1, '#cfd6e4'); box(0, 0, 26, 4, OUT); box(1, 1, 24, 2, '#7a8299');
        box(1, 3, 3, 22, '#474b5e'); box(22, 3, 3, 22, '#474b5e');
        const p = Math.sin(t * 0.08) * 1.5, cy = y + 14, cx = x + 13;
        for (let r = -10; r <= 10; r++) { const w = Math.round((10 - Math.abs(r)) * 0.8 + p * 0.5); if (w <= 0) continue; g.fillStyle = r < -3 ? T.light : r < 3 ? T.main : T.dark; g.fillRect(cx - w, cy + r, w * 2, 1); }
        g.fillStyle = '#ffffff'; g.fillRect(cx - 2, cy - 5, 2, 5);
        const f = this.sim!.shieldFactor(m.team);
        if (f < 1) for (let i = 0; i < 40; i++) { const a = (i / 40) * 6.283 + t * 0.02; if (f > 0.4 && i % 4 > 1) continue; g.fillStyle = i % 2 ? T.light : '#ffffff'; g.fillRect(Math.round(cx + Math.cos(a) * 20), Math.round(cy + Math.sin(a) * 18), 1, 1); }
        break;
      }
      case 'generador': box(0, 0, 16, 20, OUT); box(1, 1, 14, 18, '#474b5e'); box(2, 2, 12, 2, '#7a8299'); for (let i = 0; i < 4; i++) box(3, 6 + i * 3, 10, 2, ((t >> 3) + i) % 4 === 0 ? '#ffffff' : T.main); box(6, -4, 4, 4, '#7a8299'); if (t % 30 < 6) box(7, -7, 2, 3, '#bff2ff'); break;
      case 'boveda': box(0, 0, 22, 18, OUT); box(1, 1, 20, 16, '#a3682f'); box(1, 1, 20, 2, '#f2b632'); box(1, 9, 20, 1, '#6a3f25'); box(7, 5, 8, 8, OUT); box(8, 6, 6, 6, '#f2b632'); box(10, 8, 2, 2, OUT); box(2, 13, 4, 3, '#ffe48a'); break;
      case 'cuartel': box(0, 0, 20, 16, OUT); box(1, 1, 18, 14, T.dark); box(1, 1, 18, 3, T.main); box(4, 6, 12, 3, '#cfd6e4'); box(4, 11, 12, 3, '#cfd6e4'); box(4, 6, 3, 3, '#ffffff'); box(4, 11, 3, 3, '#ffffff'); break;
      case 'canon': box(3, 10, 22, 6, OUT); box(4, 11, 20, 4, '#6a3f25'); box(4, 11, 20, 1, '#a3682f'); tube(12, 8, 18, 11); wheel(7, 15, 5); wheel(20, 15, 5); break;
      case 'mortero_fijo': box(1, 11, 18, 3, OUT); box(2, 12, 16, 1, '#7a8299'); this.line(m.x + c * 9, m.y - 6 + n * 9, m.x + (c < 0 ? -9 : 9), m.y - 2, 2, OUT); tube(6, 4, 13, 6); break;
      case 'ametralladora': tube(12, 4, 14, 3); this.line(m.x + c * 3 - n * 5, m.y - 12 + n * 3 + c * 5, m.x + c * 3 + n * 5, m.y - 12 + n * 3 - c * 5, 3, OUT); this.line(m.x + c * 3 - n * 4, m.y - 12 + n * 3 + c * 4, m.x + c * 3 + n * 4, m.y - 12 + n * 3 - c * 4, 1, m.heat > 150 ? '#ff5a3c' : T.main);
        for (const [a, b] of [[0, 11], [7, 11], [14, 11], [3, 6], [11, 6]] as const) { box(a, b, 7, 5, OUT); box(a + 1, b + 1, 5, 3, '#b9a06a'); box(a + 1, b + 1, 5, 1, '#dcc792'); } break;
      case 'autotorreta': this.line(m.x, m.y - 8, m.x - 6, m.y - 1, 2, OUT); this.line(m.x, m.y - 8, m.x + 6, m.y - 1, 2, OUT); tube(11, 3, 11, 3); box(2, 1, 10, 8, OUT); box(3, 2, 8, 6, T.main); box(3, 2, 8, 1, T.light); box(6, 4, 2, 2, t % 30 < 15 ? '#ffffff' : '#ff5a3c'); break;
      case 'extractor': { const b = Math.round(Math.abs(((t >> 1) % 16) - 8)); this.line(m.x - 9, m.y - 1, m.x - 2, m.y - 23, 2, OUT); this.line(m.x + 8, m.y - 1, m.x + 1, m.y - 23, 2, OUT); this.line(m.x - 7, m.y - 8, m.x + 6, m.y - 8, 1, '#7a8299'); this.line(m.x - 5, m.y - 15, m.x + 4, m.y - 15, 1, '#7a8299'); box(6, 0, 8, 4, OUT); box(7, 1, 6, 2, T.main); box(9, 4 + b, 2, 12, '#cfd6e4'); box(8, 13 + b, 4, 3, '#f2b632'); box(0, 20, 7, 4, OUT); box(1, 21, 5, 2, '#f2b632'); box(13, 20, 7, 4, OUT); box(14, 21, 5, 2, '#f2b632'); break; }
      case 'trampolin': { const b = m.cd > 0 ? -3 : 0; for (const a of [3, 10, 17]) { box(a, 2 + b, 3, 4 - b, OUT); box(a + 1, 2 + b, 1, 4 - b, '#cfd6e4'); } box(0, b, 24, 3, OUT); for (let i = 0; i < 6; i++) box(1 + i * 4 - (i === 5 ? 1 : 0), 1 + b, 3, 1, i % 2 ? '#ffffff' : T.main); break; }
      case 'torreta': box(3, 8, 10, 6, OUT); box(4, 9, 8, 4, '#474b5e'); this.line(m.x, m.y - 10, m.x + Math.cos(m.aim) * 13, m.y - 10 + Math.sin(m.aim) * 13, 4, OUT); this.line(m.x, m.y - 10, m.x + Math.cos(m.aim) * 12, m.y - 10 + Math.sin(m.aim) * 12, 2, '#cfd6e4'); box(3, 1, 10, 7, OUT); box(4, 2, 8, 5, T.main); box(4, 2, 8, 1, T.light); break;
    }
    if (hit) { g.globalAlpha = 0.55; box(0, 0, m.w, m.h, '#ffffff'); g.globalAlpha = 1; }
    if (m.hp < m.max) { box(0, -9, m.w, 3, OUT); box(1, -8, Math.max(1, Math.round(((m.w - 2) * m.hp) / m.max)), 1, m.hp > m.max * 0.4 ? '#7fd06a' : '#ff5a3c'); }
  }

  private crate(x: number, y: number, open: boolean): void {
    const g = this.g, b = (a: number, c: number, w: number, h: number, k: string): void => { g.fillStyle = k; g.fillRect(x + a, y + c, w, h); };
    if (!open) { for (let i = 0; i < 8; i++) b(-12 + i, -26 - Math.min(i, 6), 24 - i * 2, 2, i % 2 ? '#e2593f' : '#ffffff'); this.line(x - 11, y - 25, x - 5, y - 11, 1, OUT); this.line(x + 11, y - 25, x + 5, y - 11, 1, OUT); }
    b(-7, -12, 14, 12, OUT); b(-6, -11, 12, 10, '#a3682f'); b(-6, -7, 12, 2, '#6a3f25'); b(-2, -11, 4, 10, '#f2b632'); b(-1, -8, 2, 3, '#ffffff');
  }

  private chunk(c: Chunk): void {
    let img = this.chunkImg.get(c);
    if (!img) {
      const [cv, q] = canvas(c.w, c.h), side = c.x < this.sim!.terrain.w / 2 ? 0 : 1, ox = Math.round(c.x - c.w / 2), oy = Math.round(c.y - c.h / 2);
      for (let j = 0; j < c.h; j++) for (let i = 0; i < c.w; i++) { const m = c.cells[j * c.w + i]!; if (!m) continue; q.fillStyle = css(this.paint!.color(m, ox + i, oy + j, side)); q.fillRect(i, j, 1, 1); }
      this.chunkImg.set(c, img = cv);
    }
    const g = this.g;
    g.save(); g.translate(Math.round(c.x), Math.round(c.y)); g.rotate(Math.round(c.a * 12) / 12); g.drawImage(img, -c.w >> 1, -c.h >> 1); g.restore();
  }

  private proj(p: Projectile): void {
    const g = this.g, v = Math.hypot(p.vx, p.vy) + 0.01, dx = p.vx / v, dy = p.vy / v, x = Math.round(p.x), y = Math.round(p.y);
    const dot = (a: number, b: number, w: number, h: number, c: string): void => { g.fillStyle = c; g.fillRect(x + a, y + b, w, h); };
    switch (p.type) {
      case P.BULLET: this.line(p.x - dx * Math.min(v, 11), p.y - dy * Math.min(v, 11), p.x, p.y, 1, '#ffc53d'); this.line(p.x - dx * 3, p.y - dy * 3, p.x, p.y, 1, '#ffffff'); break;
      case P.FLAME: {
        if (p.n) { for (let i = 0; i < 4; i++) { const w = 5 - i, o = Math.round(Math.sin(this.frame * 0.3 + p.id + i) * i * 0.5); dot(-(w >> 1) + o, -i * 3 + 1, w, 3, FIRE[4 - i]!); } break; }
        const f = Math.min(1, p.age / 34), z = Math.round(2 + f * 6); dot(-z >> 1, -z >> 1, z, z, FIRE[1 + Math.min(4, Math.floor(f * 5))]!); break;
      }
      case P.BOLT: this.line(p.x - dx * 8, p.y - dy * 8, p.x, p.y, 2, OUT); this.line(p.x - dx * 8, p.y - dy * 8, p.x, p.y, 1, '#a3682f'); dot(-1, -1, 3, 3, p.stuck && p.ttl % 6 < 3 ? '#ffffff' : '#ff5a3c'); break;
      case P.DISC: for (let j = -4; j <= 4; j++) { const w = Math.round(Math.sqrt(18 - j * j)); dot(-w, j, w * 2 + 1, 1, Math.abs(j) > 3 ? OUT : '#cfd6e4'); } for (let i = 0; i < 6; i++) { const a = this.frame * 0.7 + i * 1.047; dot(Math.round(Math.cos(a) * 5), Math.round(Math.sin(a) * 5), 1, 1, '#ffffff'); } dot(-1, -1, 3, 3, OUT); break;
      case P.GUIDED: this.line(p.x - dx * 6, p.y - dy * 6, p.x + dx * 5, p.y + dy * 5, 5, OUT); this.line(p.x - dx * 5, p.y - dy * 5, p.x + dx * 4, p.y + dy * 4, 3, '#cfd6e4'); this.line(p.x + dx * 2, p.y + dy * 2, p.x + dx * 4, p.y + dy * 4, 3, '#4cc3e6'); break;
      case P.MICRO: this.line(p.x - dx * 3, p.y - dy * 3, p.x + dx * 2, p.y + dy * 2, 3, OUT); this.line(p.x - dx * 2, p.y - dy * 2, p.x + dx, p.y + dy, 1, '#ffffff'); break;
      case P.CLUSTER: dot(-3, -3, 7, 7, OUT); dot(-2, -2, 5, 5, '#c23a2e'); dot(-2, 0, 5, 1, '#f2b632'); break;
      case P.BOMBLET: dot(-2, -2, 4, 4, OUT); dot(-1, -1, 2, 2, '#ff7a5c'); break;
      case P.MOLOTOV: this.line(p.x - 2, p.y + 1, p.x + 2, p.y - 2, 4, OUT); dot(-1, -1, 2, 3, '#62a354'); dot(1, -4, 2, 2, '#ffc53d'); break;
      case P.DYNAMITE: dot(-3, -4, 6, 8, OUT); dot(-2, -3, 4, 6, '#c23a2e'); dot(-2, -1, 4, 1, '#ffe48a'); if (this.frame % 6 < 3) dot(0, -6, 2, 2, '#ffffff'); break;
      case P.NAPALM: dot(-2, -5, 5, 10, OUT); dot(-1, -4, 3, 8, '#e2702a'); dot(-1, -1, 3, 1, '#ffe48a'); break;
      case P.GRENADE: case P.LAUNCHED: dot(-2, -2, 5, 5, OUT); dot(-1, -1, 3, 3, p.type === P.GRENADE && p.ttl < 40 && p.ttl % 8 < 4 ? '#ff5a3c' : '#62a354'); break;
      case P.ROCKET: this.line(p.x - dx * 5, p.y - dy * 5, p.x + dx * 3, p.y + dy * 3, 4, OUT); this.line(p.x - dx * 4, p.y - dy * 4, p.x + dx, p.y + dy, 2, '#cfd6e4'); this.line(p.x + dx, p.y + dy, p.x + dx * 3, p.y + dy * 3, 2, '#c23a2e'); break;
      case P.SHELL: dot(-3, -3, 6, 6, OUT); dot(-2, -2, 4, 4, '#7a8299'); dot(-2, -2, 2, 2, '#cfd6e4'); break;
      case P.PIERCE: this.line(p.x - dx * 6, p.y - dy * 6, p.x + dx * 5, p.y + dy * 5, 4, OUT); this.line(p.x - dx * 5, p.y - dy * 5, p.x, p.y, 2, '#e2702a'); this.line(p.x, p.y, p.x + dx * 5, p.y + dy * 5, 2, '#ffffff'); break;
      case P.C4: dot(-3, -2, 7, 5, OUT); dot(-2, -1, 5, 3, '#a3682f'); if (this.frame % 40 < 20) dot(0, 0, 1, 1, '#ff5a3c'); break;
      case P.MINE: dot(-4, -2, 8, 4, OUT); dot(-3, -1, 6, 2, '#7a8299'); if (this.frame % 60 < 12) dot(-1, -3, 2, 1, '#ff5a3c'); break;
      case P.BOMB: dot(-2, -5, 5, 10, OUT); dot(-1, -4, 3, 8, '#474b5e'); dot(-1, 2, 3, 2, '#c23a2e'); break;
      case P.NUKE: dot(-6, -18, 13, 30, OUT); dot(-5, -17, 11, 24, '#f2b632'); dot(-5, -9, 11, 4, OUT); dot(-5, 7, 11, 4, '#c23a2e'); break;
      case P.METEOR: dot(-4, -4, 8, 8, '#ffc53d'); dot(-3, -3, 6, 6, '#5b2a35'); break;
      case P.HOLE: { const r = p.mode ? Math.min(20, 4 + (170 - p.ttl) * 0.2) : 3; for (let j = -r; j <= r; j++) { const w = Math.round(Math.sqrt(r * r - j * j)); dot(-w - 1, j, w * 2 + 2, 1, '#8a4fd0'); dot(-w, j, w * 2, 1, '#0b0713'); } if (p.mode) { this.ring(p.x, p.y, r + 4 + (this.frame % 6), '#d8b2ff'); } break; }
    }
  }
  /** Retrato para el HUD: silueta con las extremidades que quedan. */
  portrait(g: CanvasRenderingContext2D, u: Unit): void {
    g.clearRect(0, 0, 18, 26);
    const has = (l: number): string => (u.alive && u.limbs & l ? TEAM[u.team].main : '#5c1717');
    const b = (x: number, y: number, w: number, h: number, c: string): void => { g.fillStyle = c; g.fillRect(x, y, w, h); };
    b(6, 1, 6, 6, u.alive ? '#e0a67a' : '#5c1717'); if (u.helmet) b(5, 0, 8, 3, '#62a354');
    b(6, 8, 6, 8, u.armor > 0 ? '#62a354' : has(LIMB.TORSO)); b(3, 8, 2, 8, has(LIMB.ARM_L)); b(13, 8, 2, 8, has(LIMB.ARM_R)); b(6, 17, 2, 8, has(LIMB.LEG_L)); b(10, 17, 2, 8, has(LIMB.LEG_R));
  }
}
