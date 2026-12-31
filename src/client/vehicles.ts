import type { Module } from '../sim/sim.ts';
import { vehicleGun } from '../sim/vehicles.ts';
import { canvas, TEAM } from './sprites.ts';

// Dibujo de los vehículos. El casco se pinta una vez mirando a la derecha y luego se gira o se refleja;
// lo que se mueve (aspas, hélice, broca) se añade en cada fotograma.
const OUT = '#17131f', PAD = 4;
const hulls = new Map<string, HTMLCanvasElement>();

/** Casco con `PAD` píxeles de margen; `white` es la silueta con la que parpadea al recibir un golpe. */
export function hull(type: string, team: number, white = false): HTMLCanvasElement {
  const key = `${type}${team}${white}`, hit = hulls.get(key);
  if (hit) return hit;
  const [w, h] = type === 'helicoptero' ? [44, 24] : type === 'zepelin' ? [76, 38] : [28, 24], [cv, g] = canvas(w + PAD * 2, h + PAD * 2), T = TEAM[team]!;
  const box = (x: number, y: number, bw: number, bh: number, c: string): void => { g.fillStyle = c; g.fillRect(x + PAD, y + PAD, bw, bh); };
  /** Elipse por filas; `c` da el color según la altura (-1 arriba, 1 abajo). */
  const oval = (cx: number, cy: number, rx: number, ry: number, c: (v: number, y: number) => string): void => { for (let y = -ry; y <= ry; y++) { const q = Math.round(Math.sqrt(Math.max(0, 1 - (y / (ry + 0.4)) ** 2)) * rx); box(cx - q, cy + y, q * 2, 1, c(y / ry, y)); } };
  if (type === 'helicoptero') {
    box(0, 7, 20, 5, OUT); box(1, 8, 19, 3, T.dark); box(1, 8, 19, 1, T.main); box(-1, 1, 6, 9, OUT); box(0, 2, 4, 7, T.main); box(0, 4, 4, 2, '#ffffff');
    box(26, 0, 4, 5, OUT); box(27, 0, 2, 5, '#7a8299');
    for (const x of [21, 34]) { box(x, 18, 3, 5, OUT); box(x + 1, 18, 1, 5, '#7a8299'); } box(14, 21, 29, 3, OUT); box(15, 22, 27, 1, '#cfd6e4');
    oval(28, 12, 16, 9, () => OUT); oval(28, 12, 15, 8, (v) => (v < -0.6 ? T.light : v < 0.35 ? T.main : T.dark));
    box(13, 13, 19, 2, '#ffffff'); box(30, 5, 9, 1, OUT); box(30, 6, 11, 7, OUT); box(31, 6, 10, 6, '#28508f'); box(32, 6, 9, 5, '#4cc3e6'); box(37, 6, 2, 4, '#bff2ff');
    box(19, 6, 8, 9, OUT); box(20, 7, 6, 7, '#2a2433'); box(17, 16, 7, 3, OUT); box(18, 17, 6, 1, '#c23a2e');
  } else if (type === 'zepelin') {
    for (const [y, k] of [[0, 1], [18, -1]] as const) { box(-2, y, 13, 9, OUT); box(-1, y + 1, 11, 7, T.dark); box(-1, y + (k > 0 ? 1 : 6), 11, 2, T.main); }
    oval(38, 13, 38, 13, () => OUT); oval(38, 13, 37, 12, (v, y) => (v < -0.65 ? T.light : v > 0.55 ? T.dark : y === -3 || y === 4 ? T.dark : T.main));
    for (const x of [20, 37, 54]) for (let y = -11; y <= 11; y++) box(x + Math.round((y * y) / 70) * (x > 37 ? -1 : x < 37 ? 1 : 0), 13 + y, 1, 1, OUT);
    oval(38, 13, 7, 6, () => OUT); oval(38, 13, 6, 5, () => '#f2b632'); box(36, 9, 4, 8, T.dark); box(34, 11, 8, 4, T.dark);
    for (const x of [27, 48]) box(x, 25, 1, 4, OUT);
    box(22, 27, 33, 10, OUT); box(23, 28, 31, 8, '#a3682f'); box(23, 28, 31, 1, '#dcc792'); box(23, 34, 31, 2, '#6a3f25');
    for (const x of [26, 33]) { box(x, 30, 5, 4, OUT); box(x + 1, 30, 3, 3, '#ffe48a'); } box(42, 29, 11, 6, OUT); box(43, 29, 10, 5, '#28508f'); box(34, 36, 9, 2, OUT); box(35, 37, 7, 1, '#c23a2e');
  } else {
    box(1, 17, 24, 7, OUT); box(2, 18, 22, 5, '#474b5e');
    oval(12, 11, 12, 9, () => OUT); oval(12, 11, 11, 8, (v) => (v < -0.55 ? T.light : v < 0.4 ? T.main : T.dark));
    box(9, 4, 10, 8, OUT); box(10, 5, 8, 6, '#28508f'); box(10, 5, 8, 1, '#bff2ff'); box(1, 13, 20, 2, '#f2b632'); for (let x = 2; x < 21; x += 4) box(x, 13, 2, 2, OUT); box(2, 3, 3, 5, OUT); box(3, 2, 1, 5, '#7a8299');
  }
  if (white) { g.globalCompositeOperation = 'source-in'; g.fillStyle = '#ffffff'; g.fillRect(0, 0, cv.width, cv.height); }
  hulls.set(key, cv);
  return cv;
}

type Line = (x0: number, y0: number, x1: number, y1: number, w: number, c: string) => void;
/** `head` pinta la cabeza del piloto en ese punto del mundo; no se llama si va vacío. */
export function drawVehicle(g: CanvasRenderingContext2D, line: Line, m: Module, frame: number, flying: boolean, white: boolean, head: ((x: number, y: number) => void) | null): void {
  const f = m.face, x = Math.round(m.x), y = Math.round(m.y), tilt = m.type === 'topo' ? 0 : Math.round(m.vx * (m.type === 'zepelin' ? 0.04 : 0.075) * f * 24) / 24;
  const box = (a: number, b: number, w: number, h: number, c: string): void => { g.fillStyle = c; g.fillRect(f > 0 ? a : -a - w, b, w, h); };
  /** Del casco (mirando a la derecha) al mundo, para la cabeza. */
  const at = (a: number, b: number): [number, number] => [x + (a - m.w / 2) * f, y - m.h / 2 + (b - m.h / 2) + (a - m.w / 2) * tilt];
  if (m.type === 'topo') {
    // Broca cónica hacia donde excava.
    const c = Math.cos(m.aim), n = Math.sin(m.aim), cy = y - 11, spin = flying ? frame >> 1 : 0;
    for (let i = 7; i <= 21; i++) { const r = (21 - i) * 0.62 + 1.4; line(x + c * i - n * r, cy + n * i + c * r, x + c * i + n * r, cy + n * i - c * r, 2, OUT); }
    for (let i = 8; i <= 20; i++) { const r = (20 - i) * 0.62 + 0.4; line(x + c * i - n * r, cy + n * i + c * r, x + c * i + n * r, cy + n * i - c * r, 1, (i + spin) % 4 < 2 ? '#cfd6e4' : '#7a8299'); }
  }
  g.save(); g.translate(x, y - m.h / 2); g.rotate(tilt * f); g.save(); g.scale(f, 1);
  const im = hull(m.type, m.team, white);
  g.drawImage(im, -m.w / 2 - PAD, -m.h / 2 - PAD); g.restore();
  if (!white && m.type === 'helicoptero') {
    const w = flying ? 8 + Math.round(Math.abs(Math.cos(frame * 0.75)) * 22) : 26;
    box(6 - w, -14, w * 2, 2, OUT); box(6 - w, -14, w * 2, 1, flying ? '#cfd6e4' : '#7a8299'); box(4, -15, 4, 3, OUT);
    const q = flying ? frame & 3 : 0; if (q & 1) box(-24, -9, 7, 1, '#cfd6e4'); else box(-21, -12, 1, 7, '#cfd6e4');
  } else if (!white && m.type === 'zepelin') {
    const q = flying ? Math.round(Math.abs(Math.sin(frame * 0.6)) * 6) : 6; box(-19, 11, 3, 3, OUT); box(-21, 12 - q, 2, q * 2 + 1, '#cfd6e4');
  } else if (!white) for (let k = 0; k < 5; k++) box(-12 + ((k * 5 + (flying ? Math.floor(Math.abs(m.x) * 0.5) : 0)) % 22), 7, 2, 2, '#9aa2b8');
  g.restore();
  if (head) head(...(m.type === 'helicoptero' ? at(35, 9) : m.type === 'zepelin' ? at(47, 31) : at(14, 8)));
  if (m.type === 'topo' || white) return;
  const [gx, gy] = vehicleGun(m), c = Math.cos(m.aim), n = Math.sin(m.aim);
  line(gx, gy, gx + c * 9, gy + n * 9, 4, OUT); line(gx, gy, gx + c * 8, gy + n * 8, 2, m.heat > 150 ? '#ff5a3c' : '#9aa2b8');
}
