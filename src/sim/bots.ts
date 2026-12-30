import { ALL_LIMBS } from './body.ts';
import { B, encodeBuild, muzzle, nearSeat, SEAT_G, spot } from './build.ts';
import { PROJ_G, sees } from './combat.ts';
import { FORT_W } from './fortress.ts';
import { FORT, M } from './materials.ts';
import { atan2, clamp, cos, len, sign, sin } from './math.ts';
import type { Module, Sim } from './sim.ts';
import { BTN, CMD_BUY, CMD_SELECT, EYE, HALF_W, MAX_HP, MID, UNIT_H, type Input, type Unit } from './unit.ts';
import { loaded, P, W, WEAPONS } from './weapons.ts';

type Role = 'asalto' | 'zapador' | 'artillero' | 'defensa';
export interface BotBrain {
  role: Role; enemy: number; goal: number; stuck: number; best: number; bestT: number; digUntil: number;
  err: number; shopT: number; wish: number; burst: number; hop: number; tunnel: number; /** Esta vida va por la superficie aunque sea zapador. */ walk: boolean; lx: number; ly: number; buildT: number; /** Hasta cuándo ignora las máquinas. */ seatOff: number;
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
  };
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
  const alive = s.modules.map((m, i) => [m, i] as const).filter(([m]) => m.team !== u.team && m.hp > 0);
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
  const wish = role === 'defensa' ? [B.EXTRACTOR, B.TORRETA, B.NIDO] : role === 'artillero' ? [B.MORTERO, B.EXTRACTOR] : role === 'asalto' ? [B.CANON] : [B.EXTRACTOR];
  for (const id of wish) {
    if (spot(s, u, id, false, u.x, u.y - 4).deny) continue;
    out.push(encodeBuild(id, false, u.x, u.y - 4)); b.buildT = 1500; return;
  }
}
/** Maneja la máquina en la que está sentado. */
function operate(s: Sim, u: Unit, b: BotBrain, out: Input): Input {
  const m = s.modules[u.seat]!, goal = s.modules[b.goal] ?? s.core(1 - u.team), leave = (): Input => { b.seatOff = s.tick + 900; out.b = u.useHeld ? 0 : BTN.USE; return out; };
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
  const role: Role = b.role === 'zapador' && b.walk ? 'asalto' : b.role;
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
  if (b.goal < 0 || s.modules[b.goal]!.hp <= 0 || s.rng.chance(0.0006)) { b.goal = pickGoal(s, u); b.best = 1e9; b.bestT = s.tick; }
  const goal: Module | undefined = s.modules[b.goal];
  if (!goal) return out;
  if (u.seat >= 0) return operate(s, u, b, out);
  engineer(s, u, b, role, cmd);
  if (s.tick > b.seatOff && s.tick % 15 === u.id % 15 && b.enemy < 0 && role !== 'zapador') {
    const i = nearSeat(s, u), m = i >= 0 ? s.modules[i]! : null;
    if (m && m.cd === 0 && (m.type === 'canon' ? role === 'asalto' : m.type === 'mortero_fijo' ? role === 'artillero' : role === 'defensa')) { b.seatOff = s.tick + 1500; out.b = BTN.USE; return out; }
  }

  // ── Destino ──
  let gx = goal.x, gy = goal.y - 8;
  const inside = u.team === 0 ? u.x < FORT_W + 6 : u.x > t.w - FORT_W - 6;
  const toWall = (enemyWall - u.x) * fwd; // positivo: aún no llega a la muralla
  if (role === 'defensa' && s.tick < 60 * 60 * 6) {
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
  } else if (!inside || u.y > t.ground + 12) acting = siege(s, u, b, goal, out, want);

  // ── Escaleras: para cambiar de piso busca la más cercana que lleve en la dirección buena ──
  let grip = 0, lost = false;
  const under = inside && u.y > t.ground + 12 && dy < (u.climb ? -2 : -30); // en el sótano propio y con el objetivo arriba
  if ((!seen && (role !== 'zapador' || under)) || u.climb) {
    const up = dy < (u.climb ? -2 : -30), down = dy > (u.climb ? 2 : 30); // ya agarrado, llega hasta el final
    let bd = under ? 520 : 230, to: (typeof s.ladders)[number] | null = null;
    const live = (l: { x: number; y0: number; y1: number }): boolean => t.get(l.x, (l.y0 + l.y1) >> 1) === M.LADDER;
    if (up || down) for (const l of s.ladders) {
      const d = Math.abs(l.x - u.x), at = u.climb ? d < 9 && u.y > l.y0 - 2 && u.y < l.y1 + 6 : up ? u.y > l.y0 + 24 && u.y < l.y1 + 24 : Math.abs(l.y0 - u.y) < 9;
      if (at && d < bd && (under || Math.abs(dx) < 420) && (live(l) || (under && u.gold >= LADDER_FIX))) { bd = d; to = l; grip = up ? -1 : 1; }
    }
    lost = under && !u.climb && (!to || b.stuck > 150);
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
  const below = dy > 14 && Math.abs(dx) < 46, above = dy < -26 && Math.abs(dx) < 60;
  const tunnelling = role === 'zapador' && !inside && toWall > -FORT_W;
  if (tunnelling && dy > 6 && !seen) b.digUntil = s.tick + 10;
  // Fuera de los túneles, los demás roles vuelven a la superficie.
  const climb = lost || (role !== 'zapador' && !inside && toWall > 0 && u.y > t.ground + 14);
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
