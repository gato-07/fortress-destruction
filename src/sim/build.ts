import { explode, moduleAt, ragdoll, spawnProj, touchUnit, type Src } from './combat.ts';
import { MACHINE_SIZE, type ModuleType } from './fortress.ts';
import { FORT, LOOSE, M } from './materials.ts';
import { atan2, clamp, cos, len, sin } from './math.ts';
import { newModule, type Module, type Sim } from './sim.ts';
import { BTN, CMD_BUILD, CMD_ORDER, MID, UNIT_H, type Input, type Unit } from './unit.ts';
import { driveVehicle, VEHICLE } from './vehicles.ts';
import { P, W } from './weapons.ts';

// Construcción: estructuras hechas de terreno (se rompen y se derrumban como todo lo demás)
// y máquinas fijas, que son módulos con vida propia.

/** Marca del plano que se sustituye por la puerta del equipo que construye. */
const DOOR = 99;
export interface BuildDef {
  id: number; key: string; name: string; desc: string; price: number; kind: 'estructura' | 'maquina' | 'quitar';
  w: number; h: number; /** Alarga la base hasta el suelo si queda cerca. */ foot: boolean;
  cell: (i: number, j: number) => number;
  type?: ModuleType; /** Máximo simultáneo por equipo. */ max: number;
}
const list: BuildDef[] = [];
function add(key: string, name: string, price: number, desc: string, w: number, h: number, cell: (i: number, j: number) => number, foot = false): number {
  const id = list.length;
  list.push({ id, key, name, desc, price, kind: 'estructura', w, h, foot, cell, max: 0 });
  return id;
}
function machine(type: ModuleType, name: string, price: number, max: number, desc: string): number {
  const id = list.length, [w, h] = MACHINE_SIZE[type]!;
  list.push({ id, key: type, name, desc, price, kind: 'maquina', w, h, foot: false, cell: () => M.AIR, type, max });
  return id;
}
export const B = {
  MURO: add('b_muro', 'Muro de madera', 25, 'Barato y rápido, pero arde.', 8, 32, () => M.WOOD, true),
  HORMIGON: add('b_hormigon', 'Muro de hormigón', 70, 'Aguanta cohetes sueltos.', 12, 40, () => M.CONCRETE, true),
  BLINDAJE: add('b_blindaje', 'Placa de acero', 110, 'Lo más duro que puedes levantar.', 8, 32, () => M.METAL, true),
  PASARELA: add('b_pasarela', 'Pasarela', 20, 'Puente de madera que se atraviesa saltando o con S.', 40, 4, () => M.PLATFORM),
  LOSA: add('b_losa', 'Losa de hormigón', 65, 'Suelo o techo macizo.', 40, 8, () => M.CONCRETE),
  ESCALERA: add('b_escalera', 'Rampa', 40, 'Escalones para subir muros corriendo. Gírala con T.', 40, 40, (i, j) => (j >= 36 - (i >> 2) * 4 && j < 48 - (i >> 2) * 4 ? M.WOOD : M.AIR), true),
  ESCALA: add('b_escala', 'Escalera de mano', 15, 'Se trepa con W y se baja con S. Encadena varias para llegar más alto.', 8, 40, () => M.LADDER, true),
  PILAR: add('b_pilar', 'Pilar', 30, 'Sostiene techos sin cortar el paso ni las balas.', 8, 40, () => M.COLUMN, true),
  PUERTA: add('b_puerta', 'Puerta', 60, 'Tu equipo y sus disparos la cruzan; el rival no.', 8, 32, () => DOOR, true),
  FORTIN: add('b_fortin', 'Fortín', 230, 'Refugio de hormigón con techo, puertas y troneras.', 52, 40, (i, j) => (j < 8 ? M.CONCRETE : i >= 8 && i < 44 ? M.AIR : j < 16 ? M.CONCRETE : j < 20 ? M.COLUMN : DOOR), true),
  CANON: machine('canon', 'Cañón de bala humana', 450, 2, 'Métete dentro, apunta y sal volando. Revientas al caer; con casco no te haces daño.'),
  MORTERO: machine('mortero_fijo', 'Mortero fijo', 600, 2, 'Bombardea por encima de las murallas. Aleja el cursor para llegar más lejos.'),
  NIDO: machine('ametralladora', 'Ametralladora fija', 480, 2, 'Fuego sostenido sin recargar, pero se calienta.'),
  TORRETA: machine('autotorreta', 'Torreta automática', 700, 2, 'Dispara sola a quien vea.'),
  EXTRACTOR: machine('extractor', 'Extractor de oro', 400, 2, 'Da oro a todo tu equipo mientras siga en pie.'),
  TRAMPOLIN: machine('trampolin', 'Trampolín', 60, 4, 'Lanza hacia arriba a quien lo pise.'),
  HELICOPTERO: machine('helicoptero', 'Helicóptero', 4500, 2, 'Rápido, con ametralladora y 8 cohetes. Se rearma y se repara en casa.'),
  ZEPELIN: machine('zepelin', 'Zepelín bombardero', 6500, 1, 'Lento y muy resistente. Suelta 12 bombas y se rearma en casa.'),
  TOPO: machine('topo', 'Topo mecánico', 3000, 2, 'Excava túneles varias veces más rápido que el taladro y recoge el oro. No rompe tu fortaleza.'),
  QUITAR: list.length,
} as const;
list.push({ id: list.length, key: 'b_quitar', name: 'Desmontar', desc: 'Retira una máquina tuya y recupera la mitad de su precio, menos lo que esté dañada.', price: 0, kind: 'quitar', w: 8, h: 8, foot: false, cell: () => M.AIR, max: 0 });
export const BUILDS: readonly BuildDef[] = list;
export const BUILD_RANGE = 130, GRID = 4;

export function encodeBuild(id: number, flip: boolean, x: number, y: number): number {
  return CMD_BUILD + ((id * 2 + +flip) * 1024 + clamp(Math.floor(x / GRID), 0, 1023)) * 256 + clamp(Math.floor(y / GRID), 0, 255);
}
export function runBuild(s: Sim, u: Unit, cmd: number): boolean {
  const n = cmd - CMD_BUILD, gy = n % 256, gx = Math.floor(n / 256) % 1024, k = Math.floor(n / 262144);
  return build(s, u, k >> 1, (k & 1) === 1, gx * GRID, gy * GRID);
}

/** Órdenes a los bots del equipo: tipo, destinatario (0 = todos, 1 + id = uno) y lugar. */
export const ORDERS = ['Libre', 'Atacar', 'Construir', 'Defender'] as const;
export function encodeOrder(kind: number, who: number, x: number, y: number): number {
  return CMD_ORDER + ((kind * 32 + who) * 1024 + clamp(Math.floor(x / GRID), 0, 1023)) * 256 + clamp(Math.floor(y / GRID), 0, 255);
}

export interface Spot { /** Estructura: esquina superior izquierda. Máquina: centro de la base. */ x: number; y: number; deny: string; cells: number[] }
const isFree = (m: number): boolean => m === M.AIR || LOOSE[m] === 1;

/** Dónde quedaría la pieza y, si no se puede, por qué. La usan la simulación y la silueta del cliente. */
export function spot(s: Sim, u: Unit, id: number, flip: boolean, x: number, y: number): Spot {
  const d = BUILDS[id], t = s.terrain, out: Spot = { x, y, deny: '', cells: [] };
  if (!d) { out.deny = 'No existe'; return out; }
  x = Math.floor(x / GRID) * GRID; y = Math.floor(y / GRID) * GRID;
  const say = (m: string): void => { if (!out.deny) out.deny = m; };
  if (!u.alive) say('Estás muerto');
  if (u.seat >= 0 || u.fly) say('Ahora no');
  if (len(x - u.x, y - (u.y - MID)) > BUILD_RANGE) say('Demasiado lejos');
  if (d.kind === 'quitar') {
    const m = ownMachine(s, u.team, x, y);
    if (m < 0) say('Apunta a una máquina tuya'); else if (s.units.some((q) => q.seat === m)) say('Hay alguien dentro'); else { out.x = s.modules[m]!.x; out.y = s.modules[m]!.y; }
    return out;
  }
  if (d.kind === 'maquina') {
    const X = x + 2; let Y = y;
    while (Y < y + 72 && !t.solid(X, Y)) Y++;
    out.x = X; out.y = Y;
    if (!t.solid(X, Y)) say('Necesita suelo');
    let floor = 0, blocked = 0;
    for (let i = 0; i < d.w; i++) {
      const cx = X - d.w / 2 + i;
      if (cx < 0 || cx >= t.w) say('No cabe');
      if (t.solid(cx, Y) || t.solid(cx, Y + 3)) floor++;
      for (let j = 1; j <= d.h; j++) { const m = t.get(cx, Y - j); if (!isFree(m) && m !== M.COLUMN) { blocked++; if (FORT[m] || m === M.BEDROCK) say('No cabe'); } }
    }
    if (floor < d.w * (VEHICLE[d.type!] ? 0.25 : 0.6)) say('Necesita suelo');
    if (blocked > d.w * d.h * 0.3) say('No cabe');
    if (s.modules.some((m) => m.hp > 0 && Math.abs(m.x - X) < (m.w + d.w) / 2 && Y > m.y - m.h && Y - d.h < m.y)) say('Ya hay algo ahí');
    if (u.team === 0 ? X > s.gates[1] - 30 : X < s.gates[0] + 30) say('Territorio enemigo');
    if (s.modules.filter((m) => m.team === u.team && m.type === d.type && m.hp > 0).length >= d.max) say('Máximo alcanzado');
  } else {
    const x0 = x - Math.floor(d.w / 2 / GRID) * GRID, y0 = y - Math.floor(d.h / 2 / GRID) * GRID;
    out.x = x0; out.y = y0;
    let want = 0, touch = false, body = false;
    const put = (X: number, Y: number, m: number): boolean => {
      if (X < 0 || X >= t.w || Y < 0 || Y >= t.h || !isFree(t.get(X, Y)) || s.moduleCovers(X, Y)) return false;
      if (m !== M.COLUMN && m !== M.PLATFORM && m !== M.LADDER && s.units.some((q) => q.alive && Math.abs(X + 0.5 - q.x) < 5.5 && Y >= q.y - UNIT_H && Y < q.y && (q.team !== u.team || (m !== M.DOOR0 && m !== M.DOOR1)))) body = true;
      out.cells.push(X, Y, m);
      if (!touch) for (const n of [t.get(X - 1, Y), t.get(X + 1, Y), t.get(X, Y - 1), t.get(X, Y + 1)]) if (!isFree(n)) touch = true;
      return true;
    };
    for (let i = 0; i < d.w; i++) for (let j = 0; j < d.h; j++) {
      let m = d.cell(flip ? d.w - 1 - i : i, j);
      if (!m) continue;
      if (m === DOOR) m = u.team === 0 ? M.DOOR0 : M.DOOR1;
      want++;
      if (!put(x0 + i, y0 + j, m) || !d.foot || j !== d.h - 1) continue;
      let k = 0; while (k < 16 && isFree(t.get(x0 + i, y0 + d.h + k))) k++;
      if (k < 16) for (let q = 0; q < k; q++) put(x0 + i, y0 + d.h + q, m);
    }
    if (out.cells.length / 3 < want * 0.4) say('No cabe');
    if (body) say('Hay alguien en medio');
    if (!touch) say('Necesita apoyo');
  }
  if (u.gold < d.price) say('Falta oro');
  return out;
}

export function build(s: Sim, u: Unit, id: number, flip: boolean, x: number, y: number): boolean {
  if (u.buildCd > 0) return false;
  const p = spot(s, u, id, flip, x, y), d = BUILDS[id], t = s.terrain;
  if (p.deny || !d) return false;
  u.buildCd = 10; u.gold -= d.price;
  if (d.kind === 'quitar') {
    const m = s.modules[ownMachine(s, u.team, x, y)]!, q = BUILDS.find((b) => b.type === m.type)!;
    const hp = m.hp;
    m.hp = 0; m.gone = true; s.reward(u.id, Math.floor((q.price / 2) * (hp / m.max)), m.x, m.y - m.h);
    s.emit('build', m.x, m.y - m.h / 2, id, u.id, m.w);
    return true;
  }
  if (d.kind === 'maquina') {
    const [w, h, hp] = MACHINE_SIZE[d.type!]!;
    for (let i = 0; i < w; i++) for (let j = 1; j <= h; j++) { const X = Math.floor(p.x - w / 2) + i, Y = p.y - j; if (t.solid(X, Y)) t.set(X, Y, M.AIR); }
    const mod = newModule(d.type!, u.team, p.x, p.y, w, h, hp, true);
    mod.aim = u.team === 0 ? -0.6 : -2.54159; mod.cd = VEHICLE[d.type!] ? 10 : 40; mod.owner = u.id;
    // Reaprovecha el hueco de una máquina destruida para que la lista no crezca sin límite.
    const old = s.modules.findIndex((m) => m.built && m.hp <= 0);
    if (old >= 0) { for (const q of s.units) if (q.seat === old) q.seat = -1; s.modules[old] = mod; } else s.modules.push(mod);
  } else for (let k = 0; k < p.cells.length; k += 3) {
    const X = p.cells[k]!, Y = p.cells[k + 1]!, m = p.cells[k + 2]!;
    t.set(X, Y, m); t.blue[Y * t.w + X] = m; // el kit de reparación también rehace lo construido
  }
  s.emit('build', d.kind === 'maquina' ? p.x : p.x + d.w / 2, d.kind === 'maquina' ? p.y - d.h / 2 : p.y + d.h / 2, id, u.id, Math.max(d.w, d.h));
  return true;
}
function ownMachine(s: Sim, team: number, x: number, y: number): number {
  return s.modules.findIndex((m) => m.built && m.hp > 0 && m.team === team && Math.abs(m.x - x) < m.w / 2 + 4 && y > m.y - m.h - 6 && y < m.y + 6);
}

// ───────────── Manejo de máquinas ─────────────
export const SEATED: readonly ModuleType[] = ['canon', 'mortero_fijo', 'ametralladora', 'helicoptero', 'zepelin', 'topo'];
/** Gravedad del obús y de la bala humana. */
export const SEAT_G = 0.13;
const PIVOT: Partial<Record<ModuleType, number>> = { canon: 12, mortero_fijo: 6, ametralladora: 12 };
const BARREL: Partial<Record<ModuleType, number>> = { canon: 18, mortero_fijo: 14, ametralladora: 14 };

/** Boca, ángulo y fuerza según el cursor. La distancia al cursor regula la fuerza en cañón y mortero. */
export function muzzle(m: Module, ax: number, ay: number): { x: number; y: number; a: number; v: number; g: number } {
  const px = m.x, py = m.y - PIVOT[m.type]!, dx = ax - px;
  let a = atan2(ay - py, dx);
  const right = dx >= 0, up = m.type === 'mortero_fijo' ? 0.6 : m.type === 'canon' ? 0.05 : -0.7;
  // Elevación mínima; el mortero solo dispara en parábola.
  const e = right ? -a : a + 3.14159 > 3.14159 ? -(3.14159 - a) : a + 3.14159;
  if (e < up) a = right ? -up : -3.14159 + up;
  const l = BARREL[m.type]!, v = m.type === 'ametralladora' ? 15 : clamp(len(ax - px, ay - py) / 20, 5, 14);
  return { x: px + cos(a) * l, y: py + sin(a) * l, a, v, g: m.type === 'ametralladora' ? 0 : SEAT_G };
}
/** Máquina libre al alcance de la mano, o -1. */
export function nearSeat(s: Sim, u: Unit): number {
  let best = -1, bd = 99;
  s.modules.forEach((m, i) => {
    if (m.hp <= 0 || m.team !== u.team || !SEATED.includes(m.type) || Math.abs(m.y - u.y) > 20 || s.units.some((q) => q.seat === i)) return;
    const d = Math.abs(m.x - u.x);
    if (d < bd && d < Math.max(26, m.w / 2 + 6)) { bd = d; best = i; }
  });
  return best;
}

export function stepSeat(s: Sim, u: Unit, inp: Input): void {
  const m = s.modules[u.seat];
  if (m && m.hp > 0 && VEHICLE[m.type]) { driveVehicle(s, u, m, inp); return; }
  const use = !!(inp.b & BTN.USE), jump = !!(inp.b & BTN.JUMP);
  if (!m || m.hp <= 0 || (use && !u.useHeld) || (jump && !u.jumpHeld)) { u.seat = -1; u.useHeld = use; u.jumpHeld = true; u.fireHeld = true; return; }
  u.useHeld = use; u.jumpHeld = jump; u.seatT++;
  const z = muzzle(m, u.ax, u.ay), left = cos(z.a) < 0;
  m.aim = z.a; u.aim = z.a; u.facing = left ? -1 : 1;
  u.x = m.type === 'canon' ? m.x : m.x + (left ? 12 : -12); u.y = m.y; u.vx = 0; u.vy = 0; u.ground = true; u.jet = false;
  const fire = !!(inp.b & BTN.FIRE), edge = fire && !u.fireHeld;
  u.fireHeld = fire;
  if (m.cd > 0 || !fire) return;
  if (m.type === 'canon') {
    if (!edge) return;
    m.cd = 200; u.seat = -1; u.fly = 1; u.x = z.x; u.y = z.y + MID; u.vx = cos(z.a) * z.v; u.vy = sin(z.a) * z.v; u.ground = false; u.seenT = s.tick;
    s.emit('launch', z.x, z.y, W.BALA, u.id, z.a);
  } else if (m.type === 'mortero_fijo') {
    m.cd = 170; u.seenT = s.tick;
    spawnProj(s, P.SHELL, z.x, z.y, cos(z.a) * z.v, sin(z.a) * z.v, { owner: u.id, team: u.team, w: W.MORTERO_FIJO, sever: 1.8 }, W.MORTERO_FIJO);
    s.emit('shot', z.x, z.y, W.MORTERO_FIJO, u.id, z.a);
  } else {
    m.cd = 5; m.heat += 7; u.seenT = s.tick;
    if (m.heat > 230) { m.cd = 130; m.heat = 0; s.emit('steam', m.x, m.y - 14); }
    const a = z.a + s.rng.range(-0.045, 0.045);
    spawnProj(s, P.BULLET, z.x, z.y, cos(a) * z.v, sin(a) * z.v, { owner: u.id, team: u.team, w: W.NIDO, sever: 1 }, W.NIDO);
    s.emit('shot', z.x, z.y, W.NIDO, u.id, a);
  }
}

/** Vuelo de bala humana: se corrige un poco con A/D y se corta con el salto. */
export function stepFly(s: Sim, u: Unit, inp: Input): void {
  const t = s.terrain, jump = !!(inp.b & BTN.JUMP);
  u.fly++;
  u.vx += ((inp.b & BTN.RIGHT ? 1 : 0) - (inp.b & BTN.LEFT ? 1 : 0)) * 0.04; u.vy = Math.min(u.vy + SEAT_G, 12);
  u.facing = u.vx < 0 ? -1 : 1; u.aim = atan2(u.vy, u.vx);
  if (jump && !u.jumpHeld && u.fly > 12) { u.fly = 0; u.vx *= 0.45; u.vy *= 0.4; u.jumpHeld = true; return; }
  u.jumpHeld = jump;
  const n = Math.ceil(Math.max(Math.abs(u.vx), Math.abs(u.vy), 1));
  for (let k = 0; k < n; k++) {
    const x = u.x + u.vx / n, y = u.y + u.vy / n, cy = y - MID;
    const wall = t.solidShot(x, cy, u.team) || t.solidShot(x + (u.vx > 0 ? 4 : -4), cy, u.team) || t.solidShot(x, cy + (u.vy > 0 ? 5 : -5), u.team);
    const hit = wall || x < 6 || x > t.w - 6 || moduleAt(s, x, cy, u.team, 5) >= 0 || s.units.some((e) => e.team !== u.team && touchUnit(s, e, x, cy, 7) > 0);
    if (hit) { land(s, u); return; }
    u.x = x; u.y = y;
  }
}
function land(s: Sim, u: Unit): void {
  const v = len(u.vx, u.vy), src: Src = { owner: u.id, team: u.team, w: W.BALA, sever: 1.8 }, was = u.protect;
  u.fly = 0; u.protect = 9999;
  const c = u.vx / (v + 0.01), n = u.vy / (v + 0.01);
  explode(s, u.x + c * 8, u.y - MID + n * 8, 18 + v * 0.9, 190, 85, src);
  u.protect = Math.max(was, 25);
  if (u.helmet) { u.helmet = false; s.emit('helmet', u.x, u.y - UNIT_H); } else u.hp = Math.max(1, u.hp - 18);
  ragdoll(s, u, 50, -u.vx * 0.18, -2.4);
}
