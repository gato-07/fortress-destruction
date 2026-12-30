import { expect, it } from 'vitest';
import { soak } from './helpers.ts';

it('partida de bots sin estados imposibles', () => { expect(soak(21, [0, 2], 7200)).toBeGreaterThan(5); });
