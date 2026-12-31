import type { Item } from './unit.ts';

export type Cat = 'herramienta' | 'arma' | 'explosivo' | 'apoyo' | 'mejora' | 'maquina';
export type Kind = 'dig' | 'bullet' | 'saw' | 'flame' | 'proj' | 'rail' | 'place' | 'strike' | 'repair' | 'wall' | 'upgrade' | 'tesla' | 'beam' | 'push' | 'melee' | 'machine';
export const P = {
  BULLET: 0, FLAME: 1, GRENADE: 2, ROCKET: 3, SHELL: 4, PIERCE: 5, C4: 6, MINE: 7, BOMB: 8, NUKE: 9, HOLE: 10, METEOR: 11, LAUNCHED: 12,
  BOLT: 13, DISC: 14, GUIDED: 15, CLUSTER: 16, BOMBLET: 17, MOLOTOV: 18, DYNAMITE: 19, MICRO: 20, NAPALM: 21, ORBITAL: 22,
} as const;

export interface Weapon {
  id: number; key: string; name: string; desc: string; cat: Cat; price: number; kind: Kind;
  dmg: number; /** daño por píxel de terreno */ cell: number; /** ticks entre disparos (60/s) */ rof: number;
  mag: number; reload: number; speed: number; spread: number; pellets: number; auto: boolean; ttl: number;
  /** facilidad para desmembrar */ sever: number; /** empuje */ knock: number;
  proj: number; /** unidades por compra; 0 = arma permanente */ pack: number;
  /** Disparos de reserva de las armas especiales; 0 = munición ilimitada. */ stock: number; /** arma de dos manos */ heavy: boolean;
}
const list: Weapon[] = [];
function w(key: string, name: string, cat: Cat, price: number, kind: Kind, desc: string, o: Partial<Weapon> = {}): number {
  const id = list.length;
  list.push({
    id, key, name, desc, cat, price, kind, dmg: 0, cell: 0, rof: 20, mag: 0, reload: 60, speed: 13, spread: 0, pellets: 1,
    auto: false, ttl: 60, sever: 1, knock: 0.6, proj: P.BULLET, pack: 0, stock: 0, heavy: false, ...o,
  });
  return id;
}

/** Catálogo. El orden define los identificadores que viajan por la red. */
export const W = {
  PICO: w('pico', 'Pico', 'herramienta', 0, 'dig', 'Cava túneles y extrae oro. Rápido en tierra, lento en piedra y obra. Siempre a mano con clic derecho.', { dmg: 24, cell: 10, rof: 14, auto: true, sever: 1.2, knock: 1.6 }),
  TALADRO: w('taladro', 'Taladro', 'herramienta', 350, 'dig', 'Cava el doble de rápido que el pico. El hormigón y el acero lo frenan.', { dmg: 9, cell: 5, rof: 4, auto: true, sever: 2, knock: 0.3 }),
  PISTOLA: w('pistola', 'Pistola', 'arma', 0, 'bullet', 'Fiable y gratuita.', { dmg: 15, cell: 16, rof: 10, mag: 12, reload: 55, speed: 13, spread: 0.025 }),
  REVOLVER: w('revolver', 'Revólver', 'arma', 250, 'bullet', 'Seis balas que pegan como un mazo.', { dmg: 36, cell: 45, rof: 24, mag: 6, reload: 85, speed: 16, spread: 0.015, sever: 1.6, knock: 1.6 }),
  ESCOPETA: w('escopeta', 'Escopeta', 'arma', 350, 'bullet', 'Arranca extremidades a corta distancia.', { dmg: 10, cell: 22, rof: 38, mag: 6, reload: 90, speed: 12, spread: 0.15, pellets: 8, ttl: 18, sever: 1.8, knock: 1, heavy: true }),
  RECORTADA: w('recortada', 'Recortada', 'arma', 550, 'bullet', 'Dos cañones a la vez. El retroceso te lanza hacia atrás: sirve para saltar.', { dmg: 11, cell: 26, rof: 16, mag: 2, reload: 80, speed: 11, spread: 0.26, pellets: 14, ttl: 13, sever: 2.2, knock: 1.5, heavy: true }),
  SUBFUSIL: w('subfusil', 'Subfusil', 'arma', 400, 'bullet', 'Cadencia alta para limpiar pasillos.', { dmg: 9, cell: 12, rof: 4, mag: 32, reload: 75, spread: 0.075, auto: true, ttl: 34, knock: 0.35 }),
  FUSIL: w('fusil', 'Fusil de asalto', 'arma', 750, 'bullet', 'Equilibrado a cualquier distancia.', { dmg: 16, cell: 20, rof: 7, mag: 30, reload: 85, speed: 15, spread: 0.035, auto: true, knock: 0.6, heavy: true }),
  FRANCO: w('franco', 'Francotirador', 'arma', 900, 'bullet', 'Un tiro a la cabeza la separa del cuerpo.', { dmg: 72, cell: 70, rof: 58, mag: 5, reload: 110, speed: 24, spread: 0.003, sever: 2, knock: 2.6, heavy: true }),
  MOTOSIERRA: w('motosierra', 'Motosierra', 'arma', 450, 'saw', 'Desmembramiento garantizado. Corta puertas de madera.', { dmg: 9, cell: 22, rof: 4, auto: true, sever: 3.5, knock: 0.25, heavy: true }),
  MAZO: w('mazo', 'Mazo demoledor', 'arma', 500, 'melee', 'Revienta muros y manda a volar a quien pille delante.', { dmg: 48, cell: 95, rof: 34, auto: true, sever: 1.4, knock: 6, heavy: true }),
  LLAMAS: w('llamas', 'Lanzallamas', 'arma', 650, 'flame', 'Incendia madera y soldados.', { dmg: 3, cell: 5, rof: 2, mag: 90, stock: 630, reload: 110, speed: 4.6, spread: 0.13, auto: true, ttl: 34, knock: 0, proj: P.FLAME, heavy: true }),
  MINIGUN: w('minigun', 'Minigun', 'arma', 1500, 'bullet', 'Muele muros enteros. Pesa: caminas más lento.', { dmg: 11, cell: 18, rof: 2, mag: 130, stock: 910, reload: 170, speed: 14, spread: 0.085, auto: true, knock: 0.3, heavy: true }),
  TESLA: w('tesla', 'Bobina Tesla', 'arma', 1200, 'tesla', 'El rayo busca al enemigo más cercano y salta a otros dos.', { dmg: 12, cell: 14, rof: 9, mag: 28, stock: 196, reload: 120, auto: true, sever: 0.6, knock: 0.9, heavy: true }),
  LASER: w('laser', 'Láser de corte', 'arma', 1700, 'beam', 'Haz continuo que funde el terreno y corta en línea recta.', { dmg: 5, cell: 26, rof: 3, mag: 80, stock: 560, reload: 140, auto: true, sever: 2.4, knock: 0.1, heavy: true }),
  SIERRAS: w('sierras', 'Lanzasierras', 'arma', 950, 'proj', 'Discos que rebotan por los pasillos cortando lo que encuentran.', { dmg: 34, cell: 40, rof: 30, mag: 5, stock: 35, reload: 110, speed: 8, proj: P.DISC, ttl: 200, sever: 4, knock: 1.2, heavy: true }),
  SONICO: w('sonico', 'Cañón sónico', 'arma', 850, 'push', 'Una onda que derriba enemigos, barre escombros y devuelve proyectiles.', { dmg: 9, cell: 14, rof: 50, mag: 4, stock: 28, reload: 110, sever: 0.2, knock: 6.5, heavy: true }),
  GRANADERO: w('granadero', 'Lanzagranadas', 'explosivo', 800, 'proj', 'Granadas que explotan al impactar en curva.', { dmg: 55, cell: 130, rof: 34, mag: 5, stock: 35, reload: 120, speed: 7, proj: P.LAUNCHED, sever: 1.4, heavy: true }),
  COHETES: w('cohetes', 'Lanzacohetes', 'explosivo', 1100, 'proj', 'La forma clásica de abrir una puerta.', { dmg: 85, cell: 170, rof: 48, mag: 3, stock: 21, reload: 140, speed: 5.5, proj: P.ROCKET, ttl: 260, sever: 1.6, heavy: true }),
  BALLESTA: w('ballesta', 'Ballesta explosiva', 'explosivo', 700, 'proj', 'El virote se clava y revienta un instante después.', { dmg: 70, cell: 150, rof: 44, mag: 1, stock: 23, reload: 55, speed: 11, proj: P.BOLT, ttl: 200, sever: 1.6, heavy: true }),
  ENJAMBRE: w('enjambre', 'Enjambre', 'explosivo', 1800, 'proj', 'Seis cohetes pequeños en abanico.', { dmg: 36, cell: 105, rof: 70, mag: 2, stock: 14, reload: 170, speed: 5, spread: 0.3, pellets: 6, proj: P.MICRO, ttl: 200, sever: 1.3, heavy: true }),
  GUIADO: w('guiado', 'Misil guiado', 'explosivo', 1900, 'proj', 'Sigue al cursor mientras vuela. Cuélalo por una ventana.', { dmg: 95, cell: 190, rof: 90, mag: 1, stock: 9, reload: 130, speed: 3.6, proj: P.GUIDED, ttl: 420, sever: 1.7, heavy: true }),
  MORTERO: w('mortero', 'Mortero', 'explosivo', 1300, 'proj', 'Parábola larga por encima de las murallas. Cráter enorme.', { dmg: 100, cell: 240, rof: 100, mag: 1, stock: 15, reload: 100, speed: 9.5, proj: P.SHELL, ttl: 600, sever: 1.8, heavy: true }),
  PERFORADOR: w('perforador', 'Rompebúnkeres', 'explosivo', 1500, 'proj', 'Se entierra en el terreno y explota dentro. Pensado para el núcleo.', { dmg: 95, cell: 200, rof: 110, mag: 1, stock: 11, reload: 110, speed: 7, proj: P.PIERCE, ttl: 300, sever: 1.6, heavy: true }),
  RAIL: w('rail', 'Cañón de riel', 'explosivo', 2200, 'rail', 'Un rayo que atraviesa todo en línea recta.', { dmg: 95, cell: 220, rof: 100, mag: 1, stock: 11, reload: 100, sever: 3, knock: 4, heavy: true }),
  GRANADA: w('granada', 'Granadas x3', 'explosivo', 120, 'proj', 'Rebotan y explotan a los 2 segundos. Tecla G.', { dmg: 65, cell: 140, rof: 30, speed: 6, proj: P.GRENADE, ttl: 120, pack: 3, sever: 1.4 }),
  RACIMO: w('racimo', 'Granadas de racimo x2', 'explosivo', 280, 'proj', 'Al explotar suelta siete bombas pequeñas.', { dmg: 45, cell: 110, rof: 30, speed: 6, proj: P.CLUSTER, ttl: 90, pack: 2, sever: 1.4 }),
  MOLOTOV: w('molotov', 'Cócteles molotov x3', 'explosivo', 160, 'proj', 'Deja el suelo ardiendo unos segundos. Ideal contra madera.', { dmg: 12, cell: 10, rof: 30, speed: 6.5, proj: P.MOLOTOV, ttl: 300, pack: 3, sever: 0.4 }),
  DINAMITA: w('dinamita', 'Dinamita x3', 'explosivo', 180, 'proj', 'La forma rápida de abrir una galería: arranca mucha tierra y poca obra.', { dmg: 60, cell: 100, rof: 30, speed: 4, proj: P.DYNAMITE, ttl: 150, pack: 3, sever: 1.6 }),
  C4: w('c4', 'C4 x2', 'explosivo', 220, 'place', 'Se pega a cualquier superficie. Detona todas con E.', { dmg: 120, cell: 250, rof: 20, speed: 3.5, proj: P.C4, ttl: 7200, pack: 2, sever: 2 }),
  MINA: w('mina', 'Minas x2', 'explosivo', 150, 'place', 'Explota cuando se acerca un enemigo.', { dmg: 80, cell: 110, rof: 20, speed: 2, proj: P.MINE, ttl: 7200, pack: 2, sever: 2.4 }),
  AEREO: w('aereo', 'Ataque aéreo', 'explosivo', 1600, 'strike', 'Ocho bombas sobre la posición del cursor.', { dmg: 75, cell: 190, rof: 60, proj: P.BOMB, pack: 1, sever: 1.6 }),
  NAPALM: w('napalm', 'Bombardeo de napalm', 'explosivo', 1500, 'strike', 'Una cortina de fuego sobre la posición del cursor.', { dmg: 40, cell: 60, rof: 60, proj: P.NAPALM, pack: 1, sever: 1 }),
  ORBITAL: w('orbital', 'Láser orbital', 'explosivo', 3200, 'strike', 'Un haz desde el cielo que perfora hacia abajo donde apuntes.', { dmg: 22, cell: 120, rof: 60, proj: P.ORBITAL, pack: 1, sever: 3 }),
  AGUJERO: w('agujero', 'Agujero negro', 'explosivo', 2600, 'proj', 'Devora terreno, estructuras y personas.', { dmg: 60, cell: 60, rof: 60, speed: 5, proj: P.HOLE, ttl: 200, pack: 1, sever: 3 }),
  NUCLEAR: w('nuclear', 'Misil nuclear', 'explosivo', 4500, 'strike', 'Suena la sirena, y luego ya no queda castillo.', { dmg: 260, cell: 420, rof: 60, proj: P.NUKE, pack: 1, sever: 3 }),
  REPARAR: w('reparar', 'Kit de reparación x6', 'apoyo', 140, 'repair', 'Reconstruye la fortaleza alrededor del cursor según el plano original.', { rof: 24, pack: 6 }),
  MURO: w('muro', 'Muro instantáneo x3', 'apoyo', 100, 'wall', 'Levanta un muro de hormigón delante de ti.', { rof: 30, pack: 3 }),
  BOTIQUIN: w('botiquin', 'Botiquín y prótesis', 'mejora', 110, 'upgrade', 'Recupera la vida y las extremidades perdidas.'),
  CHALECO: w('chaleco', 'Chaleco blindado', 'mejora', 250, 'upgrade', 'Absorbe el 60 % del daño hasta romperse (60 puntos).'),
  CASCO: w('casco', 'Casco', 'mejora', 130, 'upgrade', 'Anula un disparo a la cabeza.'),
  MOCHILA: w('mochila', 'Mochila cohete', 'mejora', 2000, 'upgrade', 'Mantén el salto en el aire para volar. Se conserva al morir, pero si la revientan a tiros explota y la pierdes.'),
  PROPULSOR: w('propulsor', 'Propulsores', 'mejora', 400, 'upgrade', 'Más combustible para la mochila cohete. Se compra después de ella, hasta 3 niveles.'),
  MERCENARIO: w('mercenario', 'Mercenario', 'mejora', 900, 'upgrade', 'Un soldado extra para tu equipo. Máximo 2 por bando.'),
  TORRETAS: w('torretas', 'Reconstruir torretas', 'mejora', 500, 'upgrade', 'Repara o repone las torretas de tu fortaleza.'),
  // Armas de las máquinas: no se venden, solo firman el daño.
  BALA: w('bala', 'Bala humana', 'maquina', 0, 'machine', '', { dmg: 85, cell: 190, sever: 1.8 }),
  MORTERO_FIJO: w('mortero_fijo', 'Mortero fijo', 'maquina', 0, 'machine', '', { dmg: 90, cell: 215, proj: P.SHELL, ttl: 700, sever: 1.8 }),
  NIDO: w('ametralladora', 'Ametralladora fija', 'maquina', 0, 'machine', '', { dmg: 15, cell: 24, speed: 15, ttl: 60, knock: 0.6 }),
  HELICOPTERO: w('helicoptero', 'Helicóptero', 'maquina', 0, 'machine', '', { dmg: 13, cell: 20, speed: 15, ttl: 40, knock: 0.6 }),
  ZEPELIN: w('zepelin', 'Zepelín', 'maquina', 0, 'machine', '', { dmg: 11, cell: 16, speed: 15, ttl: 34, knock: 0.5 }),
  TOPO: w('topo', 'Topo mecánico', 'maquina', 0, 'machine', '', { dmg: 13, cell: 13, sever: 2.4 }),
} as const;
export const WEAPONS: readonly Weapon[] = list;
export const MAX_MERCS = 2;
/** Rellenar un arma especial cuesta esta parte de su precio. */
export const AMMO_PRICE = 0.3;
export function newItem(id: number): Item { const q = WEAPONS[id]!; return { id, ammo: q.pack || q.mag, rl: 0, ...(q.stock ? { res: q.stock } : {}) }; }
/** Recarga: las armas normales llenan el cargador; las especiales, lo que quede en la reserva. */
export function fill(it: Item): void {
  const q = WEAPONS[it.id]!;
  if (!q.stock) { it.ammo = q.mag; return; }
  const k = Math.min(q.mag - it.ammo, it.res!);
  it.ammo += k; it.res! -= k;
}
/** ¿Le queda algo que disparar? */
export const loaded = (it: Item): boolean => !WEAPONS[it.id]!.stock || it.ammo + it.res! > 0;
