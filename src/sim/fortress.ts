import { BG, M } from './materials.ts';
import type { Terrain } from './terrain.ts';

/** Las cinco primeras vienen con la fortaleza; el resto las construyen los jugadores (ver build.ts). */
export type ModuleType = 'nucleo' | 'generador' | 'boveda' | 'cuartel' | 'torreta' | 'canon' | 'mortero_fijo' | 'ametralladora' | 'autotorreta' | 'extractor' | 'trampolin' | 'helicoptero' | 'zepelin' | 'topo';
/** [ancho, alto, vida] de lo que se construye. */
export const MACHINE_SIZE: Partial<Record<ModuleType, [number, number, number]>> = {
  canon: [28, 20, 420], mortero_fijo: [20, 14, 320], ametralladora: [20, 16, 340], autotorreta: [14, 16, 240], extractor: [20, 24, 280], trampolin: [24, 6, 130],
  helicoptero: [44, 24, 900], zepelin: [76, 38, 1800], topo: [28, 24, 1400],
};
export interface ModuleSpot { type: ModuleType; x: number; y: number }
/** Adorno que solo dibuja el cliente. */
export interface Decor { type: 'antorcha' | 'lampara' | 'estandarte' | 'bandera'; x: number; y: number }
/** Tramo de escalera de mano: centro, piso de arriba y piso de abajo. */
export interface Shaft { x: number; y0: number; y1: number }
export interface FortPlan { modules: ModuleSpot[]; spawn: [number, number]; gateX: number; decor: Decor[]; ladders: Shaft[] }
export interface FortDef { name: string; desc: string; traits: string[]; build: (b: Builder) => Omit<FortPlan, 'ladders'> }

/** Los planos están dibujados a escala 1; todo se construye un 30 % más grande. */
export const FORT_SCALE = 1.3;
export const FORT_W = 572;
/** Encaja en la rejilla estructural de 4 px: así ningún bloque queda con una fila suelta que cargue con todo el peso. */
const R = (v: number): number => Math.round((v * FORT_SCALE) / 4) * 4;

/** Construye la fortaleza `id` y devuelve el plano en píxeles reales. */
export function buildFort(t: Terrain, team: 0 | 1, id: number): FortPlan {
  const b = new Builder(t, team), p = FORTS[id]!.build(b);
  const s = <T extends { x: number; y: number }>(m: T): T => ({ ...m, x: R(m.x), y: R(m.y) });
  return { modules: p.modules.map(s), decor: p.decor.map(s), spawn: [R(p.spawn[0]), R(p.spawn[1])], gateX: R(p.gateX), ladders: b.ladders };
}

/** Dibuja en coordenadas de plano: x=0 es el borde del mapa, y=0 el suelo, y negativa hacia arriba. */
export class Builder {
  private readonly t: Terrain; readonly team: 0 | 1; readonly door: number; readonly ladders: Shaft[] = [];
  constructor(t: Terrain, team: 0 | 1) { this.t = t; this.team = team; this.door = team === 0 ? M.DOOR0 : M.DOOR1; }
  rect(x0: number, y0: number, x1: number, y1: number, m: number, bg = -1): void {
    const t = this.t;
    x0 = R(x0); y0 = R(y0); x1 = R(x1); y1 = R(y1);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const X = this.team === 0 ? x : t.w - 1 - x, Y = t.ground + y;
      t.set(X, Y, m);
      if (bg >= 0) t.bg[Y * t.w + X] = bg;
    }
  }
  /** Sala con paredes: las coordenadas son del interior. */
  room(x0: number, y0: number, x1: number, y1: number, wall: number, k: number, bg: number): void {
    this.rect(x0 - k, y0 - k, x1 + k, y1 + k, wall, bg);
    this.rect(x0, y0, x1, y1, M.AIR);
  }
  /** Escalera de mano de 8 px centrada en x, desde el piso y0 hasta el piso y1. `lid`: grosor de la trampilla que la cubre. */
  ladder(x: number, y0: number, y1: number, lid = 0): void {
    const t = this.t, cx = R(x); y0 = R(y0); y1 = R(y1);
    this.ladders.push({ x: cx, y0, y1 });
    for (let y = y0 + lid; y < y1; y++) for (let k = cx - 4; k < cx + 4; k++) t.set(this.team === 0 ? k : t.w - 1 - k, t.ground + y, M.LADDER);
  }
  /** Las ventanas son M.COLUMN: rejas que dejan pasar balas pero siguen sosteniendo el muro. Hueco vertical con trampilla de madera, que se atraviesa saltando o con S, y escalera hasta el piso `floor`. */
  hatch(x0: number, x1: number, y0: number, y1: number, floor: number): void {
    this.rect(x0, y0, x1, y1, M.AIR);
    this.rect(x0, y0, x1, y0 + 4, M.PLATFORM);
    this.ladder((x0 + x1) / 2, y0, floor, R(y0 + 4) - R(y0));
  }
  merlons(x0: number, x1: number, y: number, m: number): void {
    for (let x = x0; x + 6 <= x1; x += 12) this.rect(x, y - 5, x + 6, y, m);
  }
  columns(xs: number[], y0: number, y1: number): void { for (const x of xs) this.rect(x, y0, x + 8, y1, M.COLUMN); }
}

function ciudadela(b: Builder): Omit<FortPlan, 'ladders'> {
  const B = M.BRICK, g = BG.BRICK;
  // Gran salón cubierto: la azotea almenada del boceto.
  b.rect(0, -84, 384, 10, B, g);
  b.rect(10, -72, 384, 0, M.AIR);
  b.columns([64, 124, 190, 250, 316], -72, 0);
  b.merlons(6, 78, -84, B); b.merlons(212, 334, -84, B);
  b.hatch(338, 364, -84, -72, 0);
  // Torre del homenaje, tres pisos sobre el salón.
  b.rect(84, -216, 200, -84, B, g);
  b.rect(94, -122, 190, -84, M.AIR); b.rect(94, -164, 190, -130, M.AIR); b.rect(94, -206, 190, -172, M.AIR);
  b.columns([136], -122, -84); b.columns([136], -164, -130); b.columns([136], -206, -172);
  b.hatch(154, 180, -84, -72, 0); b.hatch(102, 128, -130, -122, -84); b.hatch(154, 180, -172, -164, -130); b.hatch(102, 128, -216, -206, -172);
  b.rect(190, -112, 200, -84, b.door);
  b.rect(190, -154, 200, -142, M.COLUMN); b.rect(190, -196, 200, -184, M.COLUMN);
  b.rect(84, -154, 94, -142, M.COLUMN);
  b.merlons(84, 200, -216, B); b.rect(100, -222, 130, -216, M.AIR);
  // Torre de la puerta.
  b.rect(376, -128, 424, 10, B, g);
  b.rect(386, -118, 412, -84, M.AIR); b.rect(386, -76, 412, 0, M.AIR);
  b.hatch(388, 410, -84, -76, 0);
  b.rect(376, -34, 386, 0, M.AIR);
  b.rect(376, -112, 386, -84, b.door);
  b.rect(412, -34, 424, 0, b.door);
  b.rect(412, -106, 424, -94, M.COLUMN);
  b.rect(418, -133, 424, -128, B);
  b.ladder(368, -128, -84); // de la azotea a la torreta, por fuera
  // Sótano y cámara blindada del núcleo.
  b.room(40, 24, 350, 62, B, 8, g);
  b.columns([96, 156, 216, 272], 24, 62);
  b.hatch(292, 318, 0, 24, 62);
  b.room(116, 88, 236, 132, M.METAL, 10, BG.METAL);
  b.hatch(190, 214, 62, 88, 132);
  return {
    modules: [
      { type: 'nucleo', x: 150, y: 132 }, { type: 'generador', x: 66, y: 62 }, { type: 'generador', x: 112, y: -84 },
      { type: 'boveda', x: 246, y: 62 }, { type: 'cuartel', x: 34, y: 0 }, { type: 'torreta', x: 400, y: -128 }, { type: 'torreta', x: 160, y: -216 },
    ],
    spawn: [140, 0], gateX: 424,
    decor: [
      { type: 'bandera', x: 142, y: -216 }, { type: 'bandera', x: 400, y: -128 }, { type: 'estandarte', x: 96, y: -64 }, { type: 'estandarte', x: 160, y: -64 }, { type: 'estandarte', x: 222, y: -64 }, { type: 'estandarte', x: 288, y: -64 },
      { type: 'antorcha', x: 48, y: -34 }, { type: 'antorcha', x: 112, y: -34 }, { type: 'antorcha', x: 176, y: -34 }, { type: 'antorcha', x: 238, y: -34 }, { type: 'antorcha', x: 304, y: -34 }, { type: 'antorcha', x: 398, y: -40 },
      { type: 'antorcha', x: 122, y: -100 }, { type: 'antorcha', x: 118, y: -144 }, { type: 'antorcha', x: 168, y: -186 }, { type: 'antorcha', x: 86, y: 40 }, { type: 'antorcha', x: 186, y: 40 }, { type: 'antorcha', x: 262, y: 40 }, { type: 'antorcha', x: 336, y: 40 },
      { type: 'lampara', x: 130, y: 89 }, { type: 'lampara', x: 178, y: 89 }, { type: 'lampara', x: 226, y: 89 },
    ],
  };
}

function bunker(b: Builder): Omit<FortPlan, 'ladders'> {
  const C = M.CONCRETE, g = BG.CONCRETE;
  b.rect(0, -56, 424, 10, C, g);
  b.rect(12, -42, 410, 0, M.AIR);
  b.rect(410, -34, 424, 0, b.door);
  b.columns([96, 190, 290], -42, 0);
  // Casamata superior.
  b.rect(290, -100, 390, -56, C, g); b.rect(302, -88, 378, -56, M.AIR);
  b.rect(378, -80, 390, -68, M.COLUMN); b.rect(290, -84, 302, -56, b.door);
  b.hatch(326, 352, -56, -42, 0); b.hatch(306, 328, -100, -88, -56);
  b.hatch(214, 240, -56, -42, 0);
  // Nivel 1, 2 y cámara del núcleo, conectados en zigzag.
  b.room(30, 26, 390, 64, C, 10, g); b.columns([110, 210, 300], 26, 64);
  b.hatch(350, 376, 0, 26, 64);
  b.room(60, 90, 310, 128, C, 10, g); b.columns([140, 220], 90, 128);
  b.hatch(66, 92, 64, 90, 128);
  b.room(140, 154, 264, 196, M.METAL, 12, BG.METAL);
  b.hatch(234, 258, 128, 154, 196);
  return {
    modules: [
      { type: 'nucleo', x: 168, y: 196 }, { type: 'generador', x: 48, y: 64 }, { type: 'generador', x: 290, y: 128 },
      { type: 'boveda', x: 170, y: 64 }, { type: 'cuartel', x: 36, y: 0 }, { type: 'torreta', x: 364, y: -100 }, { type: 'torreta', x: 120, y: -56 },
    ],
    spawn: [150, 0], gateX: 424,
    decor: [
      { type: 'bandera', x: 340, y: -100 }, { type: 'bandera', x: 60, y: -56 }, { type: 'estandarte', x: 70, y: -36 }, { type: 'estandarte', x: 262, y: -36 },
      ...[40, 130, 170, 270, 330, 390].map((x) => ({ type: 'lampara', x, y: -41 }) as const), ...[50, 90, 150, 190, 250, 330].map((x) => ({ type: 'lampara', x, y: 27 }) as const),
      ...[110, 180, 260].map((x) => ({ type: 'lampara', x, y: 91 }) as const), ...[155, 200].map((x) => ({ type: 'lampara', x, y: 155 }) as const), { type: 'lampara', x: 366, y: -87 },
    ],
  };
}

function aguja(b: Builder): Omit<FortPlan, 'ladders'> {
  const C = M.CONCRETE, g = BG.CONCRETE;
  b.rect(0, -58, 424, 10, C, g);
  b.rect(12, -46, 412, 0, M.AIR);
  b.rect(412, -34, 424, 0, b.door);
  b.columns([80, 150, 214, 282, 350], -46, 0);
  b.hatch(320, 346, -58, -46, 0);
  b.merlons(300, 318, -58, C); b.merlons(350, 424, -58, C);
  // Rascacielos de cinco plantas con el núcleo a media altura.
  b.rect(148, -286, 292, -58, C, g);
  const floors = [-58, -102, -146, -190, -234, -286];
  for (let i = 0; i < 5; i++) {
    b.rect(158, floors[i + 1]! + 8, 282, floors[i]!, M.AIR);
    if (i) b.rect(148, floors[i]!, 292, floors[i]! + 8, M.METAL);
    b.columns([216], floors[i + 1]! + 8, floors[i]!);
    if (i) b.rect(282, floors[i]! - 26, 292, floors[i]! - 14, M.COLUMN);
  }
  b.rect(158, -278, 282, -274, C);
  b.hatch(162, 186, -58, -46, 0); b.hatch(252, 276, -102, -94, -58); b.hatch(162, 186, -146, -138, -102);
  b.hatch(252, 276, -190, -182, -146); b.hatch(162, 186, -234, -226, -190); b.hatch(252, 276, -286, -274, -234);
  b.rect(282, -86, 292, -58, b.door);
  b.merlons(148, 292, -286, C); b.rect(250, -292, 278, -286, M.AIR);
  b.room(110, 26, 290, 64, C, 10, g); b.columns([190], 26, 64);
  b.hatch(236, 262, 0, 26, 64);
  return {
    modules: [
      { type: 'nucleo', x: 246, y: -146 }, { type: 'generador', x: 200, y: -58 }, { type: 'generador', x: 134, y: 64 },
      { type: 'boveda', x: 236, y: -234 }, { type: 'cuartel', x: 40, y: 0 }, { type: 'torreta', x: 190, y: -286 }, { type: 'torreta', x: 386, y: -58 },
    ],
    spawn: [110, 0], gateX: 424,
    decor: [
      { type: 'bandera', x: 220, y: -286 }, { type: 'bandera', x: 60, y: -58 }, { type: 'estandarte', x: 118, y: -40 }, { type: 'estandarte', x: 250, y: -40 },
      ...[40, 120, 200, 250, 300, 380].map((x) => ({ type: 'lampara', x, y: -45 }) as const), ...[-93, -137, -181, -225, -273].flatMap((y) => [200, 240].map((x) => ({ type: 'lampara', x, y }) as const)),
      ...[150, 220].map((x) => ({ type: 'lampara', x, y: 27 }) as const),
    ],
  };
}

export const FORTS: readonly FortDef[] = [
  { name: 'Ciudadela', desc: 'Azotea almenada, torre del homenaje y núcleo en un sótano blindado.', traits: ['Equilibrada', 'Ladrillo', 'Núcleo en el sótano'], build: ciudadela },
  { name: 'Búnker', desc: 'Casi todo está enterrado. Tres niveles de hormigón en zigzag.', traits: ['Muy resistente', 'Hormigón', 'Vulnerable a túneles'], build: bunker },
  { name: 'La Aguja', desc: 'Un rascacielos con el núcleo a media altura. Domina el mapa mientras siga en pie.', traits: ['Gran visión', 'Acero y hormigón', 'Se puede derribar por la base'], build: aguja },
];
