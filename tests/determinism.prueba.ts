import { expect, it } from 'vitest';
import { bots, make } from './helpers.ts';

it('misma semilla, misma partida', () => {
  const play = (seed: number): number => { const s = make({ seed, forts: [1, 2], startGold: 3000, players: bots(2) }); for (let i = 0; i < 1500; i++) s.step([]); return s.hash(); };
  expect(play(9)).toBe(play(9));
  expect(play(9)).not.toBe(play(10));
});
