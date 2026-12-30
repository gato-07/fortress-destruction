import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ALL_LIMBS, LIMB } from '../src/sim/body.ts';
import { explode, hurt, hurtModule } from '../src/sim/combat.ts';
import { M } from '../src/sim/materials.ts';
import { atan2, cos, sin } from '../src/sim/math.ts';
import { SUDDEN_DEATH } from '../src/sim/sim.ts';
import { BTN } from '../src/sim/unit.ts';
import { BEDROCK_Y } from '../src/sim/world.ts';
import { W } from '../src/sim/weapons.ts';
import { make, run } from './helpers.ts';

const src = (owner: number, team: number, sever = 1): { owner: number; team: number; w: number; sever: number } => ({ owner, team, w: W.COHETES, sever });

describe('determinismo', () => {
  it('la matemática propia coincide con la nativa', () => {
    for (let a = -20; a < 20; a += 0.37) { expect(sin(a)).toBeCloseTo(Math.sin(a), 6); expect(cos(a)).toBeCloseTo(Math.cos(a), 6); expect(atan2(sin(a), cos(a) * 3)).toBeCloseTo(Math.atan2(Math.sin(a), Math.cos(a) * 3), 5); }
  });
  it('la simulación no usa azar ni funciones que varían entre navegadores', () => {
    for (const f of readdirSync('src/sim')) expect(readFileSync(`src/sim/${f}`, 'utf8'), f).not.toMatch(/Math\.(random|sin|cos|tan|atan|atan2|acos|asin|pow|exp|log|hypot|cbrt)\b|\w \*\* \w|Date\.|performance\./);
  });
});

describe('terreno', () => {
  it('con el pico se abre un túnel transitable y se cobra el oro', () => {
    const s = make({ seed: 3 }), u = s.units[0]!;
    u.x = 700; u.y = 300; run(s, 80);
    const y = u.y;
    run(s, 700, (q) => ({ b: BTN.DIG | BTN.RIGHT, x: q.x + 40, y: q.y + 14 }));
    expect(u.y).toBeGreaterThan(y + 40); expect(u.x).toBeGreaterThan(710); expect(u.alive).toBe(true);
    let gx = -1, gy = -1;
    for (let i = 0; i < s.terrain.mat.length && gx < 0; i++) if (s.terrain.mat[i] === M.GOLD) { gx = i % s.terrain.w; gy = (i / s.terrain.w) | 0; }
    const r = s.terrain.blast(gx, gy, 6, 200, 0), g = u.gold;
    s.rewardBlast(src(0, 0), r);
    expect(r.gold).toBeGreaterThan(0); expect(u.gold).toBeGreaterThan(g);
  });
  it('la roca madre es indestructible y los escombros se posan', () => {
    const s = make(), t = s.terrain;
    explode(s, 900, BEDROCK_Y + 5, 60, 9999, 0, src(-1, -1));
    expect(t.get(900, BEDROCK_Y + 12)).toBe(M.BEDROCK);
    for (let x = 600; x < 620; x++) for (let y = 100; y < 110; y++) t.set(x, y, M.RUBBLE);
    run(s, 400);
    for (let x = 574; x < 656; x++) for (let y = 0; y < 330; y++) expect(t.get(x, y)).not.toBe(M.RUBBLE);
  });
  it('el kit repara según el plano', () => {
    const s = make(), t = s.terrain, u = s.units[0]!;
    const y = t.ground - 60;
    t.set(0, y, M.AIR); expect(t.get(0, y)).toBe(M.AIR);
    t.repair(2, y, 6, () => false);
    expect(t.get(0, y)).toBe(M.BRICK); expect(u.alive).toBe(true);
  });
});

describe('combate', () => {
  it('un impacto fuerte derriba y luego el jugador se levanta', () => {
    const s = make(), u = s.units[0]!; u.protect = 0;
    hurt(s, u, 20, 5, -3, LIMB.TORSO, src(1, 1, 0));
    expect(u.body).not.toBeNull();
    run(s, 260);
    expect(u.body).toBeNull(); expect(u.alive).toBe(true); expect(s.boxFree(u.x, u.y, 0)).toBe(true);
  });
  it('se pierde una extremidad, frena y la prótesis la devuelve', () => {
    const s = make({ startGold: 1000 }), u = s.units[0]!; u.protect = 0;
    hurt(s, u, 10, 0, 0, LIMB.LEG_L, src(1, 1, 20));
    expect(u.legs()).toBe(1); expect(s.bodies.some((b) => b.mask === LIMB.LEG_L)).toBe(true);
    expect(s.buy(u, W.BOTIQUIN)).toBe(true); expect(u.limbs).toBe(ALL_LIMBS);
  });
  it('un disparo letal a la cabeza decapita, da oro y se reaparece entero', () => {
    const s = make(), u = s.units[0]!, k = s.units[1]!; u.protect = 0;
    const g = k.gold;
    hurt(s, u, 90, 2, 0, LIMB.HEAD, src(1, 1, 2));
    expect(u.alive).toBe(false); expect(k.kills).toBe(1); expect(k.gold).toBe(g + 120);
    expect(s.bodies.some((b) => b.mask === LIMB.HEAD)).toBe(true);
    run(s, 330); expect(u.alive).toBe(true); expect(u.limbs).toBe(ALL_LIMBS);
  });
  it('los generadores protegen el núcleo y destruirlo gana la partida', () => {
    const s = make(), core = s.modules.findIndex((m) => m.team === 1 && m.type === 'nucleo');
    hurtModule(s, core, 100, src(0, 0)); expect(s.core(1).hp).toBeCloseTo(3360);
    s.modules.forEach((m, i) => { if (m.team === 1 && m.type === 'generador') hurtModule(s, i, 9999, src(0, 0)); });
    hurtModule(s, core, 100, src(0, 0)); expect(s.core(1).hp).toBeLessThan(3261);
    hurtModule(s, core, 9999, src(0, 0)); run(s, 1);
    expect(s.winner).toBe(0);
  });
  it('no se compra fuera de la fortaleza ni sin oro', () => {
    const s = make(), u = s.units[0]!;
    expect(s.buy(u, W.RAIL)).toBe(false); u.gold = 5000; u.x = 900; expect(s.buy(u, W.RAIL)).toBe(false); u.x = 100; expect(s.buy(u, W.RAIL)).toBe(true); expect(s.buy(u, W.RAIL)).toBe(false);
  });
});

it('la muerte súbita termina siempre la partida', () => {
  const s = make(); s.tick = SUDDEN_DEATH - 1;
  for (const m of s.modules) if (m.type === 'nucleo') m.hp = 60;
  run(s, 260);
  expect(s.winner).not.toBeNull();
});
