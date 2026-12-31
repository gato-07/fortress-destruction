import { ALL_LIMBS } from './body.ts';
import { B, encodeBuild, GRID, muzzle, nearSeat, SEAT_G, spot } from './build.ts';
import { PROJ_G, sees } from './combat.ts';
import { FORT_W } from './fortress.ts';
import { FORT, M } from './materials.ts';
import { atan2, clamp, cos, len, sign, sin } from './math.ts';
import type { Module, Sim } from './sim.ts';
import { BTN, CMD_BUY, CMD_ORDER, CMD_SELECT, EYE, HALF_W, MAX_HP, MID, UNIT_H, type Input, type Unit } from './unit.ts';
import { landed, VEHICLE } from './vehicles.ts';
import { loaded, P, W, WEAPONS } from './weapons.ts';

type Role = 'asalto' | 'zapador' | 'artillero' | 'defensa';
export interface BotBrain {
  role: Role; enemy: number; goal: number; stuck: number; /** Lo más cerca que ha estado de su puesto, y cuándo. */ best: number; bestT: number; digUntil: number;
  err: number; shopT: number; wish: number; burst: number; hop: number; tunnel: number; /** Esta vida va por la superficie aunque sea zapador. */ walk: boolean; lx: number; ly: number; buildT: number; /** Hasta cuándo ignora las máquinas. */ seatOff: number;
  /** Orden de un compañero humano: 0 libre, 1 atacar, 2 construir, 3 defender. Se mantiene aunque muera. */ order: number; ox: number; oy: number; /** Máquina enemiga señalada. */ mark: number; /** Por dónde va la obra. */ step: number;
  /** Vehículo propio al que se dirige, si vuelve a casa y a qué altura vuela. */ ride: number; home: boolean; alt: number;
  /** Camino al puesto: escalera que toca, sentido (0 = andando) y cuánto falta. */ way: Way;
}
export const DIFFICULTY = ['Recluta', 'Soldado', 'Veterano'] as const;
/** Tres tramos de escalera de mano. */
const LADDER_FIX = 45;
const ROLES: Role[] = ['asalto', 'zapador', 'artillero', 'defensa'];
const LIST: Record<Role, number[]> = {
  asalto: [W.FUSIL, W.COHETES, W.ESCOPETA, W.SUBFUSIL, W.CHALECO, W.CASCO, W.MOCHILA, W.PROPULSOR, W.TESLA, W.MINIGUN, W.GRANADA, W.LLAMAS, W.LASER, W.ENJAMBRE, W.SONICO, W.MOLOTOV, W.C4],
  zapador: [W.TALADRO, W.ESCOPETA, W.C4, W.MAZO, W.SIERRAS, W.MOTOSIERRA, W.RECORTADA, W.PERFORADOR, W.CASCO, W.CHALECO, W.GRANADA, W.MOCHILA, W.AGUJERO],
  artillero: [W.MORTERO, W.COHETES, W.GRANADERO, W.PERFORADOR, W.FRANCO, W.AEREO, W.BALLESTA, W.MOCHILA, W.NAPALM, W.GUIADO, W.RAIL, W.ORBITAL, W.NUCLEAR, W.CASCO],
  defensa: [W.SUBFUSIL, W.REVOLVER, W.FUSIL, W.RACIMO, W.MINA, W.CHALECO, W.TORRETAS, W.MERCENARIO, W.FRANCO, W.MINIGUN, W.GRANADERO],
};

export function newBrain(s: Sim, u: Unit): BotBrain {
  const mates = s.units.filter((q) => q.team === u.team && q.bot).length;
  return {
    role: u.merc ? s.rng.pick(['asalto', 'defensa'] as const) : ROLES[mates % ROLES.length]!, enemy: -1, goal: -1, stuck: 0, best: 1e9, bestT: 0, digUntil: 0,
    err: 0, shopT: s.rng.int(30, 200), wish: -1, burst: 0, hop: 0, tunnel: s.rng.range(75, 165), walk: false, lx: 0, ly: 0, buildT: s.rng.int(60, 400), seatOff: 0,
    order: 0, ox: 0, oy: 0, mark: -1, step: 0, ride: -1, home: false, alt: 80, way: { l: null, dir: 0, left: 0 },
  };
}

/** Una persona manda a los bots de su equipo. */
export function runOrder(s: Sim, from: Unit, cmd: number): void {
  if (from.bot) return;
  const n = cmd - CMD_ORDER, t = s.terrain, x = clamp((Math.floor(n / 256) % 1024) * GRID + 2, 12, t.w - 12), k = Math.floor(n / 262144), who = k % 32, kind = k >> 5;
  let y = clamp((n % 256) * GRID + 2, 4, t.h - 12), mark = -1, bd = 150;
  if (kind === 1) s.modules.forEach((m, i) => { const d = len(m.x - x, m.y - m.h / 2 - y); if (m.hp > 0 && m.team !== from.team && !VEHICLE[m.type] && d < bd) { bd = d; mark = i; } });
  else if (kind) {
    // El puesto es el suelo bajo el cursor.
    if (t.solid(x, y)) while (y > 4 && t.solid(x, y - 1)) y--; else while (y < t.h - 12 && !t.solid(x, y)) y++;
  }
  let told = 0;
  for (const u of s.units) {
    const b = u.brain;
    if (!b || !u.bot || u.team !== from.team || (who && who !== u.id + 1)) continue;
    told++; b.order = kind; b.ox = x; b.oy = y; b.mark = mark; b.way = { l: null, dir: 0, left: 1e9 }; b.step = 0; b.goal = -1; b.best = 1e9; b.stuck = 0; b.wish = -1; b.ride = -1; b.bestT = s.tick; b.buildT = Math.min(b.buildT, 60);
  }
  if (told) s.emit('order', x, y, kind, from.id, told);
}

type Ladder = Sim['ladders'][number];
interface Way { l: Ladder | null; dir: number; left: number }
const usable = (s: Sim, l: Ladder): boolean => s.terrain.get(l.x, (l.y0 + l.y1) >> 1) === M.LADDER;
/** Camino más corto hasta un punto, andando por los pisos y trepando por las escaleras que quedan en pie (Dijkstra). */
export function route(s: Sim, u: Unit, tx: number, ty: number): Way {
  const g = s.terrain.ground, ls = s.ladders.filter((l) => usable(s, l)), X = [tx], Y = [ty];
  for (const l of ls) { X.push(l.x, l.x); Y.push(l.y0, l.y1); }
  const n = X.length, cost = new Float64Array(n).fill(1e9), next = new Int32Array(n).fill(-1), done = new Uint8Array(n);
  // Mismo piso del mismo edificio, o los dos en la superficie, que no es llana.
  const zone = (x: number): number => (x < FORT_W ? 0 : x > s.terrain.w - FORT_W ? 2 : 1);
  const walk = (x0: number, y0: number, x1: number, y1: number): number => { const dy = Math.abs(y1 - y0); return (dy <= 14 && zone(x0) === zone(x1)) || (y0 > g - 44 && y0 < g + 8 && y1 > g - 44 && y1 < g + 8) ? Math.abs(x1 - x0) + dy : 1e9; };
  cost[0] = 0;
  for (;;) { // desde el destino hacia atrás
    let k = -1; for (let i = 0; i < n; i++) if (!done[i] && cost[i]! < 1e8 && (k < 0 || cost[i]! < cost[k]!)) k = i;
    if (k < 0) break;
    done[k] = 1;
    for (let i = 1; i < n; i++) {
      if (done[i]) continue;
      const c = cost[k]! + ((i + 1) >> 1 === (k + 1) >> 1 && k ? Math.abs(Y[i]! - Y[k]!) * 1.2 : walk(X[i]!, Y[i]!, X[k]!, Y[k]!));
      if (c < cost[i]!) { cost[i] = c; next[i] = k; }
    }
  }
  const out: Way = { l: null, dir: 0, left: walk(u.x, u.y, tx, ty) };
  for (let i = 1; i < n; i++) {
    const l = ls[(i - 1) >> 1]!, up = i % 2 === 0, on = u.climb && Math.abs(u.x - l.x) < 9 && u.y > l.y0 - 4 && u.y < l.y1 + 6;
    // Agarrado a una escalera puede ir a cualquiera de sus extremos; a pie, solo interesa si toca treparla.
    if (on) { const c = cost[i]! + Math.abs(u.y - Y[i]!); if (c < out.left) { out.left = c; out.l = l; out.dir = up ? 1 : -1; } continue; }
    if (next[i]! < 1 || (next[i]! + 1) >> 1 !== (i + 1) >> 1) continue;
    const c = cost[i]! + walk(u.x, u.y, X[i]!, Y[i]!);
    if (c < out.left) { out.left = c; out.l = l; out.dir = up ? -1 : 1; }
  }
  return out;
}

/** Ángulo para alcanzar (dx, dy) con velocidad v y gravedad g. null si queda fuera de alcance. */
export function ballistic(dx: number, dy: number, v: number, g: number, high: boolean): number | null {
  if (g <= 0) return atan2(dy, dx);
  const x = Math.abs(dx) + 0.01, y = -dy, v2 = v * v, disc = v2 * v2 - g * (g * x * x + 2 * y * v2);
  if (disc < 0) return null;
  const e = atan2(v2 + (high ? 1 : -1) * Math.sqrt(disc), g * x);
  return atan2(-sin(e), cos(e) * (dx < 0 ? -1 : 1));
}

function shop(s: Sim, u: Unit, b: BotBrain, out: number[]): void {
  if (--b.shopT > 0) return;
  b.shopT = 45;
  if (!s.canShop(u)) return;
  if (u.alive && (u.hp < 45 || u.limbs !== ALL_LIMBS) && !s.denyBuy(u, W.BOTIQUIN)) { out.push(CMD_BUY + W.BOTIQUIN); return; }
  if (b.order === 2) return; // está ahorrando para la obra
  if (b.wish < 0) {
    // Mira la lista de su rol y ahorra para la siguiente pieza; a veces improvisa.
    const l = LIST[b.role].filter((id) => { const w = WEAPONS[id]!; const d = s.denyBuy(u, id); const o = u.owns(id); return (d === '' || d === 'Falta oro') && !(o && (w.pack || o.ammo + (o.res ?? 0) > (w.mag + w.stock) * 0.35)); });
    if (!l.length) return;
    b.wish = s.rng.chance(0.65) ? l[0]! : s.rng.pick(l);
  }
  const why = s.denyBuy(u, b.wish);
  if (why === '') { out.push(CMD_BUY + b.wish); b.wish = -1; } else if (why !== 'Falta oro') b.wish = -1;
}

function pickGoal(s: Sim, u: Unit): number {
  const alive = s.modules.map((m, i) => [m, i] as const).filter(([m]) => m.team !== u.team && m.hp > 0 && !VEHICLE[m.type]);
  const gens = alive.filter(([m]) => m.type === 'generador');
  const pool = gens.length && s.shieldFactor(1 - u.team) < 1 && s.rng.chance(0.7) ? gens : alive.filter(([m]) => m.type === 'nucleo');
  const r = s.rng.chance(0.15) ? alive : pool;
  return r.length ? s.rng.pick(r)[1] : -1;
}

function gunFor(u: Unit, d: number): number {
  const order = d < 26 ? [W.MOTOSIERRA, W.MAZO, W.RECORTADA, W.ESCOPETA, W.LLAMAS, W.TESLA, W.LASER, W.SUBFUSIL, W.MINIGUN, W.FUSIL, W.REVOLVER, W.PISTOLA]
    : d < 110 ? [W.TESLA, W.ESCOPETA, W.LASER, W.MINIGUN, W.FUSIL, W.SIERRAS, W.LLAMAS, W.SUBFUSIL, W.COHETES, W.ENJAMBRE, W.BALLESTA, W.REVOLVER, W.FRANCO, W.PISTOLA]
      : [W.FRANCO, W.FUSIL, W.LASER, W.MINIGUN, W.COHETES, W.ENJAMBRE, W.REVOLVER, W.SUBFUSIL, W.PISTOLA];
  for (const id of order) { if (id === W.LLAMAS && d > 70) continue; const i = u.inv.findIndex((q) => q.id === id && loaded(q)); if (i >= 0) return i; }
  return 1;
}

/** Levanta máquinas cerca de su muralla, a cielo abierto, cuando le sobra oro. */
function engineer(s: Sim, u: Unit, b: BotBrain, role: Role, out: number[]): void {
  if (--b.buildT > 0) return;
  b.buildT = 50;
  const fwd = u.team === 0 ? 1 : -1, out2 = (u.x - s.gates[u.team]!) * fwd;
  if (!u.ground || out2 < 18 || out2 > 190 || Math.abs(u.y - s.terrain.ground) > 40) return;
  for (let y = u.y - 26; y > u.y - 150; y -= 4) if (s.terrain.solid(u.x, y)) return;
  const fancy = role === 'asalto' ? B.HELICOPTERO : role === 'artillero' ? B.ZEPELIN : role === 'zapador' ? B.TOPO : -1;
  if (fancy >= 0 && b.order < 2) for (const dx of [0, 40, -40, 80]) if (!spot(s, u, fancy, false, u.x + dx, u.y - 4).deny) { out.push(encodeBuild(fancy, false, u.x + dx, u.y - 4)); b.buildT = 1500; return; }
  const wish = role === 'defensa' ? [B.EXTRACTOR, B.TORRETA, B.NIDO] : role === 'artillero' ? [B.MORTERO, B.EXTRACTOR] : role === 'asalto' ? [B.CANON] : [B.EXTRACTOR];
  for (const id of wish) {
    if (spot(s, u, id, false, u.x, u.y - 4).deny) continue;
    out.push(encodeBuild(id, false, u.x, u.y - 4)); b.buildT = 1500; return;
  }
}
/** Obra encargada: un fortín y las máquinas que quepan alrededor, según llegue el oro. Al acabar se queda de guardia. */
function works(s: Sim, u: Unit, b: BotBrain, out: number[]): void {
  if (--b.buildT > 0 || Math.abs(u.x - b.ox) > 60 || Math.abs(u.y - b.oy) > 60) return;
  b.buildT = 40;
  const id = [B.FORTIN, B.TORRETA, B.NIDO, B.EXTRACTOR, B.MORTERO][b.step];
  if (id === undefined) { b.order = 3; return; }
  for (const dx of [0, 36, -36, 60, -60, 84, -84]) {
    const y = b.oy - (id === B.FORTIN ? 20 : 4), { deny } = spot(s, u, id, false, b.ox + dx, y);
    if (deny === 'Falta oro' || deny === 'Ahora no') return;
    if (deny === 'Máximo alcanzado') break;
    if (!deny) { out.push(encodeBuild(id, false, b.ox + dx, y)); b.step++; return; }
  }
  b.step++;
}
/** Pilota un vehículo. */
function pilot(s: Sim, u: Unit, b: BotBrain, m: Module, goal: Module, out: Input): Input {
  const t = s.terrain, fwd = u.team === 0 ? 1 : -1, foe = b.enemy >= 0 && s.units[b.enemy]!.alive ? s.units[b.enemy]! : null, posted = b.order >= 2;
  const go = (dx: number, dy: number, gap: number): void => { if (dx > gap) out.b |= BTN.RIGHT; else if (dx < -gap) out.b |= BTN.LEFT; if (dy > gap) out.b |= BTN.DOWN; else if (dy < -gap) out.b |= BTN.JUMP; };
  const leave = (): Input => { b.seatOff = s.tick + 1200; b.ride = -1; b.stuck = 0; out.b = u.useHeld ? 0 : BTN.USE; return out; };
  if (len(m.x - b.lx, m.y - b.ly) > 14) { b.lx = m.x; b.ly = m.y; b.stuck = 0; } else b.stuck++;
  if (m.type === 'topo') {
    const toWall = (s.gates[1 - u.team]! - m.x) * fwd, d = len(goal.x - m.x, goal.y - m.y);
    if (posted || d < 46 || b.stuck > 260) return leave();
    if (toWall > 40) go(fwd * 60, t.ground + b.tunnel - m.y, 6); else go(goal.x - m.x, goal.y - m.y, 6);
    out.x = m.x + fwd * 60; out.y = m.y;
    return out;
  }
  const heli = m.type === 'helicoptero', full = VEHICLE[m.type]!.ammo;
  if (m.ammo < 1 || m.hp < m.max * 0.3) b.home = true; else if (m.ammo >= full && m.hp > m.max * 0.8) b.home = false;
  const back = b.home || posted, tx = back ? s.gates[u.team]! + fwd * 100 : goal.x + (heli ? -fwd * 110 : 0) + 45 * sin(s.tick * 0.011 + u.id);
  if (s.tick % 10 === 0) {
    // Altura de crucero: por encima de lo más alto que tenga cerca.
    const side = sign(tx - m.x); let top = t.ground;
    for (let k = -4; k <= 9; k++) { const x = m.x + side * k * 12; for (let y = 0; y < top; y += 6) if (t.solid(x, y)) { top = y; break; } }
    b.alt = Math.max(top - 48, 34);
  }
  if (posted && Math.abs(tx - m.x) < 60) { if (landed(s, m)) return leave(); out.b |= BTN.DOWN; return out; }
  go(tx - m.x, b.alt - m.y, 10);
  if (back && Math.abs(tx - m.x) < 60) b.stuck = 0; // espera a rearmarse
  if (b.stuck > 400) return leave(); // encajonado: sigue a pie
  const gun = heli ? BTN.FIRE : BTN.DIG, heavy = heli ? BTN.DIG : BTN.FIRE;
  if (foe) { const a = atan2(foe.y - MID - (m.y - 6), foe.x + foe.vx * 8 - m.x) + b.err; out.x = m.x + cos(a) * 120; out.y = m.y - 6 + sin(a) * 120; if (m.heat < 180) out.b |= gun; } else { out.x = goal.x; out.y = goal.y - goal.h / 2; }
  if (back) return out;
  const over = Math.abs(m.x - goal.x);
  if (heli ? !foe && over < 260 : over < 60 || (foe && Math.abs(foe.x - m.x) < 24)) out.b |= heavy;
  return out;
}
/** Maneja la máquina en la que está sentado. */
function operate(s: Sim, u: Unit, b: BotBrain, out: Input): Input {
  const m = s.modules[u.seat]!, goal = s.modules[b.goal] ?? s.core(1 - u.team), leave = (): Input => { b.seatOff = s.tick + 900; out.b = u.useHeld ? 0 : BTN.USE; return out; };
  if (VEHICLE[m.type]) return pilot(s, u, b, m, goal, out);
  const foe = s.units.find((e) => e.alive && e.team !== u.team && len(e.x - m.x, e.y - m.y) < (m.type === 'ametralladora' ? 330 : 70) && sees(s, m.x, m.y - 14, e.x, e.y - MID, u.team));
  if (m.type === 'ametralladora') {
    if (!foe && u.seatT > 420) return leave();
    if (foe) { const a = atan2(foe.y - MID - (m.y - 12), foe.x - m.x) + b.err; out.x = m.x + cos(a) * 90; out.y = m.y - 12 + sin(a) * 90; if (m.heat < 190) out.b = BTN.FIRE; }
    return out;
  }
  if (foe && m.type === 'mortero_fijo') return leave();
  if (u.seatT > 2000) return leave();
  // El cañón apunta a la muralla o al patio; el mortero, al objetivo.
  const tx = m.type === 'canon' ? s.gates[1 - u.team]! + (u.team === 0 ? 1 : -1) * (40 + ((u.seatT >> 5) % 3) * 60) : goal.x, ty = m.type === 'canon' ? s.terrain.ground - 110 : goal.y - 20;
  let v = 14;
  const py = m.y - 10, high = m.type === 'mortero_fijo';
  for (const q of [10, 11, 12, 13, 14]) if (ballistic(tx - m.x, ty - py, q, SEAT_G, high) !== null) { v = q; break; }
  const a = (ballistic(tx - m.x, ty - py, v, SEAT_G, high) ?? (u.team === 0 ? -0.785 : -2.356)) + b.err * 0.25;
  out.x = m.x + cos(a) * v * 20; out.y = py + sin(a) * v * 20;
  if (u.seatT > 40 && m.cd === 0 && !u.fireHeld && Math.abs(muzzle(m, u.ax, u.ay).a - a) < 0.2) out.b = BTN.FIRE;
  return out;
}

export function think(s: Sim, u: Unit): Input {
  const out = decide(s, u);
  // Las armas que no son automáticas disparan al pulsar: hay que soltar entre tiros.
  if (u.seat < 0 && u.fireHeld && !WEAPONS[u.inv[u.cur]!.id]!.auto) out.b &= ~BTN.FIRE;
  return out;
}

function decide(s: Sim, u: Unit): Input {
  const b = u.brain!, out: Input = { b: 0, x: u.ax, y: u.ay, c: [] }, cmd = out.c!;
  const posted = b.order >= 2; // tiene un puesto asignado
  const role: Role = posted ? 'defensa' : b.order === 1 && b.role === 'defensa' ? 'asalto' : b.role === 'zapador' && b.walk ? 'asalto' : b.role;
  shop(s, u, b, cmd);
  if (!u.alive) { if (u.respawn === 2) b.walk = s.rng.chance(0.5); b.goal = -1; b.best = 1e9; b.bestT = s.tick; return out; }
  if (u.fly) return out;
  const t = s.terrain, chest = u.y - EYE, fwd = u.team === 0 ? 1 : -1, enemyWall = s.gates[1 - u.team]!;
  const want = (i: number): boolean => { if (u.cur !== i) { cmd.push(CMD_SELECT + i); return false; } return true; };

  // ── Percepción (repartida entre ticks) ──
  if ((s.tick + u.id * 3) % 10 === 0) {
    b.enemy = -1; let bd = 250 + u.skill * 40;
    for (const e of s.units) {
      if (!e.alive || e.team === u.team || e.protect > 0) continue;
      const d = len(e.x - u.x, e.y - u.y);
      if (d < bd && sees(s, u.x, chest, e.x, e.y - MID, u.team)) { bd = d; b.enemy = e.id; }
    }
    b.err = s.rng.range(-1, 1) * [0.17, 0.085, 0.035][u.skill]!;
  }
  if (b.goal < 0 || s.modules[b.goal]!.hp <= 0 || s.modules[b.goal]!.team === u.team || s.rng.chance(0.0006)) { b.goal = pickGoal(s, u); }
  if (b.order === 1 && b.mark >= 0) { const m = s.modules[b.mark]!; if (m.hp > 0 && m.team !== u.team) b.goal = b.mark; else b.mark = -1; }
  const goal: Module | undefined = s.modules[b.goal];
  if (!goal) return out;
  if (u.seat >= 0) return operate(s, u, b, out);
  if (b.order === 2) works(s, u, b, cmd); else engineer(s, u, b, b.order ? role : b.role, cmd);
  // Los vehículos que compraron los bots los usan los bots; los de una persona no se tocan.
  if (s.tick % 15 === u.id % 15) b.ride = posted || s.tick < b.seatOff ? -1 : s.modules.findIndex((m, i) => {
    const v = VEHICLE[m.type];
    return v && m.hp > m.max * 0.35 && m.team === u.team && m.owner >= 0 && s.units[m.owner]!.bot && (m.type === 'topo' ? b.role === 'zapador' : m.ammo > 0) && Math.abs(m.x - u.x) < 160 && Math.abs(m.y - u.y) < 30 && !s.units.some((q) => q.seat === i);
  });
  const car = b.ride >= 0 ? s.modules[b.ride]! : null;
  if (car && nearSeat(s, u) === b.ride) { if (!u.useHeld) out.b = BTN.USE; b.stuck = 0; b.home = false; return out; }
  if (s.tick > b.seatOff && s.tick % 15 === u.id % 15 && b.enemy < 0 && role !== 'zapador') {
    const i = nearSeat(s, u), m = i >= 0 ? s.modules[i]! : null;
    if (m && !VEHICLE[m.type] && m.cd === 0 && (m.type === 'canon' ? role === 'asalto' : m.type === 'mortero_fijo' ? role === 'artillero' : role === 'defensa')) { b.seatOff = s.tick + 1500; out.b = BTN.USE; return out; }
  }

  // ── Destino ──
  let gx = goal.x, gy = goal.y - 8;
  const inside = u.team === 0 ? u.x < FORT_W + 6 : u.x > t.w - FORT_W - 6;
  const toWall = (enemyWall - u.x) * fwd; // positivo: aún no llega a la muralla
  const homePost = u.team === 0 ? b.ox < FORT_W + 6 : b.ox > t.w - FORT_W - 6;
  if (car) { gx = car.x; gy = car.y - 10; } else if (posted && (homePost || !inside)) { gx = b.ox; gy = b.oy - 10; } else if (role === 'defensa' && !posted && s.tick < 60 * 60 * 6) {
    gx = s.gates[u.team]! + fwd * (20 + 70 * sin(s.tick * 0.004 + u.id)); gy = t.ground - 10;
  } else if (inside) { gx = s.gates[u.team]! + fwd * 40; gy = t.ground - 10; } else if (role === 'zapador' && toWall > 40) {
    // Túnel: baja en diagonal y avanza bajo tierra hasta el sótano rival.
    gx = u.x + fwd * 60; gy = t.ground + b.tunnel; // siempre la misma cota: reaprovecha su túnel
    if (gy - u.y > 30) gy = u.y + 45;
  } else if (role === 'artillero' && toWall > 210) { gx = enemyWall - fwd * 200; gy = t.ground - 10; } else if (role === 'artillero' && toWall > 120) { gx = u.x; gy = Math.min(u.y - 8, t.ground); } else if (toWall > 0) { gx = enemyWall + fwd * 30; gy = t.ground - 10; }

  const enemy = b.enemy >= 0 ? s.units[b.enemy]! : null;
  const seen = enemy && enemy.alive ? enemy : null;
  const dx = gx - u.x, dy = gy - (u.y - MID);
  let dir = Math.abs(dx) > 7 ? sign(dx) : 0;
  if (posted) {
    if ((s.tick + u.id * 5) % 20 === 0) b.way = route(s, u, b.ox, b.oy);
    const far = b.way.left < 1e8 ? b.way.left : len(b.ox - u.x, b.oy - u.y) + 2000;
    if (far < b.best - 12) { b.best = far; b.bestT = s.tick; }
    // Si no hay manera de llegar, el puesto pasa a ser donde está.
    else if (s.tick - b.bestT > 1500 && b.enemy < 0 && u.ground && (Math.abs(u.x - b.ox) >= 26 || Math.abs(u.y - b.oy) >= 34)) { b.ox = u.x; b.oy = u.y; b.best = 1e9; b.bestT = s.tick; b.way = { l: null, dir: 0, left: 0 }; }
  }
  const onPost = posted && Math.abs(u.x - b.ox) < 26 && Math.abs(u.y - b.oy) < 34;
  if (onPost && Math.abs(dx) < 16) { dir = 0; b.stuck = 0; }

  // ── Combate ──
  let acting = false;
  if (seen) {
    acting = true;
    const d = len(seen.x - u.x, seen.y - u.y), i = gunFor(u, d);
    const w = WEAPONS[u.inv[i]!.id]!, lead = w.kind === 'bullet' ? d / w.speed : w.proj === P.ROCKET || w.proj === P.MICRO || w.proj === P.BOLT || w.proj === P.DISC ? d / w.speed : 0;
    const k = u.skill * 0.45;
    const a = atan2(seen.y - (seen.body ? 5 : 12) + seen.vy * lead * k * 0.5 - chest, seen.x + seen.vx * lead * k - u.x) + b.err;
    out.x = u.x + cos(a) * 80; out.y = chest + sin(a) * 80;
    if (want(i) && !((w.proj === P.ROCKET || w.proj === P.MICRO || w.proj === P.BOLT) && d < 60)) {
      b.burst = (b.burst + 1) % 90;
      if ((w.auto ? b.burst < 45 + u.skill * 18 : s.tick % (w.rof + 12 - u.skill * 4) === 0) && u.reload === 0) out.b |= BTN.FIRE;
    }
    if (d > 50 && d < 170 && u.owns(W.GRANADA) && s.rng.chance(0.01)) out.b |= BTN.GRENADE;
    if (role !== 'zapador' && d < 150 && toWall > 60) dir = d < 60 ? -sign(seen.x - u.x) : Math.floor(s.tick / 50 + u.id) % 3 === 0 ? -dir : dir;
    if (posted && Math.abs(u.x - b.ox) > 60) dir = sign(b.ox - u.x); // no abandona el puesto
  } else if (!inside || u.y > t.ground + 12) acting = siege(s, u, b, goal, out, want);

  // ── Escaleras: para cambiar de piso busca la más cercana que lleve en la dirección buena ──
  let grip = 0, lost = false;
  const under = inside && u.y > t.ground + 12 && dy < (u.climb ? -2 : -30); // en el sótano propio y con el objetivo arriba
  if ((!seen && (role !== 'zapador' || under)) || u.climb) {
    const up = dy < (u.climb ? -2 : -30), down = dy > (u.climb ? 2 : 30); // ya agarrado, llega hasta el final
    let bd = under ? 520 : 230, to: Ladder | null = null;
    const live = (l: Ladder): boolean => usable(s, l), known = posted && b.way.left < 1e8;
    if (known) { if (b.way.l && !onPost) { to = b.way.l; grip = b.way.dir; bd = Math.abs(to.x - u.x); } } else if (up || down) for (const l of s.ladders) {
      const d = Math.abs(l.x - u.x), at = u.climb ? d < 9 && u.y > l.y0 - 2 && u.y < l.y1 + 6 : up ? u.y > l.y0 + 24 && u.y < l.y1 + 24 : Math.abs(l.y0 - u.y) < 9;
      if (at && d < bd && (under || Math.abs(dx) < 420) && (live(l) || (under && u.gold >= LADDER_FIX))) { bd = d; to = l; grip = up ? -1 : 1; }
    }
    lost = under && !known && !u.climb && (!to || b.stuck > 150);
    if (to && lost) grip = 0;
    else if (to) {
      if (bd > 3) { dir = sign(to.x - u.x); if (u.climb) dir = 0; else grip = 0; } else dir = 0;
      // Escalera rota: la rehace pagando lo que le costaría a un jugador.
      if (bd <= 3 && !live(to)) { u.gold -= LADDER_FIX; for (let y = to.y0; y < to.y1; y++) for (let x = to.x - 4; x < to.x + 4; x++) if (t.blue[y * t.w + x] === M.LADDER) t.set(x, y, M.LADDER); }
    }
  }

  // ── Movimiento ──
  const face = dir || fwd, ax = Math.floor(u.x + face * (HALF_W + 3));
  let wall = 0, own = false;
  for (let y = Math.floor(u.y) - 1; y > u.y - 60; y--) if (t.solidUnit(ax, y, u.team)) { wall = Math.floor(u.y) - y; if (FORT[t.get(ax, y)] && inside && t.blue[y * t.w + ax] === t.get(ax, y)) own = true; }
  let first = 0;
  for (let y = Math.floor(u.y) - 7; y > u.y - UNIT_H; y--) if (t.solidUnit(ax, y, u.team)) { first = 1; break; }
  const moved = len(u.x - b.lx, u.y - b.ly);
  if (moved > 14) { b.lx = u.x; b.ly = u.y; b.stuck = 0; } else if (dir || Math.abs(dy) > 14) b.stuck++;
  const calm = onPost || (posted && b.way.l !== null && b.way.left < 1e8);
  const below = !calm && dy > 14 && Math.abs(dx) < 46, above = !calm && dy < -26 && Math.abs(dx) < 60;
  const tunnelling = role === 'zapador' && !inside && toWall > -FORT_W;
  if (tunnelling && dy > 6 && !seen) b.digUntil = s.tick + 10;
  // Fuera de los túneles, los demás roles vuelven a la superficie.
  const climb = lost || (role !== 'zapador' && !inside && toWall > 0 && u.y > t.ground + 14 && !(posted && b.oy > t.ground + 14));
  if (climb) { b.hop = 8; if (!dir) dir = fwd; }
  if (dir && first && !tunnelling && wall < 58 && b.stuck < 100) b.hop = 14;
  if (above || (b.stuck > 40 && b.stuck % 120 < 45)) b.hop = 8;
  if (own && dir && first) b.hop = 14;
  if (b.hop > 0) { b.hop--; if (!u.ground || !u.jumpHeld) out.b |= BTN.JUMP; }
  if (dir > 0) out.b |= BTN.RIGHT; else if (dir < 0) out.b |= BTN.LEFT;
  if (below) out.b |= BTN.DOWN;
  if (grip) { out.b &= ~(BTN.JUMP | BTN.DOWN); if (grip > 0) out.b |= BTN.DOWN; else if (u.climb || !u.ground || !u.jumpHeld) out.b |= BTN.JUMP; if (b.stuck < 90) return out; if (u.climb && grip < 0) { out.x = u.x + 14 * sin(s.tick * 0.12); out.y = chest - 40; out.b |= BTN.DIG; out.b &= ~BTN.FIRE; return out; } } // un tapón encima: lo pica
  // Cavar: túnel del zapador, muro en medio, u objetivo por debajo.
  const roof = climb && (t.solidUnit(u.x, u.y - UNIT_H - 4, u.team) || !!first);
  const far = roof || b.stuck > 45 || (first && !inside) || (below && u.ground);
  if (!seen && ((far && !own) || s.tick < b.digUntil || (tunnelling && dir && first) || b.stuck > 260)) {
    const down = clamp(dy / 40, -1, 1), sweep = sin(s.tick * 0.12) * (tunnelling ? 0.12 : 0.45);
    const a = climb ? atan2(-0.8 + sweep * 0.8, dir || fwd) : below ? 1.5708 + sweep : atan2(down * 0.9 + sweep * 0.7, face);
    // Si el hueco ya está abierto (su propio túnel, por ejemplo), basta con andar.
    let solid = b.stuck > 45;
    for (let k = 6; k <= 20 && !solid; k += 2) for (const o of [-9, 0, 8]) if (t.solidUnit(u.x + cos(a) * k - sin(a) * o, u.y - MID + sin(a) * k + cos(a) * o, u.team)) solid = true;
    // Un artillero parado con el arma cargada prefiere disparar.
    if (solid && !(acting && out.b & BTN.FIRE)) { out.x = u.x + cos(a) * 40; out.y = chest + sin(a) * 40; out.b |= BTN.DIG; out.b &= ~BTN.FIRE; }
  }
  if (b.stuck > 420) { b.stuck = 0; b.goal = pickGoal(s, u); b.tunnel = s.rng.range(65, 190); }
  if (u.hp < MAX_HP * 0.3 && seen && s.rng.chance(0.02)) out.b |= BTN.JUMP;
  return out;
}

/** Ataque a la fortaleza cuando no hay enemigos a la vista. */
function siege(s: Sim, u: Unit, b: BotBrain, goal: Module, out: Input, want: (i: number) => boolean): boolean {
  const t = s.terrain, chest = u.y - EYE, enemyWall = s.gates[1 - u.team]!, near = Math.abs(enemyWall - u.x);
  const past = u.team === 0 ? u.x > enemyWall - 10 : u.x < enemyWall + 10;
  const idx = (id: number): number => u.inv.findIndex((q) => q.id === id && loaded(q));
  const aimAt = (a: number): void => { out.x = u.x + cos(a + b.err * 0.4) * 80; out.y = chest + sin(a + b.err * 0.4) * 80; };
  // Bombardeos desde cualquier sitio.
  for (const id of [W.NUCLEAR, W.ORBITAL, W.AEREO, W.NAPALM]) { const i = idx(id); if (i >= 0) { out.x = goal.x; out.y = goal.y; if (want(i)) out.b |= BTN.FIRE; return true; } }
  const dg = len(goal.x - u.x, goal.y - 10 - chest);
  // Tiro directo si ve el objetivo.
  if (dg < 260 && sees(s, u.x, chest, goal.x, goal.y - goal.h / 2, u.team)) {
    const i = [W.RAIL, dg > 60 ? W.GUIADO : -1, dg > 55 ? W.COHETES : -1, dg > 55 ? W.ENJAMBRE : -1, dg > 50 ? W.BALLESTA : -1, dg > 50 ? W.GRANADERO : -1, W.LASER, W.MINIGUN, W.FUSIL, W.SUBFUSIL, W.ESCOPETA, W.REVOLVER, W.PISTOLA].map(idx).find((q) => q >= 0) ?? 1;
    const w = WEAPONS[u.inv[i]!.id]!, g = w.kind === 'proj' ? PROJ_G[w.proj]! : 0;
    aimAt(ballistic(goal.x - u.x, goal.y - goal.h / 2 - chest, w.speed, g, false) ?? atan2(goal.y - goal.h / 2 - chest, goal.x - u.x));
    const c4 = idx(W.C4);
    if (c4 >= 0 && dg < 45) { if (want(c4)) out.b |= BTN.FIRE; return true; }
    if (want(i) && u.reload === 0 && (w.auto || s.tick % 12 === 0)) out.b |= BTN.FIRE;
    return true;
  }
  if (s.projs.some((p) => p.type === P.C4 && p.src.owner === u.id && p.stuck && len(p.x - u.x, p.y - u.y) > 62)) out.b |= BTN.DETONATE;
  if (near > 420 && !past) return false;
  // Rompebúnkeres y mortero: parábola alta sobre el objetivo.
  for (const id of [W.PERFORADOR, W.MORTERO, W.AGUJERO]) {
    const i = idx(id);
    if (i < 0 || dg < 90 || u.y > t.ground + 25) continue;
    const w = WEAPONS[id]!, a = ballistic(goal.x - u.x, goal.y - 10 - chest, w.speed, PROJ_G[w.proj]!, id === W.MORTERO);
    if (a === null) continue;
    aimAt(a);
    // No disparar con el techo encima.
    let clear = true;
    for (let k = 10; k < 60; k += 3) if (t.solidShot(u.x + cos(a) * k, chest + sin(a) * k, u.team)) { clear = false; break; }
    if (!clear) continue;
    if (want(i) && u.reload === 0) out.b |= BTN.FIRE;
    return true;
  }
  for (const id of [W.COHETES, W.ENJAMBRE, W.BALLESTA, W.GRANADERO]) {
    const i = idx(id);
    if (i < 0) continue;
    const w = WEAPONS[id]!, tx = past ? goal.x : enemyWall, ty = past ? goal.y - 8 : t.ground - 20 - 60 * Math.abs(sin(s.tick * 0.003 + u.id));
    const a = ballistic(tx - u.x, ty - chest, w.speed, PROJ_G[w.proj]!, false);
    if (a === null) continue;
    let d = 0;
    if (w.proj !== P.LAUNCHED) { for (d = 6; d < 300; d += 4) if (t.get(u.x + cos(a) * d, chest + sin(a) * d) !== M.AIR && t.solidShot(u.x + cos(a) * d, chest + sin(a) * d, u.team)) break; } else d = len(tx - u.x, ty - chest);
    if (d < 58 || d > 280) continue;
    aimAt(a);
    if (want(i) && u.reload === 0) out.b |= BTN.FIRE;
    return true;
  }
  return false;
}
