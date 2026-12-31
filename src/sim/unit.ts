import { ALL_LIMBS, LIMB, type Body } from './body.ts';
import { cos, sin } from './math.ts';
import type { BotBrain } from './bots.ts';

export const BTN = { LEFT: 1, RIGHT: 2, JUMP: 4, DOWN: 8, FIRE: 16, DIG: 32, RELOAD: 64, GRENADE: 128, DETONATE: 256, RAGDOLL: 512, USE: 1024 } as const;
/** Órdenes puntuales: comprar = 1000 + arma, seleccionar = 2000 + ranura. */
export const CMD_BUY = 1000, CMD_SELECT = 2000;
/** Construir y mandar a los bots viajan con su posición dentro de la orden (ver encodeBuild y encodeOrder). */
export const CMD_BUILD = 10000, CMD_ORDER = 20000000, CMD_MAX = CMD_ORDER + 33554431;
export interface Input { b: number; x: number; y: number; c?: number[] }
/** rl: ticks que faltan para recargar. Un arma enfundada sigue recargando a media velocidad. */
export interface Item { id: number; ammo: number; rl: number; /** Munición de reserva; solo la llevan las armas especiales (Weapon.stock). */ res?: number }
/** Escala del personaje respecto a los 20 px del diseño original. */
const K = 1.15;
/** Caja del soldado: UNIT_W columnas desde x - HALF_W y UNIT_H filas sobre los pies. */
export const HALF_W = 4, UNIT_W = 9, UNIT_H = 23, MAX_HP = 100;
/** Alturas sobre los pies: centro del cuerpo, origen de la puntería y boca del arma. */
export const MID = 11.5, EYE = 16, GUN = 17;
export const PACK_HP = 45;

export class Unit {
  readonly id: number; readonly team: 0 | 1; readonly name: string;
  bot: boolean; readonly skill: number; readonly merc: boolean;
  x = 0; y = 0; vx = 0; vy = 0;
  hp = MAX_HP; armor = 0; helmet = false;
  limbs: number = ALL_LIMBS; readonly limbHp = [60, 42, 42, 48, 48];
  /** Vida de la mochila cohete; 0 si no tiene. */
  pack = 0; fuel = 0; fuelLevel = 0; fuelWait = 0; jet = false;
  /** Agarrado a una escalera de mano. */
  climb = false; leapT = 0;
  ground = false; dropT = 0; jumpHeld = false; facing: number; phase = 0;
  aim = 0; ax = 0; ay = 0;
  inv: Item[]; cur = 1; prev = 0; cd = 0; digCd = 0; fireHeld = false; swing = 0;
  /** Máquina que maneja (índice en Sim.modules) o -1. */
  seat = -1; seatT = 0; useHeld = false; buildCd = 0;
  /** Ticks volando como bala humana; 0 si no vuela. */
  fly = 0;
  gold = 300; kills = 0; deaths = 0; demolition = 0;
  bleed = 0; burn = 0; burnBy = -1; stagger = 0; immune = 0; protect = 0;
  lastHitBy = -1; lastHitT = -9999; lastHitW = 0; seenT = -9999;
  alive = true; respawn = 0; body: Body | null = null; downT = 0;
  brain: BotBrain | null = null;

  constructor(id: number, team: 0 | 1, name: string, bot: boolean, skill: number, merc: boolean) {
    this.id = id; this.team = team; this.name = name; this.bot = bot; this.skill = skill; this.merc = merc;
    this.facing = team === 0 ? 1 : -1;
    this.inv = [{ id: 0, ammo: 0, rl: 0 }, { id: 2, ammo: 12, rl: 0 }];
  }
  get reload(): number { return this.inv[this.cur]!.rl; }
  get maxFuel(): number { return this.pack > 0 ? 80 + this.fuelLevel * 30 : 0; }
  arms(): number { return +!!(this.limbs & LIMB.ARM_L) + +!!(this.limbs & LIMB.ARM_R); }
  legs(): number { return +!!(this.limbs & LIMB.LEG_L) + +!!(this.limbs & LIMB.LEG_R); }
  owns(id: number): Item | undefined { return this.inv.find((i) => i.id === id); }
}

/** Postura animada del jugador en pie: 11 puntos (ver body.ts). La comparten física y dibujo. */
export function pose(u: Unit, px: Float64Array, py: Float64Array): void {
  const f = u.facing, run = Math.abs(u.vx) > 0.25 && u.ground, one = u.legs() < 2;
  const bob = run ? Math.abs(sin(u.phase)) * 1.4 : 0;
  const hy = u.y - 10 * K - bob + (one ? 1.5 : 0), lean = u.climb ? 0 : u.vx * 0.7;
  px[2] = u.x; py[2] = hy;
  px[1] = u.x + lean; py[1] = hy - 7 * K;
  px[0] = u.x + lean * 1.3 + f * 0.5; py[0] = hy - 11 * K;
  for (let k = 0; k < 2; k++) {
    const knee = 7 + k * 2, foot = knee + 1, ph = u.phase + k * 3.141592653589793;
    let fx = 0, fy = 0;
    if (u.climb) { fx = k ? -2.5 : 2.5; fy = -2 - 2.5 * sin(ph); } else if (!u.ground) { fx = k ? -3 * f : 1.5 * f; fy = k ? -2 : -1; } else if (run) { fx = sin(ph) * 5 * f; fy = -Math.max(0, cos(ph)) * 3; } else fx = k ? -2 : 2;
    px[foot] = u.x + fx * K; py[foot] = u.y - 0.5 + fy * K;
    px[knee] = u.x + (fx * 0.5 + f * 1.2) * K; py[knee] = (hy + py[foot]!) / 2;
  }
  const sw = u.swing > 0 ? sin(u.swing * 0.5) * 0.9 * f : 0;
  const c = cos(u.aim + sw) * K, s = sin(u.aim + sw) * K, sx = px[1]!, sy = py[1]! + 1.5 * K;
  px[6] = sx + c * 7; py[6] = sy + s * 7; px[5] = sx + c * 3 - s * f; py[5] = sy + s * 3 + 2 * K;
  px[4] = sx + c * 5.5; py[4] = sy + s * 5.5 + K; px[3] = sx + c * 1.5 - f * K; py[3] = sy + s * 1.5 + 3 * K;
  if (u.climb) { px[4] = u.x - 3 * f; py[4] = py[1]! - 4 + 2.5 * sin(u.phase); px[3] = (px[1]! + px[4]!) / 2 - 2 * f; py[3] = (py[1]! + py[4]!) / 2 + 1; } // un brazo agarra el peldaño
}
