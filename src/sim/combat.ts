import { Body, LIMB, SEVERABLE, STICKS } from './body.ts';
import { BURN, HP, LOOSE, M, SOIL } from './materials.ts';
import { atan2, clamp, cos, hash2, len, PI, sin, TAU } from './math.ts';
import type { Sim } from './sim.ts';
import { GUN, MID, pose, UNIT_H, type Unit } from './unit.ts';
import { ejectAll, riding, VEHICLE } from './vehicles.ts';
import { P, W, WEAPONS } from './weapons.ts';

/** Quién causa un daño. owner = -1 para torretas, meteoritos y accidentes. */
export interface Src { owner: number; team: number; w: number; sever: number }
export interface Projectile {
  id: number; type: number; x: number; y: number; vx: number; vy: number; ttl: number;
  src: Src; dmg: number; cell: number; knock: number; stuck: boolean; age: number; mode: number; /** Rebotes dados. */ n: number; /** Edad del último corte (sierras). */ cut: number; /** Ha rebotado en este tick. */ stopped?: boolean;
}
export const PROJ_G: Record<number, number> = {
  [P.BULLET]: 0, [P.FLAME]: 0.02, [P.GRENADE]: 0.16, [P.ROCKET]: 0.012, [P.SHELL]: 0.13, [P.PIERCE]: 0.05, [P.C4]: 0.16,
  [P.MINE]: 0.16, [P.BOMB]: 0.16, [P.NUKE]: 0.03, [P.HOLE]: 0, [P.METEOR]: 0.03, [P.LAUNCHED]: 0.12,
  [P.BOLT]: 0.05, [P.DISC]: 0.03, [P.GUIDED]: 0, [P.CLUSTER]: 0.16, [P.BOMBLET]: 0.16, [P.MOLOTOV]: 0.15, [P.DYNAMITE]: 0.17, [P.MICRO]: 0.02, [P.NAPALM]: 0.16,
};
export const BLAST_R: Record<number, number> = {
  [P.GRENADE]: 24, [P.LAUNCHED]: 20, [P.ROCKET]: 27, [P.SHELL]: 38, [P.PIERCE]: 34, [P.C4]: 32, [P.MINE]: 20, [P.BOMB]: 30, [P.NUKE]: 100, [P.METEOR]: 26, [P.HOLE]: 30,
  [P.BOLT]: 26, [P.GUIDED]: 30, [P.CLUSTER]: 18, [P.BOMBLET]: 15, [P.MOLOTOV]: 8, [P.DYNAMITE]: 46, [P.MICRO]: 16, [P.NAPALM]: 18,
};
/** Rebotan y esperan a que se consuma la mecha. */
const BOUNCY = new Set<number>([P.GRENADE, P.CLUSTER, P.DYNAMITE]);
/** Explotan también si se les acaba el tiempo en el aire. */
const FUSED = new Set<number>([P.GRENADE, P.CLUSTER, P.DYNAMITE, P.PIERCE, P.ROCKET, P.SHELL, P.GUIDED, P.MICRO, P.BOLT, P.MOLOTOV, P.BOMBLET]);
const px = new Float64Array(11), py = new Float64Array(11);

export function makeBody(s: Sim, u: Unit): Body {
  const b = new Body(s.newId(), u.team, u.id, u.limbs, 1500);
  pose(u, px, py);
  for (let i = 0; i < 11; i++) {
    let x = px[i]!, y = py[i]!;
    if (s.terrain.solid(x, y)) { x = u.x; y = u.y - MID; } // nunca nacer dentro de un muro
    b.x[i] = b.ox[i] = x; b.y[i] = b.oy[i] = y;
  }
  b.facing = u.facing; b.helmet = u.helmet; b.pack = u.pack > 0;
  b.push(u.vx, u.vy);
  return b;
}

export function ragdoll(s: Sim, u: Unit, ticks: number, ix = 0, iy = 0): void {
  if (!u.body) u.body = makeBody(s, u);
  u.downT = Math.max(u.downT, Math.round(ticks)); u.seat = -1; u.fly = 0; u.climb = false;
  const b = u.body;
  for (let i = 0; i < 11; i++) { const k = 0.6 + 0.7 * s.rng.next(); b.ox[i]! -= ix * k; b.oy[i]! -= iy * k; }
}

function flingLimb(s: Sim, from: Body, limb: number, ix: number, iy: number): void {
  const g = from.detach(limb, s.newId());
  if (!g) return;
  for (let i = 0; i < 11; i++) { const k = 0.5 + s.rng.next(); g.ox[i]! -= ix * k + s.rng.range(-0.8, 0.8); g.oy[i]! -= iy * k - s.rng.range(0.3, 1.6); }
  s.bodies.push(g);
  const p = STICKS.find((q) => q[3] === limb)![0];
  s.emit('sever', g.x[p]!, g.y[p]!, limb, from.unit);
}

function severAlive(s: Sim, u: Unit, limb: number, ix: number, iy: number): void {
  if (!(u.limbs & limb)) return;
  const tmp = u.body ?? makeBody(s, u);
  flingLimb(s, tmp, limb, ix, iy);
  u.limbs &= ~limb; u.bleed = Math.max(u.bleed, 420);
}

/** Aplica daño a un jugador. zone = máscara de extremidad, o 0 para explosiones (zona al azar). */
export function hurt(s: Sim, u: Unit, dmg: number, kx: number, ky: number, zone: number, src: Src): void {
  if (!u.alive || u.protect > 0 || dmg <= 0) return;
  if (riding(s, u)) { hurtModule(s, u.seat, dmg, src); return; }
  dmg *= 0.7; // ajuste global: que dé tiempo a asediar
  if (zone === LIMB.HEAD) {
    if (u.helmet) { u.helmet = false; if (u.body) u.body.helmet = false; dmg *= 0.35; zone = LIMB.TORSO; s.emit('helmet', u.x, u.y - UNIT_H); } else dmg *= 2.2;
  }
  if (u.pack > 0) {
    // La mochila para parte de lo que llega por la espalda y sufre con las explosiones y el fuego.
    const back = zone !== 0 && zone !== LIMB.LEG_L && zone !== LIMB.LEG_R && kx * u.facing > 0.05, p = back ? dmg : zone === 0 ? dmg * 0.6 : zone === LIMB.TORSO && !kx && !ky ? dmg * 0.25 : 0;
    if (back) dmg *= 0.6;
    if (p > 0) { hurtPack(s, u, p, src); if (!u.alive) return; }
  }
  const absorbed = Math.min(u.armor, dmg * 0.6);
  u.armor -= absorbed; dmg -= absorbed;
  u.hp -= dmg; u.stagger += dmg;
  if (src.owner >= 0 && src.owner !== u.id) { u.lastHitBy = src.owner; u.lastHitT = s.tick; u.lastHitW = src.w; }
  s.emit('hit', u.x, u.y - MID - 2, dmg, u.id, atan2(ky, kx));
  const k = len(kx, ky);
  let limb = zone;
  if (!limb) limb = SEVERABLE[s.rng.int(1, 4)]!;
  const li = SEVERABLE.indexOf(limb as 1);
  if (li >= 0 && u.limbs & limb) {
    u.limbHp[li]! -= dmg * src.sever;
    if (u.limbHp[li]! <= 0 && limb !== LIMB.HEAD) {
      const pair = limb & (LIMB.ARM_L | LIMB.ARM_R) ? u.arms() : u.legs();
      if (pair < 2) u.hp = Math.min(u.hp, 0); // perder la segunda es mortal
      else { severAlive(s, u, limb, kx * 0.6, ky * 0.6); s.reward(src.owner, 15, u.x, u.y - 24); }
    }
  }
  if (u.hp <= 0) { kill(s, u, kx, ky, zone, dmg, src); return; }
  if ((k > 2.2 || u.stagger > 42) && (u.immune === 0 || u.body)) {
    ragdoll(s, u, clamp(38 + dmg * 0.7 + k * 6, 40, 130), kx, ky);
    u.stagger = 0;
  } else if (!u.body) { u.vx += kx * 0.5; u.vy += ky * 0.4; }
}

/** Si la mochila cohete revienta, se pierde y lanza por los aires a quien la lleva. */
function hurtPack(s: Sim, u: Unit, dmg: number, src: Src): void {
  const x = u.x - u.facing * 6, y = u.y - MID;
  u.pack -= dmg; s.emit('spark', x, y, M.METAL);
  if (u.pack > 0) return;
  u.pack = 0; u.fuel = 0; u.jet = false; if (u.body) u.body.pack = false;
  s.emit('pack', x, y, u.id);
  explode(s, x, y + 6, 13, 40, 24, src.team === u.team ? { ...src, owner: u.id } : src);
}

export function kill(s: Sim, u: Unit, kx: number, ky: number, zone: number, dmg: number, src: Src): void {
  if (!u.alive) return;
  const b = u.body ?? makeBody(s, u);
  u.alive = false; u.body = null; u.seat = -1; u.climb = false; u.fly = 0; u.deaths++; u.hp = 0;
  for (let i = 0; i < 11; i++) { const k = 0.6 + 0.7 * s.rng.next(); b.ox[i]! -= kx * k; b.oy[i]! -= ky * k; }
  if (zone === LIMB.HEAD && (dmg > 45 || s.rng.chance(0.3 * src.sever))) flingLimb(s, b, LIMB.HEAD, kx, ky - 1);
  else if (zone === 0 || src.sever >= 2) {
    const p = clamp((dmg * src.sever) / 130, 0.1, 1);
    for (const l of SEVERABLE) if (s.rng.chance(p)) flingLimb(s, b, l, kx * 0.8, ky * 0.8);
  }
  b.ttl = 1500;
  s.bodies.push(b);
  const killer = src.owner >= 0 && src.owner !== u.id ? src.owner : s.tick - u.lastHitT < 480 ? u.lastHitBy : -1;
  const weapon = src.owner === killer ? src.w : killer >= 0 ? u.lastHitW : src.w;
  if (killer >= 0) { s.units[killer]!.kills++; s.reward(killer, 120, u.x, u.y - 28); }
  s.emit('kill', u.x, u.y - MID, killer, u.id, weapon);
  u.respawn = 300 + (s.moduleAlive(u.team, 'cuartel') ? 0 : 210);
  s.scoreKill(u.team);
}

export function hurtModule(s: Sim, i: number, dmg: number, src: Src): void {
  const m = s.modules[i]!;
  if (m.hp <= 0 || src.team === m.team || dmg <= 0) return;
  if (m.type === 'nucleo') dmg *= s.shieldFactor(m.team);
  dmg = Math.min(dmg, m.hp);
  m.hp -= dmg; m.hitT = s.tick;
  if (src.owner >= 0) { s.addGold(src.owner, dmg * 0.22); s.units[src.owner]!.demolition += dmg; }
  if (m.hp > 0) return;
  s.emit('module', m.x, m.y - m.h / 2, i, src.owner);
  const ride = VEHICLE[m.type] !== undefined;
  if (ride) ejectAll(s, i, src);
  s.reward(src.owner, ride ? 400 : m.built ? 80 : m.type === 'torreta' ? 150 : 350, m.x, m.y - m.h);
  if (m.type === 'boveda') for (const u of s.units) if (u.team !== m.team) s.addGold(u.id, 250);
  explode(s, m.x, m.y - m.h / 2, m.type === 'nucleo' ? 70 : ride ? 30 : m.built ? 14 : 20, 90, 40, { owner: -1, team: -1, w: src.w, sever: 1.5 }, m.type === 'nucleo' ? 2 : 1);
}

export function explode(s: Sim, x: number, y: number, r: number, power: number, dmg: number, src: Src, kind = 1): void {
  const res = s.terrain.blast(x, y, r, power);
  s.rewardBlast(src, res);
  s.emit('boom', x, y, r, kind);
  const R = r * 1.5 + 8;
  for (const u of s.units) {
    if (!u.alive || riding(s, u) || (src.team === u.team && src.owner !== u.id)) continue;
    const dx = u.x - x, dy = u.y - MID - y, d = len(dx, dy);
    if (d > R) continue;
    const f = 1 - d / R, k = (3 + r * 0.12) * (0.4 + f), n = d + 0.5;
    hurt(s, u, dmg * f * (u.id === src.owner ? 0.5 : 1) * 1.25, (dx / n) * k, (dy / n) * k - 1.5, 0, src);
  }
  s.modules.forEach((m, i) => {
    const dx = Math.max(0, Math.abs(x - m.x) - m.w / 2), dy = Math.max(0, y - m.y, m.y - m.h - y), d = len(dx, dy);
    if (d < R) hurtModule(s, i, dmg * (kind === 3 ? 3 : 1.2) * (1 - d / R), src);
  });
  for (const b of s.bodies.slice()) {
    b.impulseFrom(x, y, R, 4 + r * 0.08);
    if (len(b.x[2]! - x, b.y[2]! - y) < r * 0.8 && b.mask & LIMB.TORSO) for (const l of SEVERABLE) if (b.mask & l && s.rng.chance(0.3)) flingLimb(s, b, l, 0, -2);
  }
  for (const c of s.chunks) {
    const dx = c.x - x, dy = c.y - y, d = len(dx, dy) + 1;
    if (d < R) { const f = (1 - d / R) * 5; c.vx += (dx / d) * f; c.vy += (dy / d) * f - 0.5; c.va += s.rng.range(-0.1, 0.1); }
  }
}

function zoneAt(s: Sim, u: Unit, y: number): number {
  const rel = u.y - y;
  if (rel >= 19) return LIMB.HEAD;
  if (rel < 10.4) { const l = s.rng.chance(0.5) ? LIMB.LEG_L : LIMB.LEG_R; return u.limbs & l ? l : (LIMB.LEG_L | LIMB.LEG_R) ^ l; }
  if (s.rng.chance(0.35)) { const l = s.rng.chance(0.5) ? LIMB.ARM_L : LIMB.ARM_R; return u.limbs & l ? l : LIMB.TORSO; }
  return LIMB.TORSO;
}
/** Devuelve la zona alcanzada, o 0 si el punto no toca al jugador. */
export function touchUnit(s: Sim, u: Unit, x: number, y: number, pad = 0): number {
  if (!u.alive || riding(s, u)) return 0; // dentro de un vehículo, el blanco es el vehículo
  if (u.body) {
    const b = u.body;
    for (const [a, c, , m] of STICKS) {
      if (!(b.mask & m)) continue;
      if (len((b.x[a]! + b.x[c]!) / 2 - x, (b.y[a]! + b.y[c]!) / 2 - y) < 4 + pad) return m;
    }
    return 0;
  }
  if (Math.abs(x - u.x) > 5.2 + pad || y > u.y + pad || y < u.y - UNIT_H - 3 - pad) return 0;
  return zoneAt(s, u, y);
}
export function moduleAt(s: Sim, x: number, y: number, team: number, pad = 0): number {
  for (let i = 0; i < s.modules.length; i++) {
    const m = s.modules[i]!;
    if (m.hp > 0 && m.team !== team && Math.abs(x - m.x) <= m.w / 2 + pad && y <= m.y + pad && y >= m.y - m.h - pad) return i;
  }
  return -1;
}

export function spawnProj(s: Sim, type: number, x: number, y: number, vx: number, vy: number, src: Src, wid: number): Projectile {
  const w = WEAPONS[wid]!;
  const p: Projectile = { id: s.newId(), type, x, y, vx, vy, ttl: w.ttl, src, dmg: w.dmg, cell: w.cell, knock: w.knock, stuck: false, age: 0, mode: 0, n: 0, cut: -99 };
  s.projs.push(p);
  return p;
}

/** Usa el arma actual. Devuelve true si llegó a disparar. */
export function fire(s: Sim, u: Unit): boolean {
  const it = u.inv[u.cur];
  if (!it || u.cd > 0 || u.reload > 0) return false;
  const w = WEAPONS[it.id]!;
  if (w.kind === 'dig') { dig(s, u); return true; }
  if (w.mag && it.ammo <= 0) { startReload(u); if (it.rl === 0) { u.cd = 24; s.emit('empty', u.x, u.y - UNIT_H, w.id, u.id); } return false; }
  const oneArm = u.arms() < 2 ? 1 : 0;
  const c = cos(u.aim), n = sin(u.aim), sy = u.y - GUN;
  let mx = u.x + c * 9, my = sy + n * 9;
  if (s.terrain.solidShot(mx, my, u.team)) { mx = u.x; my = sy; }
  const src: Src = { owner: u.id, team: u.team, w: w.id, sever: w.sever };
  let used = true;
  switch (w.kind) {
    case 'bullet': case 'flame':
      for (let i = 0; i < w.pellets; i++) {
        const sp = w.spread * (oneArm ? 1.9 : 1) + (oneArm && w.heavy ? 0.05 : 0) + (u.ground ? 0 : 0.02);
        const a = u.aim + (s.rng.next() + s.rng.next() - 1) * sp, v = w.speed * (w.pellets > 1 || w.kind === 'flame' ? s.rng.range(0.85, 1.1) : 1);
        spawnProj(s, w.proj, mx, my, cos(a) * v + (w.kind === 'flame' ? u.vx * 0.5 : 0), sin(a) * v, src, w.id);
      }
      break;
    case 'proj': case 'place':
      for (let i = 0; i < w.pellets; i++) {
        const a = u.aim + (w.pellets > 1 ? (i / (w.pellets - 1) - 0.5) * 2 * w.spread : 0), v = w.speed * (w.pellets > 1 ? s.rng.range(0.85, 1.15) : 1);
        spawnProj(s, w.proj, mx, my, cos(a) * v + u.vx * 0.3, sin(a) * v + (BOUNCY.has(w.proj) || w.proj === P.MOLOTOV ? -0.6 : 0), src, w.id);
      }
      break;
    case 'saw': {
      const hx = u.x + c * 11, hy = sy + 2 + n * 11;
      s.rewardBlast(src, s.terrain.blast(hx, hy, 5, w.cell, 0, false, u.team));
      for (const e of s.units) { if (e.team === u.team) continue; const z = touchUnit(s, e, hx, hy, 5); if (z) hurt(s, e, w.dmg, c * w.knock, n * w.knock, z === LIMB.HEAD && s.rng.chance(0.6) ? LIMB.ARM_L : z, src); }
      const m = moduleAt(s, hx, hy, u.team, 5); if (m >= 0) hurtModule(s, m, w.dmg, src);
      break;
    }
    case 'tesla': tesla(s, u, mx, my, c, n, src); break;
    case 'beam': beam(s, u, mx, my, c, n, src); break;
    case 'push': sonic(s, u, mx, my, c, n, src); break;
    case 'melee': {
      const hx = u.x + c * 14, hy = sy + 3 + n * 14;
      const res = s.terrain.blast(hx, hy, 13, w.cell, 0.4, false, u.team);
      s.rewardBlast(src, res);
      for (const e of s.units) { if (e.team === u.team) continue; const z = touchUnit(s, e, hx, hy, 9); if (z) hurt(s, e, w.dmg, c * w.knock, n * w.knock - 2, z === LIMB.HEAD ? LIMB.TORSO : z, src); }
      const m = moduleAt(s, hx, hy, u.team, 8); if (m >= 0) hurtModule(s, m, w.dmg * 0.8, src);
      u.swing = 12; s.emit('slam', hx, hy, res.cells, u.id, u.aim);
      break;
    }
    case 'rail': rail(s, u, mx, my, c, n, src); break;
    case 'strike': {
      const x = clamp(u.ax, 20, s.terrain.w - 20);
      s.strikes.push({ type: w.proj, x, t: w.proj === P.NUKE ? 150 : w.proj === P.ORBITAL ? 100 : 70, n: w.proj === P.NUKE ? 1 : w.proj === P.ORBITAL ? 60 : 8, src });
      s.emit('siren', x, 0, w.proj, u.team);
      break;
    }
    case 'repair': {
      const d = len(u.ax - u.x, u.ay - u.y);
      used = d < 90 && s.terrain.repair(u.ax, u.ay, 15, (x, y) => s.occupied(x, y)) > 0;
      if (used) s.emit('repair', u.ax, u.ay);
      break;
    }
    case 'wall': {
      const f = u.facing, x0 = Math.floor(u.x + (f > 0 ? 9 : -19));
      let k = 0;
      for (let x = x0; x < x0 + 10; x++) for (let y = Math.floor(u.y) - 30; y < u.y + 8; y++) {
        const m = s.terrain.get(x, y);
        if ((m === M.AIR || LOOSE[m]) && !s.occupied(x, y)) { s.terrain.set(x, y, M.CONCRETE); k++; }
      }
      used = k > 0; if (used) s.emit('repair', x0 + 5, u.y - GUN);
      break;
    }
    default: return false;
  }
  if (!used) { u.cd = 8; return false; }
  u.cd = w.rof; u.seenT = s.tick;
  s.emit('shot', mx, my, w.id, u.id, u.aim);
  if (w.kind === 'proj' || w.kind === 'rail' || w.id === W.ESCOPETA || w.id === W.RECORTADA) {
    const k = w.id === W.RECORTADA ? 2.6 : 0.8;
    u.vx -= c * w.knock * k; if (!u.ground || k > 1) u.vy -= n * w.knock * k;
  }
  if (w.mag) { it.ammo--; if (it.ammo <= 0) startReload(u); } else if (w.pack) consume(u, it.id);
  return true;
}
export function consume(u: Unit, id: number): void {
  const i = u.inv.findIndex((q) => q.id === id);
  if (i < 0 || --u.inv[i]!.ammo > 0) return;
  u.inv.splice(i, 1);
  if (i < u.cur) u.cur--; else if (i === u.cur) u.cur = clamp(u.prev < u.inv.length ? u.prev : 1, 0, u.inv.length - 1);
}
export function startReload(u: Unit): void {
  const it = u.inv[u.cur]!, w = WEAPONS[it.id]!;
  if (!w.mag || u.reload > 0 || it.ammo >= w.mag || (w.stock && !it.res)) return;
  it.rl = Math.round(w.reload * (u.arms() < 2 ? 1.5 : 1));
}

export function dig(s: Sim, u: Unit): void {
  if (u.digCd > 0) return;
  const w = WEAPONS[u.owns(W.TALADRO) ? W.TALADRO : W.PICO]!;
  const c = cos(u.aim), n = sin(u.aim), x = u.x + c * 9, y = u.y - MID + n * 10;
  const src: Src = { owner: u.id, team: u.team, w: w.id, sever: w.sever };
  const res = s.terrain.blast(x, y, 12, w.cell, 0, false, u.team);
  // Segundo corte a la altura del cuerpo: el túnel siempre deja pasar al que cava.
  const body = s.terrain.blast(u.x + c * 5, u.y - MID + n * 4, 14, w.cell * 0.7, 0, false, u.team);
  res.cells += body.cells; res.gold += body.gold; res.fort[0] += body.fort[0]; res.fort[1] += body.fort[1];
  s.rewardBlast(src, res);
  u.digCd = w.rof; u.swing = Math.min(w.rof, 12);
  s.emit('dig', x + c * 5, y + n * 5, res.cells, res.gold, w.id);
  for (const e of s.units) { if (e.team === u.team) continue; const z = touchUnit(s, e, u.x + c * 13, y, 6); if (z) hurt(s, e, w.dmg, c * w.knock, n * w.knock - 0.4, z === LIMB.HEAD ? LIMB.TORSO : z, src); }
  const m = moduleAt(s, x + c * 4, y, u.team, 6);
  if (m >= 0) hurtModule(s, m, w.dmg * 0.18, src); // las herramientas abren camino; para romper maquinaria hacen falta armas
}

/** El misil guiado gira hacia el cursor de quien lo lanzó. */
function steer(s: Sim, p: Projectile): void {
  const u = s.units[p.src.owner];
  if (!u || !u.alive) return;
  const v = Math.min(len(p.vx, p.vy) + 0.03, 4.6), a = atan2(p.vy, p.vx);
  let d = atan2(u.ay - p.y, u.ax - p.x) - a;
  if (d > PI) d -= TAU; else if (d < -PI) d += TAU;
  const b = a + clamp(d, -0.075, 0.075);
  p.vx = cos(b) * v; p.vy = sin(b) * v;
}
function tesla(s: Sim, u: Unit, x: number, y: number, c: number, n: number, src: Src): void {
  const w = WEAPONS[W.TESLA]!, hit = new Set<number>();
  let fx = x, fy = y, reach = 150, dmg = w.dmg;
  for (let jump = 0; jump < 3; jump++) {
    let best: Unit | null = null, bd = reach;
    for (const e of s.units) {
      if (!e.alive || e.team === u.team || hit.has(e.id)) continue;
      const dx = e.x - fx, dy = e.y - MID - fy, d = len(dx, dy);
      if (d >= bd || (jump === 0 && d > 14 && (dx * c + dy * n) / d < 0.8) || !sees(s, fx, fy, e.x, e.y - MID, u.team)) continue;
      bd = d; best = e;
    }
    if (!best) break;
    hit.add(best.id);
    const tx = best.x, ty = best.y - MID;
    s.emit('arc', fx, fy, tx, ty); hurt(s, best, dmg, (tx > fx ? 1 : -1) * w.knock, -0.6, LIMB.TORSO, src);
    fx = tx; fy = ty; reach = 95; dmg *= 0.75;
  }
  if (hit.size) return;
  // Sin nadie a tiro descarga contra lo primero que encuentre.
  let i = 0, m = -1;
  for (; i < 110; i += 3) { m = moduleAt(s, x + c * i, y + n * i, u.team, 3); if (m >= 0 || s.terrain.solidShot(x + c * i, y + n * i, u.team)) break; }
  s.emit('arc', x, y, x + c * i, y + n * i);
  if (m >= 0) hurtModule(s, m, w.dmg * 1.1, src); else s.rewardBlast(src, s.terrain.blast(x + c * i, y + n * i, 5, w.cell, 0, false, u.team));
}
function beam(s: Sim, u: Unit, x: number, y: number, c: number, n: number, src: Src): void {
  const w = WEAPONS[W.LASER]!;
  let i = 0;
  for (; i < 300; i += 2) {
    const X = x + c * i, Y = y + n * i;
    if (s.terrain.solidShot(X, Y, u.team)) { s.rewardBlast(src, s.terrain.blast(X + c * 2, Y + n * 2, 4, w.cell, 0, false, u.team)); break; }
    const m = moduleAt(s, X, Y, u.team);
    if (m >= 0) { hurtModule(s, m, w.dmg, src); break; }
    let z = 0;
    for (const e of s.units) if (e.team !== u.team && (z = touchUnit(s, e, X, Y, 1)) > 0) { hurt(s, e, w.dmg, c * w.knock, n * w.knock, z, src); break; }
    if (z) break;
  }
  s.emit('beam', x, y, x + c * i, y + n * i, u.team);
}
function sonic(s: Sim, u: Unit, x: number, y: number, c: number, n: number, src: Src): void {
  const w = WEAPONS[W.SONICO]!, R = 125;
  const cone = (px2: number, py2: number): number => { const dx = px2 - x, dy = py2 - y, d = len(dx, dy) + 0.01; return d > R || (d > 12 && (dx * c + dy * n) / d < 0.75) ? 0 : 1 - (d / R) * 0.6; };
  for (const e of s.units) {
    if (!e.alive || e.team === u.team || e.protect > 0) continue;
    const f = cone(e.x, e.y - MID);
    if (!f || !sees(s, x, y, e.x, e.y - MID, u.team)) continue;
    hurt(s, e, w.dmg, c * w.knock * f, n * w.knock * f - 1.8, LIMB.TORSO, src);
  }
  for (const p of s.projs) if (p.src.team !== u.team && !p.stuck && cone(p.x, p.y) > 0) {
    const v = len(p.vx, p.vy); p.vx = c * v; p.vy = n * v; p.src = { ...p.src, owner: u.id, team: u.team };
  }
  for (const b of s.bodies) { const f = cone(b.x[2]!, b.y[2]!); if (f) b.push(c * 4 * f, n * 4 * f - 1); }
  for (const k of s.chunks) { const f = cone(k.x, k.y); if (f) { k.vx += c * 4 * f; k.vy += n * 4 * f; } }
  for (let i = 14; i < R; i += 12) s.rewardBlast(src, s.terrain.blast(x + c * i, y + n * i, 6 + i * 0.16, w.cell, 0, false, u.team));
  s.emit('sonic', x, y, R, u.id, u.aim);
}
/** Un pulso del láser orbital: baja desde el cielo hasta lo primero que toque. */
export function orbital(s: Sim, k: { x: number; n: number; src: Src }): void {
  const t = s.terrain, x = k.x + sin(k.n * 0.21) * 16;
  let y = 0, m = -1;
  while (y < t.h - 1 && !t.solid(x, y)) { m = moduleAt(s, x, y, k.src.team, 5); if (m >= 0) break; y++; }
  if (m >= 0) hurtModule(s, m, WEAPONS[W.ORBITAL]!.dmg, k.src); else s.rewardBlast(k.src, t.blast(x, y + 3, 12, WEAPONS[W.ORBITAL]!.cell, 0));
  for (const e of s.units) if (e.alive && e.team !== k.src.team && Math.abs(e.x - x) < 13 && e.y < y + 16) hurt(s, e, 24, (e.x - x) * 0.2, -1.5, 0, k.src);
  s.emit('orbital', x, y, k.n);
}

function rail(s: Sim, u: Unit, x: number, y: number, c: number, n: number, src: Src): void {
  const w = WEAPONS[W.RAIL]!, hit = new Set<number>(), hm = new Set<number>();
  let i = 0;
  for (; i < 520; i += 2) {
    const X = x + c * i, Y = y + n * i;
    if (X < 0 || X > s.terrain.w || Y > s.terrain.h || s.terrain.get(X, Y) === M.BEDROCK) break;
    if (Y > 0 && i % 4 === 0) s.rewardBlast(src, s.terrain.blast(X, Y, 4, w.cell, 0));
    for (const e of s.units) if (e.team !== u.team && !hit.has(e.id)) { const z = touchUnit(s, e, X, Y, 2); if (z) { hit.add(e.id); hurt(s, e, w.dmg, c * w.knock, n * w.knock - 0.5, z, src); } }
    const m = moduleAt(s, X, Y, u.team, 2);
    if (m >= 0 && !hm.has(m)) { hm.add(m); hurtModule(s, m, w.dmg * 1.6, src); }
  }
  s.emit('rail', x, y, x + c * i, y + n * i);
}

/** Prende fuego: gotas que caen y arden en el suelo. */
function splashFire(s: Sim, p: Projectile, count: number, v: number): void {
  for (let i = 0; i < count; i++) {
    const f = spawnProj(s, P.FLAME, p.x, p.y - 3, s.rng.range(-v, v), s.rng.range(-v, 0.2), p.src, W.LLAMAS);
    f.ttl = s.rng.int(180, 420); f.n = 1;
  }
  s.emit('ignite', p.x, p.y, count);
}
function detonate(s: Sim, p: Projectile): void {
  p.ttl = 0;
  if (p.type === P.MOLOTOV) splashFire(s, p, 24, 2.6);
  if (p.type === P.NAPALM) splashFire(s, p, 16, 3.4);
  if (p.type === P.CLUSTER) for (let i = 0; i < 7; i++) spawnProj(s, P.BOMBLET, p.x, p.y - 4, (i - 3) * 0.85 + s.rng.range(-0.3, 0.3), s.rng.range(-4.4, -2.8), p.src, W.RACIMO).ttl = 300;
  explode(s, p.x, p.y, BLAST_R[p.type]!, p.cell, p.dmg, p.src, p.type === P.NUKE ? 3 : 1);
}
export function detonateC4(s: Sim, u: Unit): void {
  for (const p of s.projs) if (p.type === P.C4 && p.src.owner === u.id && p.ttl > 0 && p.age > 10) detonate(s, p);
}

export function stepProjectiles(s: Sim): void {
  const t = s.terrain, g = PROJ_G;
  for (const p of s.projs.slice()) {
    if (p.ttl <= 0) continue;
    p.age++; p.ttl--;
    if (p.type === P.HOLE && p.mode === 1) { stepHole(s, p); continue; }
    if (p.stuck) {
      if (!t.solid(p.x + 2, p.y) && !t.solid(p.x - 2, p.y) && !t.solid(p.x, p.y + 2) && !t.solid(p.x, p.y - 2)) { p.stuck = false; p.vx = 0; p.vy = 0; }
      if (p.type === P.BOLT && p.ttl <= 1) { detonate(s, p); continue; }
      if (p.type === P.MINE && p.age > 45 && s.units.some((u) => u.alive && u.team !== p.src.team && len(u.x - p.x, u.y - 8 - p.y) < 16)) detonate(s, p);
      continue;
    }
    if (p.ttl <= 0) { if (FUSED.has(p.type)) detonate(s, p); continue; }
    if (p.type === P.GUIDED) steer(s, p);
    if (p.type === P.HOLE && p.age > 45) { p.mode = 1; p.ttl = 170; continue; }
    if (p.type === P.PIERCE && p.mode > 0) { stepPierce(s, p); continue; }
    p.stopped = false; p.vy += g[p.type]!;
    if (p.type === P.FLAME) { if (p.n) p.vy += 0.1; p.vx *= 0.955; p.vy *= 0.955; }
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(p.vx), Math.abs(p.vy))));
    for (let k = 0; k < n && p.ttl > 0 && !p.stuck && !p.stopped && p.mode === 0; k++) advance(s, p, p.vx / n, p.vy / n);
    if (p.x < -40 || p.x > t.w + 40 || p.y > t.h || p.y < -900) p.ttl = 0;
  }
  s.projs = s.projs.filter((p) => p.ttl > 0);
}

function advance(s: Sim, p: Projectile, dx: number, dy: number): void {
  const t = s.terrain, sp = len(p.vx, p.vy) + 0.01;
  const explosive = p.type !== P.BULLET && p.type !== P.FLAME && p.type !== P.DISC;
  const passive = p.type === P.C4 || p.type === P.MINE;
  const nx = p.x + dx, ny = p.y + dy;
  if (!passive && !BOUNCY.has(p.type) && p.age - p.cut > 12) {
    for (const u of s.units) {
      if (u.team === p.src.team) continue;
      const z = touchUnit(s, u, nx, ny, p.type === P.FLAME ? 3 : 0);
      if (!z) continue;
      p.x = nx; p.y = ny;
      if (explosive) { impact(s, p); return; }
      if (p.type === P.FLAME) { if (p.mode === 0) { hurt(s, u, p.dmg, 0, 0, LIMB.TORSO, p.src); u.burn = 150; u.burnBy = p.src.owner; } p.ttl = 0; return; }
      if (p.type === P.DISC) { p.cut = p.age; hurt(s, u, p.dmg, (p.vx / sp) * p.knock, -0.8, z === LIMB.HEAD || s.rng.chance(0.4) ? z : SEVERABLE[s.rng.int(1, 4)]!, p.src); return; }
      hurt(s, u, p.dmg, (p.vx / sp) * p.knock, (p.vy / sp) * p.knock - p.knock * 0.2, z, p.src);
      p.ttl = 0; return;
    }
    const m = moduleAt(s, nx, ny, p.src.team);
    if (m >= 0) {
      p.x = nx; p.y = ny;
      if (p.type === P.DISC) { hurtModule(s, m, p.dmg, p.src); p.cut = p.age; p.vx *= -0.8; p.vy = -p.vy - 0.5; s.emit('spark', nx, ny, M.METAL); return; }
      p.ttl = Math.min(p.ttl, 1);
      if (explosive) { impact(s, p); return; }
      hurtModule(s, m, p.dmg, p.src); s.emit('spark', nx, ny, M.METAL); p.ttl = 0; return;
    }
  }
  const team = p.type === P.METEOR ? -1 : p.src.team;
  const solid = (x: number, y: number): boolean => (passive ? t.solid(x, y) : t.solidShot(x, y, team));
  if (!solid(nx, ny)) { p.x = nx; p.y = ny; return; }
  if (p.type === P.BULLET) {
    const m = t.get(nx, ny);
    s.rewardBlast(p.src, t.blast(nx, ny, p.cell > 40 ? 2.6 : 1.7, p.cell * 1.6, 0, false, p.src.team));
    s.emit('spark', p.x, p.y, m); p.ttl = 0; return;
  }
  if (p.type === P.DISC) {
    s.rewardBlast(p.src, t.blast(nx, ny, 4, p.cell, 0, false, p.src.team));
    const bx = solid(p.x + dx, p.y), by = solid(p.x, p.y + dy);
    if (bx || !by) p.vx *= -0.92; if (by || !bx) p.vy *= -0.92;
    s.emit('spark', p.x, p.y, M.METAL);
    if (++p.n > 7) p.ttl = 0; else p.cut = Math.min(p.cut, p.age - 8);
    p.stopped = true; return;
  }
  if (p.type === P.FLAME) {
    s.rewardBlast(p.src, t.blast(nx, ny, 4, p.cell, 0, true, p.src.team));
    const bx = solid(p.x + dx, p.y), by = solid(p.x, p.y + dy);
    if (bx) p.vx *= -0.2; if (by) p.vy *= -0.2;
    p.ttl -= p.n ? 1 : BURN[t.get(nx, ny)] ? 1 : 3; p.mode = 0;
    return;
  }
  if (BOUNCY.has(p.type)) {
    if (solid(p.x + dx, p.y)) p.vx *= -0.45;
    if (solid(p.x, p.y + dy)) { p.vy *= -0.4; p.vx *= 0.75; }
    if (sp > 1.2) s.emit('clink', p.x, p.y);
    p.mode = 0; return;
  }
  if (passive) { p.stuck = true; const l = len(dx, dy) + 1e-6; p.vx = (dx / l) * 1.6; p.vy = (dy / l) * 1.6; s.emit('clink', p.x, p.y); return; }
  if (p.type === P.BOLT) { p.stuck = true; p.ttl = 38; const l = len(dx, dy) + 1e-6; p.vx = (dx / l) * 1.6; p.vy = (dy / l) * 1.6; s.emit('clink', p.x, p.y); return; }
  if (p.type === P.PIERCE) { p.mode = 1; const v = 2.6 / sp; p.vx *= v; p.vy *= v; return; }
  impact(s, p);
}
function impact(s: Sim, p: Projectile): void {
  if (p.type === P.HOLE) { p.mode = 1; p.ttl = 170; } else detonate(s, p);
}

function stepPierce(s: Sim, p: Projectile): void {
  p.mode++;
  p.x += p.vx; p.y += p.vy;
  s.rewardBlast(p.src, s.terrain.blast(p.x, p.y, 5, 150, 0));
  if (p.mode % 4 === 0) s.emit('dig', p.x, p.y, 12, 0, W.TALADRO);
  if (p.mode > 34 || moduleAt(s, p.x, p.y, p.src.team, 3) >= 0 || s.terrain.get(p.x, p.y) === M.BEDROCK) detonate(s, p);
}

function stepHole(s: Sim, p: Projectile): void {
  const R = 95, k = p.ttl < 20 ? 1.5 : 1, eat = Math.min(44, 8 + (170 - p.ttl) * 0.3);
  for (const u of s.units) {
    if (!u.alive || riding(s, u) || (u.team === p.src.team && u.id !== p.src.owner)) continue;
    const dx = p.x - u.x, dy = p.y - (u.y - MID), d = len(dx, dy) + 1;
    if (d > R) continue;
    const f = (1 - d / R) * 0.7 * k;
    if (d < 60 && u.immune === 0) ragdoll(s, u, 30);
    if (u.body) for (let i = 0; i < 11; i++) { u.body.ox[i]! -= (dx / d) * f; u.body.oy[i]! -= (dy / d) * f; } else { u.vx += (dx / d) * f; u.vy += (dy / d) * f; }
    if (d < 16 && p.age % 6 === 0) hurt(s, u, 14, 0, 0, 0, p.src);
  }
  for (const b of s.bodies) for (let i = 0; i < 11; i++) {
    const dx = p.x - b.x[i]!, dy = p.y - b.y[i]!, d = len(dx, dy) + 1;
    if (d < R) { b.ox[i]! -= (dx / d) * 0.6; b.oy[i]! -= (dy / d) * 0.6; if (d < 7) b.ttl = Math.min(b.ttl, 8); }
  }
  for (const c of s.chunks) {
    const dx = p.x - c.x, dy = p.y - c.y, d = len(dx, dy) + 1;
    if (d < R * 1.3) { c.vx += (dx / d) * 0.5; c.vy += (dy / d) * 0.6; if (d < 14) c.dead = true; }
  }
  for (const q of s.projs) if (q !== p && !q.stuck && q.type !== P.HOLE) { const dx = p.x - q.x, dy = p.y - q.y, d = len(dx, dy) + 1; if (d < R) { q.vx += (dx / d) * 0.4; q.vy += (dy / d) * 0.4; } }
  if (p.ttl % 5 === 0) {
    s.rewardBlast(p.src, s.terrain.blast(p.x, p.y, eat, p.cell));
    s.modules.forEach((m, i) => { const d = len(m.x - p.x, m.y - m.h / 2 - p.y); if (d < eat + 12) hurtModule(s, i, 14, p.src); });
  }
  if (p.ttl === 0) explode(s, p.x, p.y, 34, 150, 60, p.src, 2);
}

/** Trozo de estructura cayendo. */
export interface Chunk {
  id: number; x: number; y: number; vx: number; vy: number; a: number; va: number;
  w: number; h: number; cells: Uint8Array; n: number; pts: number[]; hits: number; dead: boolean; hurt: number[]; src: Src; age: number;
}
export function stepChunks(s: Sim): void {
  const t = s.terrain;
  for (const c of s.chunks) {
    if (c.dead) continue;
    c.age++; c.vy = Math.min(c.vy + 0.2, 8.5); c.a += c.va;
    const v = len(c.vx, c.vy), n = Math.max(1, Math.ceil(v / 2)), co = cos(c.a), si = sin(c.a);
    let hit = false;
    for (let k = 0; k < n && !hit; k++) {
      const nx = c.x + c.vx / n, ny = c.y + c.vy / n;
      for (let i = 0; i < c.pts.length; i += 2) {
        const X = nx + c.pts[i]! * co - c.pts[i + 1]! * si, Y = ny + c.pts[i]! * si + c.pts[i + 1]! * co;
        // Solo frena lo que hace de suelo: rozar una pared no detiene la caída.
        if (t.solid(X, Y) && !t.solid(X, Y - 6)) { hit = true; break; }
      }
      if (!hit) { c.x = nx; c.y = ny; }
    }
    if (v > 2) {
      const r = Math.sqrt(c.n) * 0.6 + 3;
      for (const u of s.units) {
        if (!u.alive || riding(s, u) || c.hurt.includes(u.id) || Math.abs(u.x - c.x) > r + 4 || c.y < u.y - UNIT_H - 2 - r || c.y > u.y + r) continue;
        c.hurt.push(u.id);
        hurt(s, u, clamp(c.n * v * 0.022, 4, 85), c.vx * 0.6, c.vy * 0.5, 0, c.src);
      }
      s.modules.forEach((m, i) => {
        if (m.hp <= 0 || c.hurt.includes(-1 - i) || Math.abs(m.x - c.x) > m.w / 2 + r || c.y < m.y - m.h - r || c.y > m.y) return;
        c.hurt.push(-1 - i); hurtModule(s, i, Math.min(24, c.n * v * 0.012), c.src);
      });
    }
    if (hit) {
      if (v > 3 && c.hits < 2) {
        // El golpe agrieta lo que hay debajo: así una torre atraviesa pisos al caer.
        // Sobre tierra solo se asienta: si no, cada trozo molería a los que ya se han posado.
        const low = c.y + Math.min(c.h, c.w) / 2;
        if (!SOIL[t.get(c.x, low + 3)]) t.blast(c.x, low, 4 + Math.sqrt(c.n) * 0.4, v * 9);
        s.emit('thud', c.x, c.y, c.n);
        c.vy *= -0.18; c.vx = c.vx * 0.5 + s.rng.range(-0.7, 0.7); c.va = s.rng.range(-0.08, 0.08); c.hits++;
      } else { settle(s, c); c.dead = true; }
    }
    if (c.age > 900 || c.y > t.h || c.x < -30 || c.x > t.w + 30) c.dead = true;
  }
  s.chunks = s.chunks.filter((c) => !c.dead);
}
/** En qué se queda cada material al posarse; lo que no aparece se hace escombro. */
const LANDS: Partial<Record<number, number>> = {
  [M.DIRT]: M.DIRT, [M.GRASS]: M.DIRT, [M.STONE]: M.STONE, [M.GOLD]: M.GOLD, [M.BRICK]: M.BRICK, [M.CONCRETE]: M.CONCRETE, [M.METAL]: M.METAL, [M.RUIN]: M.RUIN,
  [M.WOOD]: M.WOOD, [M.PLATFORM]: M.WOOD, [M.DOOR0]: M.WOOD, [M.DOOR1]: M.WOOD,
};
/** El trozo se posa: el centro conserva forma y material, agrietado; los bordes se deshacen en escombro y polvo. */
function settle(s: Sim, c: Chunk): void {
  const t = s.terrain, co = cos(c.a), si = sin(c.a), R = Math.ceil(Math.sqrt(c.w * c.w + c.h * c.h) / 2) + 1, W0 = t.w;
  s.emit('thud', c.x, c.y, c.n);
  const near = s.units.filter((u) => u.alive && Math.abs(u.x - c.x) < R + 8 && Math.abs(u.y - MID - c.y) < R + 14);
  const busy = (x: number, y: number): boolean => s.moduleCovers(x, y) || near.some((u) => Math.abs(x + 0.5 - u.x) < 6 && y >= u.y - UNIT_H - 1 && y < u.y);
  const kept: number[] = [], loose: number[] = [], whole = c.n >= 48, x0 = Math.floor(c.x) - R, y0 = Math.floor(c.y) - R;
  // Se recorre el destino y no el origen: así un trozo girado no queda lleno de agujeros.
  for (let y = y0 + R * 2; y >= y0; y--) for (let x = x0; x <= x0 + R * 2; x++) {
    const dx = x + 0.5 - c.x, dy = y + 0.5 - c.y, i = Math.floor(dx * co + dy * si + c.w / 2), j = Math.floor(dy * co - dx * si + c.h / 2);
    if (i < 0 || j < 0 || i >= c.w || j >= c.h || x < 0 || x >= W0 || y < 0) continue;
    const m = c.cells[j * c.w + i]!;
    if (!m) continue;
    const ex = (2 * i + 1) / c.w - 1, ey = (2 * j + 1) / c.h - 1, to = LANDS[m];
    if (whole && to !== undefined && ex * ex + ey * ey + hash2(i >> 1, j >> 1, c.id) * 0.7 < 1.2) {
      const now = t.get(x, y);
      if ((now === M.AIR || LOOSE[now]) && !busy(x, y)) { t.set(x, y, to); t.hp[y * W0 + x] = Math.ceil(HP[to]! * 0.55); kept.push(x, y, to); }
    } else if (hash2(i, j, 3) < (SOIL[m] ? 0.75 : 0.4)) loose.push(x, y, m === M.DIRT || m === M.GRASS ? M.LOOSE_DIRT : M.RUBBLE);
  }
  if (!anchor(s, kept, busy)) for (let k = 0; k < kept.length; k += 3) t.set(kept[k]!, kept[k + 1]!, kept[k + 2] === M.DIRT ? M.LOOSE_DIRT : M.RUBBLE);
  for (let k = 0; k < loose.length; k += 3) {
    const x = loose[k]!; let y = loose[k + 1]!;
    for (let q = 0; q < 14 && t.get(x, y) !== M.AIR; q++) y--;
    if (y >= 0 && t.get(x, y) === M.AIR && !busy(x, y)) t.set(x, y, loose[k + 2]!);
  }
}
/** Calza lo posado contra el terreno firme: compacta los escombros y cierra las rendijas de debajo. */
function anchor(s: Sim, kept: readonly number[], busy: (x: number, y: number) => boolean): boolean {
  const t = s.terrain, seen = new Set<number>();
  let held = false;
  for (let k = 0; k < kept.length; k += 3) { // vienen de abajo arriba: el primero de cada columna es el más bajo
    const x = kept[k]!;
    if (seen.has(x)) continue;
    seen.add(x);
    let y = kept[k + 1]! + 1, air = 0;
    const y1 = y;
    for (; y < y1 + 28; y++) { const m = t.get(x, y); if (m === M.AIR ? ++air > 5 : !LOOSE[m]) break; }
    const m = t.get(x, y);
    if (m === M.AIR || LOOSE[m]) continue;
    held = true;
    for (let q = y1; q < y; q++) if (!busy(x, q)) { t.set(x, q, kept[k + 2]!); t.hp[q * t.w + x] = Math.ceil(HP[kept[k + 2]!]! * 0.55); }
  }
  return held;
}
/** Puntos de contacto del contorno de un trozo. */
export function outline(w: number, h: number, cells: Uint8Array): number[] {
  const all: number[] = [];
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    if (!cells[j * w + i]) continue;
    const edge = i === 0 || j === 0 || i === w - 1 || j === h - 1 || !cells[j * w + i - 1] || !cells[j * w + i + 1] || !cells[(j - 1) * w + i] || !cells[(j + 1) * w + i];
    if (edge) all.push(i - w / 2, j - h / 2);
  }
  const n = all.length / 2, step = Math.max(1, Math.floor(n / 24)), out: number[] = [];
  for (let k = 0; k < n; k += step) out.push(all[k * 2]!, all[k * 2 + 1]!);
  return out;
}
/** Línea de visión simple. */
export function sees(s: Sim, x0: number, y0: number, x1: number, y1: number, team: number): boolean {
  const d = len(x1 - x0, y1 - y0), n = Math.ceil(d / 3);
  for (let i = 1; i < n; i++) if (s.terrain.solidShot(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n, team)) return false;
  return true;
}
