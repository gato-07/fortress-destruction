import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { attachRelay } from './relay.ts';

const root = fileURLToPath(new URL('../dist', import.meta.url)), port = Number(process.env.PORT ?? 8080);
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.woff': 'font/woff', '.svg': 'image/svg+xml' };
if (!existsSync(join(root, 'index.html'))) { console.error('Falta dist/. Ejecuta primero: npm run build'); process.exit(1); }

const server = createServer((req, res) => {
  let path = '';
  try { path = normalize(decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname)); } catch { res.writeHead(400).end(); return; }
  let file = join(root, path);
  if (path.endsWith(sep)) file = join(file, 'index.html');
  if (!file.startsWith(root + sep) || !existsSync(file) || !statSync(file).isFile()) { res.writeHead(404).end('No encontrado'); return; }
  res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' });
  createReadStream(file).pipe(res);
});
attachRelay(server);
server.listen(port, () => console.log(`FORTRESS DESTRUCTION en http://localhost:${port}`));
