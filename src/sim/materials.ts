export const M = {
  AIR: 0, DIRT: 1, GRASS: 2, STONE: 3, GOLD: 4, BEDROCK: 5, BRICK: 6, WOOD: 7, METAL: 8,
  PLATFORM: 9, DOOR0: 10, DOOR1: 11, RUBBLE: 12, CONCRETE: 13, COLUMN: 14, LOOSE_DIRT: 15,
  /** Escalera de mano: se trepa, no frena nada y no sostiene lo que tiene encima. */ LADDER: 16, /** Sillería de las ruinas: de nadie, así que la rompe cualquiera. */ RUIN: 17,
} as const;

interface Mat { hp: number; cost: number; solid: boolean; loose?: boolean; fort?: boolean; burn?: boolean }
// hp: resistencia por píxel. cost: cuánto "cansa" cada bloque de voladizo (ver Terrain.updateSupport).
const T: Mat[] = [
  /* AIR     */ { hp: 0, cost: 0, solid: false },
  /* DIRT    */ { hp: 20, cost: 3, solid: true },
  /* GRASS   */ { hp: 20, cost: 3, solid: true },
  /* STONE   */ { hp: 90, cost: 2, solid: true },
  /* GOLD    */ { hp: 40, cost: 3, solid: true },
  /* BEDROCK */ { hp: 255, cost: 0, solid: true },
  /* BRICK   */ { hp: 78, cost: 5, solid: true, fort: true },
  /* WOOD    */ { hp: 46, cost: 5, solid: true, fort: true, burn: true },
  /* METAL   */ { hp: 169, cost: 4, solid: true, fort: true },
  /* PLATFORM*/ { hp: 39, cost: 4, solid: true, fort: true, burn: true },
  /* DOOR0   */ { hp: 143, cost: 4, solid: true, fort: true, burn: true },
  /* DOOR1   */ { hp: 143, cost: 4, solid: true, fort: true, burn: true },
  /* RUBBLE  */ { hp: 14, cost: 0, solid: true, loose: true },
  /* CONCRETE*/ { hp: 124, cost: 4, solid: true, fort: true },
  /* COLUMN  */ { hp: 78, cost: 4, solid: false, fort: true },
  /* LOOSE_D */ { hp: 10, cost: 0, solid: true, loose: true },
  /* LADDER  */ { hp: 40, cost: 3, solid: false, fort: true, burn: true },
  /* RUIN    */ { hp: 130, cost: 4, solid: true },
];
const tab = (f: (m: Mat) => number): Uint8Array => Uint8Array.from(T, f);
export const HP = tab((m) => m.hp);
export const COST = tab((m) => m.cost);
export const SOLID = tab((m) => +m.solid);
export const LOOSE = tab((m) => +!!m.loose);
export const FORT = tab((m) => +!!m.fort);
export const BURN = tab((m) => +!!m.burn);
/** Terreno natural. */
export const SOIL = Uint8Array.from(T, (_, m) => +(m === M.DIRT || m === M.GRASS || m === M.STONE || m === M.GOLD || m === M.BEDROCK));
/** Capas de fondo (paredes traseras). */
export const BG = { NONE: 0, EARTH: 1, BRICK: 2, CONCRETE: 3, METAL: 4, RUIN: 5 } as const;
