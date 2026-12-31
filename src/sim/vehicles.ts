import { hurt, hurtModule, ragdoll, spawnProj, touchUnit, moduleAt, type Src } from './combat.ts';
import type { ModuleType } from './fortress.ts';
import { LIMB } from './body.ts';
import { LOOSE, M } from './materials.ts';
import { atan2, clamp, cos, len, sin } from './math.ts';
import type { Module, Sim } from './sim.ts';
import { BTN, type Input, type Unit } from './unit.ts';
import { P, W } from './weapons.ts';

// Vehículos: módulos que se mueven. Se compran y colocan como una máquina, reciben daño como una
// máquina y protegen a quien va dentro. El cuerpo ocupa [y - h, y) y w columnas centradas en x.

export interface VehicleDef {
  /** Velocidad máxima y aceleración, en píxeles por tick. */ top: number; acc: number;
  /** Cohetes o bombas que caben; se reponen en el territorio propio. */ ammo: number; /** Ticks por cada carga repuesta. */ rearm: number; load: string;
  /** Arma con la que se firman sus daños. */ w: number; help: string;
}
export const VEHICLE: Partial<Record<ModuleType, VehicleDef>> = {
  helicoptero: { top: 3.1, acc: 0.09, ammo: 8, rearm: 80, load: 'cohetes', w: W.HELICOPTERO, help: 'WASD: volar. Clic: ametralladora. Clic derecho: cohete. F: salir' },
  zepelin: { top: 1.35, acc: 0.03, ammo: 12, rearm: 90, load: 'bombas', w: W.ZEPELIN, help: 'WASD: volar. Clic: soltar bomba. Clic derecho: ametralladora. F: salir' },
  topo: { top: 1.7, acc: 0.12, ammo: 0, rearm: 0, load: '', w: W.TOPO, help: 'WASD: excavar en esa dirección. Clic: hacia el cursor. F: salir' },
};
/** ¿Va dentro de un vehículo? Entonces los golpes se los lleva el vehículo. */
export function riding(s: Sim, u: Unit): boolean { return u.seat >= 0 && VEHICLE[s.modules[u.seat]!.type] !== undefined; }
export function riderOf(s: Sim, i: number): Unit | undefined { return s.units.find((u) => u.alive && u.seat === i); }
const CEILING = 30;
/** Boca del arma de a bordo. */
export function vehicleGun(m: Module): [number, number] { return m.type === 'zepelin' ? [m.x, m.y - 5] : [m.x + m.face * 15, m.y - 6]; }

/** Órdenes del piloto. El movimiento lo aplica después stepVehicle, haya alguien dentro o no. */
export function driveVehicle(s: Sim, u: Unit, m: Module, inp: Input): void {
  const d = VEHICLE[m.type]!, b = inp.b, use = !!(b & BTN.USE);
  if (use && !u.useHeld) { exitVehicle(s, u, m); return; }
  u.useHeld = use; u.jumpHeld = !!(b & BTN.JUMP); u.fireHeld = !!(b & BTN.FIRE); u.seatT++;
  m.ix = (b & BTN.RIGHT ? 1 : 0) - (b & BTN.LEFT ? 1 : 0); m.iy = (b & BTN.DOWN ? 1 : 0) - (b & BTN.JUMP ? 1 : 0);
  if (Math.abs(u.ax - m.x) > 6 && m.type === 'helicoptero') m.face = u.ax > m.x ? 1 : -1;
  if (m.ix && m.type !== 'helicoptero') m.face = m.ix;
  u.facing = m.face; u.ground = false; u.jet = false; u.vx = m.vx; u.vy = 0; u.burn = 0; u.dropT = 0;
  const [gx, gy] = vehicleGun(m), a = atan2(u.ay - gy, u.ax - gx), src: Src = { owner: u.id, team: u.team, w: d.w, sever: 1 };
  u.aim = a;
  if (m.type === 'topo') {
    if (!m.ix && !m.iy && b & BTN.FIRE && len(u.ax - m.x, u.ay - (m.y - m.h / 2)) > 14) { m.ix = cos(atan2(u.ay - (m.y - m.h / 2), u.ax - m.x)); m.iy = sin(atan2(u.ay - (m.y - m.h / 2), u.ax - m.x)); }
    return;
  }
  m.aim = a;
  const heli = m.type === 'helicoptero', gun = b & (heli ? BTN.FIRE : BTN.DIG), heavy = b & (heli ? BTN.DIG : BTN.FIRE);
  if (gun && m.cd <= 0) {
    m.cd = heli ? 5 : 7; m.heat += heli ? 6 : 8; u.seenT = s.tick;
    if (m.heat > 230) { m.cd = 120; m.heat = 0; s.emit('steam', gx, gy); }
    const e = a + s.rng.range(-0.05, 0.05), p = spawnProj(s, P.BULLET, gx, gy, cos(e) * 15, sin(e) * 15, src, d.w);
    if (s.terrain.solidShot(gx, gy, u.team)) { p.x = m.x; p.y = m.y - m.h / 2; }
    s.emit('shot', gx, gy, d.w, u.id, e);
  }
  if (heavy && m.cd2 <= 0) {
    if (m.ammo < 1) { m.cd2 = 30; s.emit('empty', m.x, m.y - m.h, d.w, u.id); return; }
    m.ammo--; m.cd2 = heli ? 38 : 24; u.seenT = s.tick;
    if (heli) { const p = spawnProj(s, P.ROCKET, m.x, m.y - 4, cos(a) * 5.5 + m.vx * 0.4, sin(a) * 5.5, { ...src, sever: 1.6 }, W.COHETES); p.dmg = 62; p.cell = 150; s.emit('shot', m.x, m.y - 4, W.COHETES, u.id, a); } else { const p = spawnProj(s, P.BOMB, m.x, m.y - 2, m.vx, 1.2, { ...src, sever: 1.6 }, W.AEREO); p.ttl = 900; p.dmg = 68; p.cell = 175; s.emit('clink', m.x, m.y); }
  }
}
export function exitVehicle(s: Sim, u: Unit, m: Module): void {
  u.seat = -1; u.useHeld = true; u.jumpHeld = true; u.fireHeld = true; u.x = m.x; u.y = m.y; u.vx = m.vx * 0.6; u.vy = m.vy * 0.5; m.ix = 0; m.iy = 0;
  s.emit('reload', u.x, u.y, 0, u.id);
}
/** El vehículo ha reventado: sus ocupantes salen despedidos y malheridos. */
export function ejectAll(s: Sim, i: number, src: Src): void {
  const m = s.modules[i]!;
  for (const u of s.units) if (u.alive && u.seat === i) {
    u.seat = -1; u.x = m.x; u.y = m.y; u.vx = m.vx; u.vy = 0;
    hurt(s, u, 60, m.vx * 0.4, -3, LIMB.TORSO, src);
    if (u.alive) ragdoll(s, u, 60, m.vx * 0.3, -2.5);
  }
}

// ───────────── Física ─────────────
/** ¿Choca el cuerpo por ese lado? Los escombros sueltos los aparta. */
function side(s: Sim, m: Module, dx: number, dy: number, down: boolean): boolean {
  const t = s.terrain, x0 = Math.floor(m.x - m.w / 2) + dx, x1 = x0 + m.w - 1, y1 = Math.floor(m.y) - 1 + dy, y0 = y1 - m.h + 1;
  let hit = false;
  const probe = (x: number, y: number): void => {
    const k = t.get(x, y);
    if (LOOSE[k]) t.set(x, y, M.AIR); else if (down ? t.solid(x, y) : t.solidUnit(x, y, m.team)) hit = true;
  };
  if (dx) { const x = dx > 0 ? x1 : x0; for (let y = y0; y <= y1; y++) probe(x, y); }
  if (dy) { const y = dy > 0 ? y1 : y0; for (let x = x0; x <= x1; x++) probe(x, y); }
  return hit;
}
/** Avanza de píxel en píxel; devuelve la velocidad a la que ha chocado en cada eje. */
function slide(s: Sim, m: Module, step: number): number {
  const t = s.terrain;
  let bump = 0;
  for (let k = Math.abs(m.vx); k > 0; k--) {
    const d = Math.min(1, k) * (m.vx < 0 ? -1 : 1), nx = m.x + d;
    if (nx < m.w / 2 + 3 || nx > t.w - m.w / 2 - 3) { m.vx = 0; break; }
    if (Math.floor(nx - m.w / 2) === Math.floor(m.x - m.w / 2) || !side(s, m, d < 0 ? -1 : 1, 0, false)) { m.x = nx; continue; }
    let ok = false;
    for (let up = 1; up <= step && !ok; up++) {
      if (side(s, m, 0, -1, false)) break;
      m.y--; ok = !side(s, m, d < 0 ? -1 : 1, 0, false);
      if (!ok && up === step) m.y += up;
    }
    if (ok) { m.x = nx; continue; }
    bump = Math.abs(m.vx); m.vx *= m.type === 'topo' ? 0.6 : -0.25; break; // el topo empuja contra la roca; los demás rebotan
  }
  for (let k = Math.abs(m.vy); k > 0; k--) {
    const d = Math.min(1, k) * (m.vy < 0 ? -1 : 1), ny = m.y + d;
    if (ny < m.h + CEILING - 60) { m.vy = 0; break; }
    if (Math.floor(ny) !== Math.floor(m.y) && side(s, m, 0, d < 0 ? -1 : 1, d > 0)) { bump = Math.max(bump, Math.abs(m.vy)); m.y = d > 0 ? Math.floor(m.y) + 0.99 : Math.floor(m.y); m.vy *= m.type === 'topo' ? 0.6 : 0; break; }
    m.y = ny;
  }
  return bump;
}
/** ¿Tiene suelo debajo? Solo mira, así que también puede usarla el dibujo. */
export function landed(s: Sim, m: Module): boolean {
  const t = s.terrain, x0 = Math.floor(m.x - m.w / 2), y = Math.floor(m.y);
  for (let x = x0; x < x0 + m.w; x++) if (t.solid(x, y) && !LOOSE[t.get(x, y)]) return true;
  return false;
}

export function stepVehicle(s: Sim, m: Module, i: number): void {
  const d = VEHICLE[m.type]!, u = riderOf(s, i);
  if (m.cd > 0) m.cd--; if (m.cd2 > 0) m.cd2--; if (m.heat > 0) m.heat = Math.max(0, m.heat - 0.6);
  // En casa y sin recibir golpes se repone y se repara.
  if (Math.abs(m.x - s.gates[m.team]!) < 190 || (m.team === 0 ? m.x < s.gates[0] : m.x > s.gates[1])) {
    if (m.ammo < d.ammo && s.tick % d.rearm === 0) m.ammo++;
    if (m.hp < m.max && s.tick - m.hitT > 300) m.hp = Math.min(m.max, m.hp + 0.4);
  }
  if (!u) { m.ix = 0; m.iy = 0; }
  if (m.type === 'topo') { stepMole(s, m, i, u); } else {
    const lift = !!u;
    m.vx += clamp(m.ix * d.top - m.vx, -d.acc, d.acc);
    if (lift) m.vy += clamp(m.iy * d.top * 0.8 - m.vy, -d.acc, d.acc); else m.vy += clamp(1.6 - m.vy, -d.acc, d.acc); // sin piloto baja planeando
    if (!lift && landed(s, m)) m.vx *= 0.8;
    const bump = slide(s, m, 0);
    if (bump > 2.2) { s.emit('thud', m.x, m.y - m.h / 2, 160); hurtModule(s, i, (bump - 1.6) * 34, { owner: -1, team: 1 - m.team, w: -1, sever: 0 }); }
  }
  if (u && u.seat === i) { u.x = m.x; u.y = m.y; }
}

/** El topo muerde un círculo por delante, avanza por el hueco y las orugas se agarran a cualquier pared. */
function stepMole(s: Sim, m: Module, i: number, u: Unit | undefined): void {
  const d = VEHICLE.topo!, t = s.terrain, go = m.ix !== 0 || m.iy !== 0, l = len(m.ix, m.iy) + 1e-6, c = m.ix / l, n = m.iy / l;
  // Las orugas alcanzan unos píxeles más que el casco: el túnel que abre es algo mayor que él.
  const R = 6, hw = m.w / 2, near = (dx: number, dy: number): boolean => t.solidUnit(m.x + dx, m.y + dy, m.team);
  let wall = false;
  for (let k = 0; k <= 4 && !wall; k++) wall = near(-hw - R, -3 - k * 5) || near(hw + R, -3 - k * 5) || near((k - 2) * 6, -m.h - R);
  const floor = landed(s, m), grip = wall || floor || near(-10, R) || near(0, R) || near(10, R);
  if (u && go) {
    m.aim = atan2(n, c);
    if (s.tick % 2 === 0) {
      const flat = Math.abs(n) < 0.3, cy = m.y - m.h / 2 - (flat ? 6 : 0), src: Src = { owner: u.id, team: u.team, w: W.TOPO, sever: 2.4 };
      const r = t.blast(m.x + c * 9, cy + n * 9, 19, 13, 0, false, m.team);
      // En pendiente ensancha también el hueco del cuerpo, o se quedaría trabado por la esquina de atrás.
      if (!flat) { const q = t.blast(m.x + c * 2, cy + n * 2, 20, 13, 0, false, m.team); r.cells += q.cells; r.gold += q.gold; r.fort[0] += q.fort[0]; r.fort[1] += q.fort[1]; }
      // El oro se junta y se cobra dos veces por segundo; el topo no gasta munición, así que ese campo le sirve de tolva.
      m.ammo += r.gold; r.gold = 0; s.rewardBlast(src, r);
      if (s.tick % 30 === 0 && m.ammo) { s.reward(u.id, Math.round(m.ammo * 0.8), m.x, m.y - m.h - 6); m.ammo = 0; }
      if (r.cells) u.seenT = s.tick;
      const hx = m.x + c * 19, hy = cy + n * 19;
      if (s.tick % 6 === 0) { if (r.cells) s.emit('dig', hx, hy, r.cells, 0, W.TOPO); m.heat = r.cells ? 40 : Math.min(m.heat, 40); }
      if (s.tick % 6 === 0) for (const e of s.units) if (e.team !== m.team) { const z = touchUnit(s, e, hx, hy, 9); if (z) hurt(s, e, 13, c * 1.6, n * 1.6 - 0.6, z === LIMB.HEAD ? LIMB.TORSO : z, src); }
      const k = moduleAt(s, hx, hy, m.team, 5);
      if (k >= 0) hurtModule(s, k, 2.2, src); // abre camino; no sustituye a los explosivos
    }
  }
  if (grip) {
    m.vx += clamp(c * (go ? d.top : 0) - m.vx, -d.acc, d.acc);
    // Agarrado no cae; en llano, W no lo levanta del suelo.
    m.vy = go && (n > 0.1 || (n < -0.1 && wall)) ? m.vy + clamp(n * d.top - m.vy, -d.acc, d.acc) : floor || (go && wall) ? 0 : Math.min(m.vy + 0.08, 1.2);
  } else { m.vx += clamp(c * (go ? 0.9 : 0) - m.vx, -0.04, 0.04); m.vy = Math.min(m.vy + 0.24, 6); }
  const bump = slide(s, m, go && Math.abs(n) < 0.5 ? 5 : 0);
  if (bump > 4.5) { s.emit('thud', m.x, m.y, 200); hurtModule(s, i, (bump - 4) * 40, { owner: -1, team: 1 - m.team, w: -1, sever: 0 }); }
}
