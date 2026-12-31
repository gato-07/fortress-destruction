import { ALL_LIMBS, LIMB, type Body } from './body.ts';
import { newBrain, runOrder, think } from './bots.ts';
import { nearSeat, runBuild, stepFly, stepSeat } from './build.ts';
import {
  consume, detonateC4, dig, fire, hurt, hurtModule, kill, orbital, outline, ragdoll, sees, spawnProj, startReload, stepChunks, stepProjectiles,
  type Chunk, type Projectile, type Src,
} from './combat.ts';
import { FORT_W, MACHINE_SIZE, type Decor, type ModuleType, type Shaft } from './fortress.ts';
import { LOOSE, M } from './materials.ts';
import { atan2, clamp, cos, len, Rng, sign, sin } from './math.ts';
import type { BlastResult, Terrain } from './terrain.ts';
import { BTN, CMD_BUILD, CMD_BUY, CMD_ORDER, CMD_SELECT, EYE, GUN, HALF_W, MAX_HP, MID, PACK_HP, Unit, UNIT_H, UNIT_W, type Input } from './unit.ts';
import { AMMO_PRICE, fill, MAX_MERCS, newItem, P, W, WEAPONS } from './weapons.ts';
import { stepVehicle, VEHICLE } from './vehicles.ts';
import { buildWorld } from './world.ts';

export interface PlayerSetup { name: string; team: 0 | 1; bot: boolean; skill: number }
export interface MatchConfig { seed: number; biome: number; forts: [number, number]; players: PlayerSetup[]; startGold?: number }
/** Suceso para sonido, partículas y avisos. No influye en la simulación. */
export interface GameEvent { t: string; x: number; y: number; a: number; b: number; c: number }
export interface Module { type: ModuleType; team: 0 | 1; x: number; y: number; w: number; h: number; hp: number; max: number; vy: number; aim: number; cd: number; hitT: number; /** La levantó un jugador. */ built: boolean; /** Desmontada: no deja restos. */ gone: boolean; heat: number; /** Solo vehículos: velocidad, mando del piloto, lado al que mira y munición. */ vx: number; ix: number; iy: number; face: number; ammo: number; cd2: number; /** Quién lo construyó, o -1. */ owner: number }
export interface Crate { x: number; y: number; open: boolean; ttl: number }
export interface Strike { type: number; x: number; t: number; n: number; src: Src }

const SIZE: Partial<Record<ModuleType, [number, number, number]>> = {
  nucleo: [26, 30, 3380], generador: [16, 20, 680], boveda: [22, 18, 780], cuartel: [20, 16, 650], torreta: [16, 14, 440], ...MACHINE_SIZE,
};
export const MODULE_NAME: Record<ModuleType, string> = { nucleo: 'Núcleo', generador: 'Generador', boveda: 'Bóveda', cuartel: 'Cuartel', torreta: 'Torreta', canon: 'Cañón', mortero_fijo: 'Mortero', ametralladora: 'Ametralladora', autotorreta: 'Torreta automática', extractor: 'Extractor', trampolin: 'Trampolín', helicoptero: 'Helicóptero', zepelin: 'Zepelín', topo: 'Topo mecánico' };
export function newModule(type: ModuleType, team: 0 | 1, x: number, y: number, w: number, h: number, hp: number, built: boolean): Module {
  return { type, team, x, y, w, h, hp, max: hp, vy: 0, aim: team === 0 ? 0 : 3.14159, cd: 0, hitT: -999, built, gone: false, heat: 0, vx: 0, ix: 0, iy: 0, face: team === 0 ? 1 : -1, ammo: VEHICLE[type]?.ammo ?? 0, cd2: 0, owner: -1 };
}
export const G = 0.28;
export const SUDDEN_DEATH = 60 * 60 * 8;
const MERC_NAMES = ['Bruno', 'Greta', 'Tuerca', 'Mella', 'Rufo', 'Zarza'];

export class Sim {
  readonly cfg: MatchConfig;
  readonly rng: Rng;
  readonly terrain: Terrain;
  readonly spawns: [[number, number], [number, number]];
  readonly gates: [number, number];
  /** Adornos en coordenadas del mundo; solo los usa el cliente. */
  readonly decor: Decor[];
  /** Escaleras de mano con las que nace el mapa; los bots las buscan para cambiar de piso. */
  readonly ladders: readonly Shaft[];
  tick = 0;
  units: Unit[] = [];
  modules: Module[] = [];
  projs: Projectile[] = [];
  chunks: Chunk[] = [];
  bodies: Body[] = [];
  crates: Crate[] = [];
  strikes: Strike[] = [];
  events: GameEvent[] = [];
  /** null mientras se juega; 0/1 ganador; -1 empate. */
  winner: number | null = null;
  teamKills: [number, number] = [0, 0];
  private ids = 1;

  constructor(cfg: MatchConfig) {
    this.cfg = cfg; this.rng = new Rng(cfg.seed);
    const { terrain, plans, ladders } = buildWorld(cfg.seed, cfg.forts);
    this.terrain = terrain; this.ladders = ladders;
    const wx = (team: number, x: number): number => (team === 0 ? x : terrain.w - x);
    this.spawns = [[wx(0, plans[0].spawn[0]), terrain.ground + plans[0].spawn[1]], [wx(1, plans[1].spawn[0]), terrain.ground + plans[1].spawn[1]]];
    this.decor = ([0, 1] as const).flatMap((team) => plans[team].decor.map((d) => ({ ...d, x: wx(team, d.x), y: terrain.ground + d.y })));
    this.gates = [wx(0, plans[0].gateX), wx(1, plans[1].gateX)];
    for (const team of [0, 1] as const) for (const m of plans[team].modules) {
      const [w, h, hp] = SIZE[m.type]!;
      this.modules.push(newModule(m.type, team, wx(team, m.x), terrain.ground + m.y, w, h, hp, false));
    }
    for (const p of cfg.players) this.addUnit(p.name, p.team, p.bot, p.skill, false);
    terrain.updateSupport();
  }

  newId(): number { return this.ids++; }
  emit(t: string, x: number, y: number, a = 0, b = 0, c = 0): void { this.events.push({ t, x, y, a, b, c }); }

  addUnit(name: string, team: 0 | 1, bot: boolean, skill: number, merc: boolean): Unit {
    const u = new Unit(this.units.length, team, name, bot, skill, merc);
    u.gold = this.cfg.startGold ?? 300;
    if (bot) u.brain = newBrain(this, u);
    this.units.push(u);
    this.place(u);
    return u;
  }
  /** Un jugador online que se va pasa a control de la máquina. */
  makeBot(id: number): void { const u = this.units[id]; if (u && !u.bot) { u.bot = true; u.brain = newBrain(this, u); } }

  // ───────────── Consultas ─────────────
  moduleAlive(team: number, type: ModuleType): boolean { return this.modules.some((m) => m.team === team && m.type === type && m.hp > 0); }
  core(team: number): Module { return this.modules.find((m) => m.team === team && m.type === 'nucleo')!; }
  generators(team: number): number { return this.modules.filter((m) => m.team === team && m.type === 'generador' && m.hp > 0).length; }
  /** Fracción de daño que atraviesa el escudo del núcleo. */
  shieldFactor(team: number): number { return this.tick > SUDDEN_DEATH ? 1 : [1, 0.5, 0.2][this.generators(team)]!; }
  inFort(u: Unit): boolean { return u.team === 0 ? u.x < FORT_W : u.x > this.terrain.w - FORT_W; }
  canShop(u: Unit): boolean { return !u.alive || this.inFort(u); }
  occupied(x: number, y: number): boolean {
    return this.units.some((u) => u.alive && Math.abs(x + 0.5 - u.x) < HALF_W + 1.5 && y >= u.y - UNIT_H - 1 && y < u.y) || this.moduleCovers(x, y);
  }
  moduleCovers(x: number, y: number): boolean { return this.modules.some((m) => m.hp > 0 && Math.abs(x - m.x) < m.w / 2 && y < m.y && y >= m.y - m.h); }
  boxFree(x: number, y: number, team: number): boolean {
    const x0 = Math.floor(x) - HALF_W, y1 = Math.floor(y);
    for (let j = y1 - UNIT_H; j < y1; j++) for (let i = x0; i < x0 + UNIT_W; i++) if (this.terrain.solidUnit(i, j, team)) return false;
    return true;
  }

  // ───────────── Economía ─────────────
  addGold(id: number, n: number): void { const u = this.units[id]; if (u) u.gold += n; }
  reward(id: number, n: number, x: number, y: number): void { if (id < 0) return; this.addGold(id, n); this.emit('gold', x, y, n, id); }
  rewardBlast(src: Src, r: BlastResult): void {
    if (src.owner < 0 || !r.cells) return;
    const enemy = r.fort[1 - src.team]!;
    this.addGold(src.owner, r.gold * 0.8 + enemy * 0.04);
    this.units[src.owner]!.demolition += enemy * 0.25;
    if (r.gold > 4) { const u = this.units[src.owner]!; this.emit('gold', u.x, u.y - 26, Math.round(r.gold * 0.8), src.owner); }
  }
  scoreKill(victimTeam: number): void { this.teamKills[1 - victimTeam]!++; }

  /** Las armas especiales no se pierden: una vez compradas, la tienda solo vende su munición. */
  priceOf(u: Unit, id: number): number {
    const w = WEAPONS[id]!;
    return id === W.PROPULSOR ? 400 + u.fuelLevel * 250 : w.stock && u.owns(id) ? Math.round((w.price * AMMO_PRICE) / 10) * 10 : w.price;
  }
  /** Motivo por el que no se puede comprar, o '' si se puede. */
  denyBuy(u: Unit, id: number): string {
    const w = WEAPONS[id];
    if (!w) return 'No existe';
    if (!this.canShop(u)) return 'Vuelve a tu fortaleza';
    const own = u.owns(id);
    if (own && w.stock && own.ammo >= w.mag && own.res! >= w.stock) return 'Munición llena';
    if (own && w.pack && own.ammo + w.pack > w.pack * (w.kind === 'strike' ? 1 : 3)) return 'No puedes llevar más';
    if (own && !w.pack && !w.stock) return 'Ya la tienes';
    if (id === W.MOCHILA && u.pack > 0) return 'Ya la llevas';
    if (id === W.PROPULSOR && u.pack <= 0) return 'Necesitas la mochila';
    if (id === W.PROPULSOR && u.fuelLevel >= 3) return 'Nivel máximo';
    if (id === W.CHALECO && u.armor >= 60) return 'Ya lo llevas';
    if (id === W.CASCO && u.helmet) return 'Ya lo llevas';
    if ((id === W.BOTIQUIN || id === W.CASCO || id === W.CHALECO) && !u.alive) return 'Estás muerto';
    if (id === W.BOTIQUIN && u.hp >= MAX_HP && u.limbs === ALL_LIMBS) return 'Estás entero';
    if (id === W.MERCENARIO && this.units.filter((q) => q.merc && q.team === u.team).length >= MAX_MERCS) return 'Máximo alcanzado';
    if (id === W.TORRETAS && !this.modules.some((m) => m.team === u.team && m.type === 'torreta' && m.hp < m.max)) return 'Están intactas';
    if (u.gold < this.priceOf(u, id)) return 'Falta oro';
    return '';
  }
  buy(u: Unit, id: number): boolean {
    if (this.denyBuy(u, id)) return false;
    const w = WEAPONS[id]!;
    u.gold -= this.priceOf(u, id);
    if (id === W.BOTIQUIN) this.heal(u);
    else if (id === W.MOCHILA) { u.pack = PACK_HP; u.fuel = u.maxFuel; if (u.body) u.body.pack = true; } else if (id === W.CHALECO) u.armor = 60;
    else if (id === W.CASCO) { u.helmet = true; if (u.body) u.body.helmet = true; } else if (id === W.PROPULSOR) u.fuelLevel++;
    else if (id === W.MERCENARIO) this.addUnit(MERC_NAMES[this.units.length % MERC_NAMES.length]!, u.team, true, 1, true);
    else if (id === W.TORRETAS) { for (const m of this.modules) if (m.team === u.team && m.type === 'torreta') { m.hp = m.max; this.emit('repair', m.x, m.y - 7); } } else {
      const it = u.owns(id);
      if (it && w.stock) { it.ammo = w.mag; it.res = w.stock; it.rl = 0; } else if (it) it.ammo += w.pack;
      else {
        u.inv.push(newItem(id));
        if (!w.pack || u.inv.length <= 3) this.select(u, u.inv.length - 1);
      }
    }
    this.emit('buy', u.x, u.y, id, u.id);
    return true;
  }
  private heal(u: Unit): void {
    u.hp = MAX_HP; u.limbs = ALL_LIMBS; u.limbHp.splice(0, 5, 60, 42, 42, 48, 48); u.bleed = 0; u.burn = 0;
    if (u.body) u.body.mask = ALL_LIMBS;
  }
  select(u: Unit, i: number): void {
    if (i === u.cur || i < 0 || i >= u.inv.length) return;
    u.prev = u.cur; u.cur = i; u.cd = Math.max(u.cd, 8);
  }

  // ───────────── Bucle ─────────────
  step(inputs: readonly (Input | null | undefined)[]): void {
    this.events = [];
    this.tick++;
    if (this.winner === null) {
      for (let i = 0; i < this.units.length; i++) {
        const u = this.units[i]!;
        this.stepUnit(u, u.bot ? think(this, u) : inputs[i] ?? { b: 0, x: u.ax, y: u.ay });
      }
      this.stepWorldEvents();
    } else for (const u of this.units) this.stepUnit(u, { b: 0, x: u.ax, y: u.ay });
    stepProjectiles(this);
    stepChunks(this);
    this.stepBodies();
    this.stepModules();
    this.terrain.stepLoose(this.tick);
    if (this.terrain.supportDirty && this.tick % 10 === 0) this.collapse();
    if (this.winner === null) this.checkWin();
  }

  private collapse(): void {
    const pieces = this.terrain.updateSupport();
    let n = 0, sx = 0, sy = 0;
    for (const p of pieces) {
      n += p.n; sx += (p.x + p.w / 2) * p.n; sy += (p.y + p.h / 2) * p.n;
      if (p.n < 6 || this.chunks.length > 420) continue;
      const team = p.x < this.terrain.w / 2 ? 1 : 0;
      this.chunks.push({
        id: this.newId(), x: p.x + p.w / 2, y: p.y + p.h / 2, vx: this.rng.range(-0.25, 0.25), vy: 0, a: 0, va: this.rng.range(-0.012, 0.012),
        w: p.w, h: p.h, cells: p.cells, n: p.n, pts: outline(p.w, p.h, p.cells), hits: 0, dead: false, hurt: [], age: 0,
        src: { owner: -1, team, w: -1, sever: 1.6 },
      });
    }
    if (n > 40) this.emit('collapse', sx / n, sy / n, n);
  }

  private stepUnit(u: Unit, inp: Input): void {
    for (const c of inp.c ?? []) {
      if (c >= CMD_ORDER) runOrder(this, u, c);
      else if (c >= CMD_BUILD) runBuild(this, u, c);
      else if (c >= CMD_SELECT) this.select(u, c - CMD_SELECT);
      else if (c >= CMD_BUY) this.buy(u, c - CMD_BUY);
    }
    u.gold += (4 + (this.moduleAlive(u.team, 'boveda') ? 3 : 0)) / 60;
    if (!u.alive) { if (--u.respawn <= 0 && this.winner === null) this.place(u); return; }
    if (u.cd > 0) u.cd--; if (u.digCd > 0) u.digCd--; if (u.swing > 0) u.swing--;
    if (u.immune > 0) u.immune--; if (u.protect > 0) u.protect--; if (u.dropT > 0) u.dropT--; if (u.buildCd > 0) u.buildCd--; if (u.leapT > 0) u.leapT--;
    u.stagger = Math.max(0, u.stagger - 0.35);
    for (let i = 0; i < u.inv.length; i++) {
      const it = u.inv[i]!;
      if (it.rl <= 0 || (i !== u.cur && this.tick & 1)) continue;
      if (--it.rl === 0) { fill(it); if (i === u.cur) this.emit('reload', u.x, u.y, 0, u.id); }
    }
    const self: Src = { owner: u.burnBy, team: 1 - u.team, w: W.LLAMAS, sever: 0.2 };
    if (u.burn > 0) { u.burn--; if (u.burn % 12 === 0) hurt(this, u, 2.5, 0, 0, LIMB.TORSO, self); }
    if (u.alive && u.bleed > 0) { u.bleed--; if (u.bleed % 30 === 0) { u.hp -= 1.2; if (u.hp <= 0) kill(this, u, 0, 0, LIMB.TORSO, 1, { owner: -1, team: -1, w: -1, sever: 0 }); } }
    if (!u.alive) return;
    u.ax = inp.x; u.ay = inp.y;
    if (u.body) this.stepDowned(u, inp); else if (u.fly) stepFly(this, u, inp); else if (u.seat >= 0) stepSeat(this, u, inp); else this.stepStanding(u, inp);
    if (u.alive && u.y > this.terrain.h + 20) kill(this, u, 0, 0, 0, 100, { owner: -1, team: -1, w: -1, sever: 0 });
  }

  private stepDowned(u: Unit, inp: Input): void {
    const b = u.body!;
    b.step(this.terrain, G);
    u.x = clamp(b.x[2]!, 5, this.terrain.w - 5); u.y = b.y[2]! + 7;
    u.vx = b.x[2]! - b.ox[2]!; u.vy = b.y[2]! - b.oy[2]!;
    if (inp.b & BTN.RAGDOLL) u.downT = Math.max(u.downT, 12);
    if (--u.downT > 0 || (b.speed(2) > 1.6 && u.downT > -60)) return;
    for (let r = 0; r <= 24; r += 2) for (const dx of r ? [0, r, -r] : [0]) for (const dy of [-r, r / 2]) {
      const x = u.x + dx, y = Math.floor(u.y) + 4 + dy;
      if (x < 5 || x > this.terrain.w - 5 || !this.boxFree(x, y, u.team)) continue;
      u.x = x; u.y = y; u.body = null; u.immune = 50; u.vx *= 0.5; u.vy = Math.min(0, u.vy); u.downT = 0;
      return;
    }
    // Sin sitio para levantarse: escarba hasta hacerse hueco.
    if (this.tick % 20 === 0) this.terrain.blast(u.x, u.y - 9, 14, 45, 0, false, u.team);
  }

  private stepStanding(u: Unit, inp: Input): void {
    const b = inp.b;
    if (!this.boxFree(u.x, u.y, u.team)) this.unstick(u);
    u.aim = atan2(u.ay - (u.y - EYE), u.ax - u.x);
    if (Math.abs(u.ax - u.x) > 1) u.facing = u.ax > u.x ? 1 : -1;
    const dir = (b & BTN.RIGHT ? 1 : 0) - (b & BTN.LEFT ? 1 : 0);
    const held = WEAPONS[u.inv[u.cur]!.id]!;
    const top = 1.9 * (u.legs() < 2 ? 0.55 : 1) * (held.id === W.MINIGUN ? 0.7 : 1) * (b & BTN.DIG && u.ground ? (u.owns(W.TALADRO) ? 0.4 : 0.24) : 1); // cavar frena, para no salirse del túnel
    const acc = u.ground ? 0.32 : 0.16;
    if (dir) { if (u.vx * dir < top) u.vx = dir > 0 ? Math.min(top, u.vx + acc) : Math.max(-top, u.vx - acc); }
    if (!dir || Math.abs(u.vx) > top) u.vx *= u.ground ? 0.78 : 0.985;
    if (this.climbing(u, b, dir)) { this.act(u, b); return; }
    // Salto y mochila cohete: mantener pulsado en el aire.
    const jump = !!(b & BTN.JUMP);
    u.jet = false;
    if (jump && !u.jumpHeld && u.ground) { u.vy = -4.7 * (u.legs() < 2 ? 0.75 : 1); u.ground = false; this.emit('jump', u.x, u.y); } else if (jump && !u.ground && u.vy > -2.3 && u.fuel > 0) {
      u.vy = Math.max(-2.5, u.vy - 0.52); u.fuel--; u.fuelWait = 25; u.jet = true;
    }
    u.jumpHeld = jump;
    if (u.fuelWait > 0) u.fuelWait--; else if (u.fuel < u.maxFuel) u.fuel = Math.min(u.maxFuel, u.fuel + (u.ground ? 1.2 : 0.25));
    if (b & BTN.DOWN) u.dropT = 10;
    u.vy = Math.min(u.vy + G, 8);
    this.move(u);
    if (u.ground) u.phase += Math.abs(u.vx) * 0.17;
    this.act(u, b);
  }
  /** Todo lo que se hace con las manos. */
  private act(u: Unit, b: number): void {
    const held = WEAPONS[u.inv[u.cur]!.id]!;
    if (b & BTN.RAGDOLL) { ragdoll(this, u, 40, u.vx * 0.3, -0.5); return; }
    // Acciones.
    const use = !!(b & BTN.USE);
    if (use && !u.useHeld && !u.climb) { const i = nearSeat(this, u); if (i >= 0) { u.seat = i; u.seatT = 0; u.useHeld = true; u.fireHeld = true; this.emit('reload', u.x, u.y, 0, u.id); return; } }
    u.useHeld = use;
    if (b & BTN.DIG) dig(this, u);
    else if (b & BTN.FIRE && (held.auto || !u.fireHeld)) fire(this, u);
    u.fireHeld = !!(b & BTN.FIRE);
    if (b & BTN.RELOAD) startReload(u);
    if (b & BTN.DETONATE) detonateC4(this, u);
    if (b & BTN.GRENADE && u.cd <= 0 && u.owns(W.GRANADA)) {
      const w = WEAPONS[W.GRANADA]!, l = len(u.ax - u.x, u.ay - u.y + EYE) + 0.01, src: Src = { owner: u.id, team: u.team, w: w.id, sever: w.sever };
      spawnProj(this, P.GRENADE, u.x, u.y - GUN, ((u.ax - u.x) / l) * w.speed + u.vx * 0.3, ((u.ay - u.y + EYE) / l) * w.speed - 0.6, src, w.id);
      this.emit('shot', u.x, u.y - GUN, w.id, u.id, u.aim);
      u.cd = 30; consume(u, W.GRANADA);
    }
  }

  /** ¿Toca una escalera de mano? Ya agarrado, también vale la trampilla que la cubre. */
  private onLadder(u: Unit): boolean {
    for (const dy of [1, 4, 8, 12]) for (const dx of [-3, 0, 3]) {
      const m = this.terrain.get(u.x + dx, u.y - dy);
      if (m === M.LADDER || (u.climb && m === M.PLATFORM)) return true;
    }
    return false;
  }
  /** Trepar: W sube, S baja, quieto se queda agarrado y una dirección más salto se suelta. */
  private climbing(u: Unit, b: number, dir: number): boolean {
    const jump = !!(b & BTN.JUMP), down = !!(b & BTN.DOWN), on = u.leapT === 0 && this.onLadder(u);
    if (u.climb && !on) { u.climb = false; u.vy = jump ? -1.4 : 0; u.jumpHeld = jump; return false; }
    if (!u.climb) {
      if (!on || !((jump && !(dir && (u.ground || u.jumpHeld))) || (down && (!u.ground || this.terrain.get(u.x, u.y + 5) === M.LADDER)))) return false;
      u.climb = true; u.jumpHeld = true;
    }
    u.jet = false;
    if (dir && jump && !u.jumpHeld) { u.climb = false; u.leapT = 16; u.vy = -3.8; u.vx = dir * 1.9; u.jumpHeld = true; this.emit('jump', u.x, u.y); return false; }
    u.jumpHeld = jump;
    if (u.fuel < u.maxFuel) u.fuel = Math.min(u.maxFuel, u.fuel + 1.2);
    if (down) u.dropT = 10;
    u.vx = dir * 0.9; u.vy = jump ? -1.7 : down ? 1.9 : 0; u.phase += Math.abs(u.vy) * 0.13;
    this.move(u);
    if (u.ground && !jump) u.climb = false;
    return true;
  }

  private unstick(u: Unit): void {
    const t = this.terrain, x0 = Math.floor(u.x) - HALF_W, y1 = Math.floor(u.y);
    for (let j = y1 - UNIT_H; j < y1; j++) for (let i = x0; i < x0 + UNIT_W; i++) if (LOOSE[t.get(i, j)]) t.set(i, j, M.AIR);
    for (let k = 0; k <= 14; k++) for (const [dx, dy] of [[0, -k], [k, 0], [-k, 0], [0, k]] as const) {
      if (this.boxFree(u.x + dx, u.y + dy, u.team)) { u.x += dx; u.y += dy; return; }
    }
  }

  private move(u: Unit): void {
    const t = this.terrain, was = u.ground;
    let rem = Math.abs(u.vx);
    const sx = sign(u.vx);
    while (rem > 0) {
      const d = Math.min(1, rem), nx = u.x + sx * d;
      rem -= d;
      if (nx < 5 || nx > t.w - 5) { u.vx = 0; break; }
      if (Math.floor(nx) === Math.floor(u.x) || this.boxFree(nx, u.y, u.team)) { u.x = nx; continue; }
      let ok = false;
      for (let s = 1; s <= 7; s++) if (this.boxFree(nx, u.y - s, u.team)) { u.x = nx; u.y -= s; ok = true; break; }
      if (!ok) { u.vx = 0; break; }
      u.vx *= 0.96;
    }
    u.ground = false;
    if (u.vy >= 0) {
      const target = u.y + u.vy;
      while (u.y < target) {
        const row = Math.floor(u.y);
        const next = Math.min(target, row + 1);
        if (next >= row + 1 && this.floorAt(u, row)) { u.y = row; u.ground = true; break; }
        u.y = next;
      }
      if (!u.ground && this.floorAt(u, Math.floor(u.y))) { u.y = Math.floor(u.y); u.ground = true; }
      // Pegarse a la pendiente al bajar corriendo.
      if (!u.ground && was && u.dropT === 0) for (let s = 1; s <= 4; s++) if (this.floorAt(u, Math.floor(u.y) + s)) { u.y = Math.floor(u.y) + s; u.ground = true; break; }
      if (u.ground) {
        if (u.vy > 7.4 && !this.modules.some((m) => m.type === 'trampolin' && m.hp > 0 && Math.abs(m.x - u.x) < 16 && Math.abs(m.y - u.y) < 10)) { this.emit('thud', u.x, u.y, 40); hurt(this, u, (u.vy - 7) * 9, u.vx * 0.5, -2.5, LIMB.LEG_L, { owner: -1, team: -1, w: -1, sever: 0.4 }); }
        u.vy = 0;
      }
    } else {
      let up = -u.vy;
      while (up > 0) {
        const d = Math.min(1, up), ny = u.y - d; up -= d;
        if (Math.floor(ny) !== Math.floor(u.y) && !this.boxFree(u.x, ny, u.team)) { u.vy = 0; break; }
        u.y = ny;
      }
    }
  }
  /** ¿Hay suelo en la fila `row` justo bajo los pies? */
  private floorAt(u: Unit, row: number): boolean {
    const t = this.terrain, x0 = Math.floor(u.x) - HALF_W;
    for (let x = x0; x < x0 + UNIT_W; x++) {
      if (t.solidUnit(x, row, u.team)) return true;
      if (u.dropT > 0) continue;
      const m = t.get(x, row), over = t.get(x, row - 1);
      if ((m === M.PLATFORM || m === M.LADDER) && over !== M.PLATFORM && over !== M.LADDER) return true; // el extremo de una escalera también se pisa
    }
    return false;
  }

  private place(u: Unit): void {
    const [sx, sy] = this.spawns[u.team], x = sx + this.rng.range(-26, 26);
    let y = sy;
    // Si el salón se ha derrumbado, buscar el primer hueco hacia arriba.
    while (y > 30 && !this.boxFree(x, y, u.team)) y -= 2;
    u.x = x; u.y = y; u.vx = 0; u.vy = 0; u.alive = true; u.body = null; u.helmet = false; u.armor = 0;
    this.heal(u);
    u.stagger = 0; u.immune = 0; u.protect = 120; u.climb = false; if (u.pack > 0) u.pack = PACK_HP; u.seat = -1; u.fly = 0; u.downT = 0; u.lastHitT = -9999; u.fuel = u.maxFuel;
    for (const it of u.inv) { const w = WEAPONS[it.id]!; it.rl = 0; if (w.mag) fill(it); }
    u.ax = x + (u.team ? -40 : 40); u.ay = y - EYE;
  }

  private stepBodies(): void {
    for (const b of this.bodies) { b.ttl--; b.step(this.terrain, G); }
    if (this.bodies.length > 70) this.bodies.splice(0, this.bodies.length - 70);
    this.bodies = this.bodies.filter((b) => b.ttl > 0);
  }

  private stepModules(): void {
    const t = this.terrain;
    this.modules.forEach((m, i) => {
      if (VEHICLE[m.type]) { if (m.hp > 0) stepVehicle(this, m, i); return; }
      const x0 = Math.floor(m.x - m.w / 2), row = (y: number): boolean => {
        for (let x = x0; x < x0 + m.w; x++) if (t.solid(x, y)) return true;
        return false;
      };
      if (!row(Math.floor(m.y))) {
        m.vy = Math.min(m.vy + G, 7);
        for (let k = 0; k < Math.ceil(m.vy); k++) { if (row(Math.floor(m.y))) break; m.y++; }
      } else if (m.vy > 0) {
        if (m.vy > 3 && m.hp > 0) {
          this.emit('thud', m.x, m.y, 200);
          hurtModule(this, i, m.max * Math.min(0.18, (m.vy - 2.5) * 0.04), { owner: -1, team: 1 - m.team, w: -1, sever: 0 });
        }
        m.vy = 0;
      }
      if (m.hp > 0) this.stepMachine(m);
    });
  }
  private stepMachine(m: Module): void {
    if (m.type === 'torreta' || m.type === 'autotorreta') { this.stepTurret(m, m.type === 'torreta'); return; }
    if (m.cd > 0) m.cd--;
    if (m.heat > 0) m.heat = Math.max(0, m.heat - 0.6);
    if (m.type === 'extractor' && this.tick % 60 === 0) {
      for (const u of this.units) if (u.team === m.team) u.gold += 2;
      this.emit('mine', m.x, m.y - 4, m.team);
    }
    if (m.type === 'trampolin') for (const u of this.units) if (u.alive && !u.body && !u.fly && u.ground && u.dropT === 0 && Math.abs(u.x - m.x) < 13 && Math.abs(u.y - m.y) < 8) {
      u.vy = -9; u.y -= 1; u.ground = false; u.jumpHeld = true; m.cd = 10; this.emit('boing', m.x, m.y - 6);
    }
  }
  private stepTurret(m: Module, big: boolean): void {
    if (m.cd > 0) m.cd--;
    const mx = m.x, my = m.y - 11;
    let best: Unit | null = null, bd = big ? 270 : 220;
    for (const u of this.units) {
      if (!u.alive || u.team === m.team || u.protect > 0) continue;
      const d = len(u.x - mx, u.y - MID - my);
      if (d < bd && sees(this, mx, my, u.x, u.y - MID, m.team)) { bd = d; best = u; }
    }
    if (!best) return;
    const lead = bd / 11, a = atan2(best.y - MID + (best.body ? 5 : best.vy * lead * 0.6) - my, best.x + best.vx * lead - mx);
    m.aim = a;
    if (m.cd > 0) return;
    m.cd = big ? (this.tick % 180 < 90 ? 9 : 30) : 14;
    const l = 11, e = a + this.rng.range(-0.07, 0.07), src: Src = { owner: -1, team: m.team, w: -1, sever: 0.8 };
    const p = spawnProj(this, P.BULLET, mx, my, 0, 0, src, W.SUBFUSIL);
    p.vx = cos(e) * l; p.vy = sin(e) * l; p.ttl = 30; p.dmg = big ? 7 : 6; p.x += p.vx; p.y += p.vy;
    this.emit('shot', p.x, p.y, W.FUSIL, -1, e);
  }

  private stepWorldEvents(): void {
    const t = this.terrain;
    for (const s of this.strikes) {
      if (--s.t > 0) continue;
      if (s.type === P.ORBITAL) { s.t = 3; s.n--; orbital(this, s); continue; }
      s.n--; s.t = 9;
      if (s.type === P.NUKE) spawnProj(this, P.NUKE, s.x, -160, 0, 3, s.src, W.NUCLEAR).ttl = 900;
      else { const x = s.x + this.rng.range(-75, 75); spawnProj(this, s.type, x, -60, s.src.team === 0 ? 0.6 : -0.6, 2, s.src, s.src.w).ttl = 900; }
    }
    this.strikes = this.strikes.filter((s) => s.n > 0);
    if (this.tick % 2100 === 600) { this.crates.push({ x: Math.floor(this.rng.range(t.w * 0.3, t.w * 0.7)), y: -10, open: false, ttl: 5400 }); this.emit('crate', this.crates[this.crates.length - 1]!.x, 0); }
    for (const c of this.crates) {
      c.ttl--;
      let land = false;
      for (let x = c.x - 6; x < c.x + 6; x++) if (t.solid(x, Math.floor(c.y))) land = true;
      if (!land) c.y += c.open ? 3 : 0.8; else c.open = true;
      const u = this.units.find((q) => q.alive && !q.body && Math.abs(q.x - c.x) < 12 && Math.abs(q.y - c.y) < 18);
      if (!u) continue;
      c.ttl = 0;
      const loot = [W.COHETES, W.GRANADERO, W.FUSIL, W.TALADRO, W.PERFORADOR, W.TESLA, W.SIERRAS, W.ENJAMBRE, W.LASER].filter((w) => !u.owns(w));
      if (loot.length && this.rng.chance(0.45)) { const w = this.rng.pick(loot); u.inv.push(newItem(w)); this.emit('loot', c.x, c.y, w, u.id); } else this.reward(u.id, 350, c.x, c.y - 16);
      this.emit('buy', c.x, c.y, 0, u.id);
    }
    this.crates = this.crates.filter((c) => c.ttl > 0);
    if (this.tick === SUDDEN_DEATH) this.emit('sudden', t.w / 2, 0);
    if (this.tick > SUDDEN_DEATH) {
      for (const team of [0, 1]) this.core(team).hp -= 0.39;
      if (this.tick % 50 === 0) spawnProj(this, P.METEOR, this.rng.range(60, t.w - 60), -80, this.rng.range(-1.5, 1.5), 4, { owner: -1, team: -1, w: -1, sever: 1.5 }, W.COHETES).ttl = 900;
    }
  }

  private checkWin(): void {
    const a = this.core(0).hp <= 0, b = this.core(1).hp <= 0;
    if (!a && !b) return;
    this.winner = a && b ? -1 : a ? 1 : 0;
    this.emit('win', 0, 0, this.winner);
  }

  /** Huella del estado para detectar desincronización online. */
  hash(): number {
    let h = 2166136261;
    const f = new Float64Array(1), q = new Uint32Array(f.buffer);
    const add = (v: number): void => { f[0] = v; h = Math.imul(h ^ q[0]!, 16777619); h = Math.imul(h ^ q[1]!, 16777619); };
    add(this.tick); add(this.rng.s); add(this.projs.length); add(this.chunks.length); add(this.bodies.length);
    for (const u of this.units) { add(u.x); add(u.y); add(u.hp); add(u.gold); add(u.pack); add(u.fuel); add(u.leapT); add(u.climb ? 1 : 0); for (const it of u.inv) { add(it.id); add(it.ammo); add(it.res ?? 0); } }
    for (const m of this.modules) { add(m.hp); add(m.x); add(m.y); add(m.vx); add(m.vy); add(m.ammo); }
    for (const u of this.units) if (u.brain) { add(u.brain.order); add(u.brain.ox); add(u.brain.oy); }
    const { mat } = this.terrain;
    for (let i = 0; i < mat.length; i += 3) h = Math.imul(h ^ mat[i]!, 16777619);
    return h >>> 0;
  }
}
