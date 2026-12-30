import type { Server } from 'node:http';
import { defineConfig } from 'vitest/config';
import { attachRelay } from './server/relay.ts';

// En desarrollo, el propio servidor de Vite atiende también las salas online.
export default defineConfig({
  base: './',
  // Sufijo propio para que `npm test` de la raíz del repositorio (otro juego) no recoja estas pruebas.
  // Node carga los .ts directamente: la simulación corre a velocidad real en las pruebas.
  test: { include: ['tests/*.prueba.ts'], testTimeout: 60000, experimental: { viteModuleRunner: false } },
  plugins: [{ name: 'salas-online', apply: 'serve', configureServer(s) { if (s.httpServer && !process.env.VITEST) { const off = attachRelay(s.httpServer as Server); s.httpServer.on('close', off); } } }],
});
