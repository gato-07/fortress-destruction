import type { MatchConfig } from './sim/sim.ts';

export interface RoomConfig { biome: number; forts: [number, number]; size: number; skill: number; gold: number }
export interface LobbyPlayer { id: number; name: string; team: 0 | 1 }
export type ClientMsg =
  | { t: 'create'; name: string } | { t: 'join'; name: string; room: string }
  | { t: 'team'; team: 0 | 1 } | { t: 'cfg'; cfg: RoomConfig } | { t: 'start' } | { t: 'again' }
  | { t: 'in'; b: number; x: number; y: number; c?: number[] } | { t: 'hash'; k: number; h: number };
/** Entrada compacta de un humano: [botones, x, y, órdenes?]. */
export type WireInput = [number, number, number, number[]?];
export type ServerMsg =
  | { t: 'lobby'; room: string; you: number; host: number; players: LobbyPlayer[]; cfg: RoomConfig }
  | { t: 'start'; cfg: MatchConfig; slot: number } | { t: 'f'; i: WireInput[]; l?: number[] }
  | { t: 'host'; host: number } | { t: 'desync' } | { t: 'err'; m: string };
/** El servidor marca el paso: 30 turnos por segundo, 2 ticks por turno. */
export const TURN_MS = 1000 / 30, TICKS_PER_TURN = 2, HASH_EVERY = 600, MAX_PER_TEAM = 4;
export const BOT_NAMES = ['Tornillo', 'Paca', 'Mostacho', 'Canela', 'Bisagra', 'Rocco', 'Lola', 'Chispa'];
