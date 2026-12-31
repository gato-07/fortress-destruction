import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

// Dos navegadores solo simulan lo mismo si comparten simulación y protocolo: la sala rechaza otras huellas.
const hash = createHash('sha256');
for (const f of [...readdirSync('src/sim').sort().map((n) => `src/sim/${n}`), 'src/protocol.ts', 'src/net/room.ts', 'src/net/wire.ts']) hash.update(readFileSync(f, 'utf8').replaceAll('\r', ''));

export default defineConfig({
  base: './',
  define: { __VERSION__: JSON.stringify(hash.digest('hex').slice(0, 12)) },
  // Node carga los .ts directamente: la simulación corre a velocidad real en las pruebas.
  test: { include: ['tests/*.prueba.ts'], testTimeout: 60000, experimental: { viteModuleRunner: false } },
});
