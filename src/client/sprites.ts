import type { BuildDef } from '../sim/build.ts';
import { M } from '../sim/materials.ts';
import { WEAPONS } from '../sim/weapons.ts';

const PAL: Record<string, string> = {
  k: '#17131f', g: '#474b5e', G: '#7a8299', w: '#cfd6e4', b: '#6a3f25', B: '#a3682f', r: '#c23a2e', R: '#ff7a5c', y: '#f2b632', Y: '#ffe48a',
  o: '#e2702a', n: '#35603f', N: '#62a354', p: '#6d3aa0', P: '#b67bf0', c: '#4cc3e6', C: '#bff2ff', s: '#e0a67a', S: '#b97a52', x: '#5c1717', X: '#8f2424',
};
/** Sprites de armas mirando a la derecha. La empuñadura queda cerca de (3, centro). */
const ART: Record<string, string[]> = {
  pico: ['.........kGw.', '..........kGw', 'bBBBBBBBBBkGG', 'kbbbbbbbbbkGw', '..........kGw', '.........kGw.'],
  taladro: ['.kyyyyk......', 'kyYYYykGgk...', 'kyyyyykGwGgk.', 'kyoooykGwGwGk', '.kkbkkkGgk...', '..kbk........'],
  pistola: ['kkkkkkk', 'kGwwwGk', 'kbkkkkk', 'kbk....'],
  escopeta: ['.....kkkkkkkkk', 'kkbkkGGGGGwwwk', 'kBBbgkbBBbkkkk', 'kbk.kkkkkk....'],
  subfusil: ['..kkkkkkk.', 'kkGGwGGgkk', 'kgkgkgkkk.', '.kbkgk....', '..k.gk....'],
  fusil: ['....kGk........', 'kkkkkkkkkkkkkk.', 'knNngGGwgnnGGwk', 'knkkbkgkkkkkkk.', '.k.kbkgk.......'],
  franco: ['.....kkkkk........', '.....kcCck........', 'kkkkkkkkkkkkkkkkkk', 'kBBbkgGGwgGGGGGwwk', 'kbkkbkgkkkkkkkkkk.', '.k..k.............'],
  motosierra: ['.kkkk...........', 'kroRrkkkkkkkkkk.', 'krrrrkwGwGwGwGwk', 'krxxrkGgGgGgGgGk', '.kkkkkkkkkkkkkk.'],
  llamas: ['..kkk..........', 'kkrRrkkkkkkkk..', 'kgkrrkGGGwwGoYk', 'kbkkkkkkkkkkkk.', '.k..kbk........'],
  minigun: ['..kkkk.........', 'kkgGGgkkkkkkkkk', 'kGgwwGkGwGwGwwk', 'kGgGGGkgGgGgGGk', 'kkgyygkkkkkkkkk', '..kkkk.........'],
  granadero: ['..kkkkkkkkkkk', 'kkGgkkkGGGwwk', 'kBbkgGkgggGGk', 'kbkkggkkkkkkk', '.k..kk.......'],
  cohetes: ['kkkkkkkkkkkkk.kk', 'knNNNnnNNNNnkrRk', 'knnnnnnnnnnnkrrk', 'kkkkbkkkbkkkk.kk', '...kbk.kbk......'],
  mortero: ['........kkkk', '......kkGwwk', '....kkGGGGkk', '..kkgGGgkk..', 'kkgggkkk....', 'kbbkk.kgk...'],
  perforador: ['kkkkkkkkkk.kk..', 'koyyoooyykkGGk.', 'kooooooookkwwGk', 'kkkbkkbkkk.kk..', '..kbkkbk.......'],
  rail: ['.kkkkkkkkkkkkkkk', 'kpPkcCcCcCcCcCck', 'kppkkkkkkkkkkkkk', 'kpPkcCcCcCcCcCck', '.kbkkkkkkkkkkkk.', '..k.............'],
  granada: ['..kk..', '.kGwk.', 'knNNnk', 'knNnnk', 'knnnnk', '.kkkk.'],
  c4: ['kkkkkkkk', 'kBYBBYBk', 'kBkrRkBk', 'kBYBBYBk', 'kkkkkkkk'],
  mina: ['...kk...', '..krRk..', 'kkkkkkkk', 'kgGGGGgk', 'kkkkkkkk'],
  aereo: ['....kk......', 'kk..kGk.....', 'kGkkkGGkkkk.', 'kGGGGwwwwGck', '.kkkkGGkkkk.', '....kkk.....'],
  agujero: ['..kkkk..', '.kpPPpk.', 'kpkkkkPk', 'kPkkkkpk', 'kPkkkkpk', 'kpkkkkPk', '.kpPPpk.', '..kkkk..'],
  nuclear: ['kk.kkkkkkk..', 'krkyyYYYyrk.', 'krryykkyyrRk', 'krryykkyyrRk', 'krkyyyyyyrk.', 'kk.kkkkkkk..'],
  reparar: ['.kk....kk.', 'kwGk..kGwk', 'kGGGkkGGGk', '.kkGGGGkk.', '...kGGk...', '.kkGGGGkk.', 'kGGGkkGGGk', 'kwGk..kGwk', '.kk....kk.'],
  muro: ['kkkkkkkkkk', 'kGGGkGGGGk', 'kkkkkkkkkk', 'kGkGGGGkGk', 'kkkkkkkkkk', 'kGGGkGGGGk', 'kkkkkkkkkk'],
  botiquin: ['..kkkk..', 'kkkkkkkk', 'kwwrrwwk', 'kwrrrrwk', 'kwrrrrwk', 'kwwrrwwk', 'kkkkkkkk'],
  chaleco: ['kk.kk.kk', 'knkkkknk', 'knNNNNnk', 'knNnnNnk', 'knNNNNnk', '.knnnnk.', '.kkkkkk.'],
  casco: ['..kkkk..', '.knNNnk.', 'knNNNNnk', 'knnnnnnk', 'kkkkkkkk', 'k......k'],
  mochila: ['.kkkkkkkk.', 'kGwGkkGwGk', 'kGwGrrGwGk', 'kGwGrrGwGk', 'kGGGkkGGGk', 'kgggkkgggk', 'kkkk..kkkk', '.oYo..oYo.', '..o....o..'],
  propulsor: ['.kk..kk.', 'kGwkkGwk', 'kGGkkGGk', 'kggkkggk', '.kk..kk.', '.oY..oY.', '..o...o.'],
  mercenario: ['.kkkkk.', 'kyyyyyk', 'kkkkkkk', '.kskks.', '.kssssk', '.kkSSk.', 'kNNNNNk', 'kkkkkkk'],
  torretas: ['kkkkk....', 'kgGGkkkkk', 'kgGrRGwwk', 'kgGGkkkkk', '.kkkk....', '.kgGgk...', 'kkkkkkk..'],
  revolver: ['kkkkkkkkk', 'kGwGwwwGk', 'kbkGkkkkk', 'kbbk.....', '.kk......'],
  recortada: ['...kkkkkkk', 'kkkgGGGwwk', 'kBBgkkkkkk', 'kbkgGGGwwk', '.k.kkkkkkk'],
  mazo: ['.........kkkkk', '.........kGwGk', 'bBBBBBBBBkGGGk', 'kbbbbbbbbkgGgk', '.........kgggk', '.........kkkkk'],
  tesla: ['..kkk.k.k.k...', 'kkkCckykykykk.', 'kbkccpPpPpPCCk', 'kbkkkkykykykk.', '.k..k.k.k.k...'],
  laser: ['...kkkkk......', 'kkkkrRrkkkkkk.', 'kGGwRRRwGwGrRk', 'kgkkkrkgkkkkk.', '.k.kbk.k......'],
  sierras: ['.....kkkkk....', 'kkkkkGwGwGk...', 'kBbGkwGkGwkkkk', 'kbkkkGwGwGkggk', '.k.kbkkkkk.kk.'],
  sonico: ['..kkk....kkk', 'kkcCckkkkCck', 'kGcCcGGkcCCk', 'kgkkkgGkcCCk', '.kbk.kkkkCck', '.........kkk'],
  ballesta: ['....kkk......', '..kkBbk......', 'kkbbkwwwwwrRk', 'kBBBBBBBBkkk.', 'kbkkkkbk.....', '.k...kkk.....'],
  enjambre: ['kkkkkkkkkkkk', 'kNkrkNnkrkkk', 'knNnNnNnNkrk', 'knkrkNnkrkkk', 'kkkkkkkkkkkk', '..kbk.kbk...'],
  guiado: ['kkkkkkkkkkkkkk', 'kGwwGGGGwwkcCk', 'kgggGGGggGkcck', 'kkkkbkkkbkkkkk', '...kbkykbk....', '......k.......'],
  racimo: ['..kyy.', '.kkkk.', 'krRnRk', 'kNrRNk', 'knNrnk', '.kkkk.'],
  molotov: ['..oY..', '..ko..', '..kk..', '.kGGk.', 'knNYnk', 'knyonk', 'knoonk', '.kkkk.'],
  dinamita: ['....yo', '...k..', 'kkkkkk', 'krRkrk', 'kryyrk', 'krRkrk', 'krRkrk', 'kkkkkk'],
  napalm: ['kk.kkkkkk..', 'kokooYYYok.', '.kooYkkYook', 'kokooYYYok.', 'kk.kkkkkk..', '...oY.oY...'],
  orbital: ['cckkkcc', 'CckGkcC', 'cckwkcc', '..kGk..', '...C...', '..cCc..', '...C...', '..cCc..', '.cCCCc.'],
  bala: ['.....kkkk..', '...kkssskk.', 'ookyyysksk.', 'YYoyyyssssk', 'ookyyysSSk.', '...kkssskk.', '.....kkkk..'],
  canon: ['.........kkkk', '.......kkGGwk', '.....kkGGggkk', '...kkGGggkk..', '..kGGggkkk...', '..kkkkkk.....', '.kbBbkkbBbk..', '.kBkBkkBkBk..', '..kbk..kbk...'],
  mortero_fijo: ['......kkkk', '.....kGGwk', '....kGGgk.', '...kGGgk..', '..kGGgkk..', '..kggkkGk.', '.kkkk..kGk', 'kbBBBBbBBk', 'kkkkkkkkkk'],
  ametralladora: ['...kkk.......', '..kGGGk......', 'kkkGgGkkkkkkk', 'kGGGgGgGwGwwk', 'kkkkkkkkkkkkk', '..kNnkkNnk...', '.kNNnnNNnnk..', 'kNnnNNnnNNnk.', 'kkkkkkkkkkkk.'],
  autotorreta: ['..kkkkk......', '.kGrRGkkkkkk.', '.kGGGGGgGwwk.', '.kggggkkkkkk.', '..kkkk.......', '..kGgk.......', '.kGkkgk......', 'kGk..kgk.....'],
  extractor: ['....kk....', '...kGGk...', '...kyyk...', '..kG..Gk..', '..kgkkgk..', '.kG.kk.Gk.', '.kgkGGkgk.', 'kG..kk..Gk', 'kyyykkyyyk', 'kkkkkkkkkk'],
  trampolin: ['kkkkkkkkkkkk', 'krRwrRwrRwrk', 'kkkkkkkkkkkk', '.kGk....kGk.', '..kGk..kGk..', '.kkkkkkkkkk.'],
  helicoptero: ['.kkkkkkkkkkkkk.', '.......kk......', 'kk...kkkkkkk...', 'kRkkkrRRRkcCk..', 'krrrrrrrrkccCk.', 'kkkkkrrrrrkkkk.', '....kxxxxxxxk..', '.....kkkkkkk...', '....k...k......', '...kkkkkkkkkk..'],
  zepelin: ['.....kkkkkkkk...', 'kk.kkRRRRRRRRkk.', 'krkrrrrrrrrrrrrk', 'krrrrrkyykrrrrrk', 'krrrrrkyykrrrrrk', 'krkrrrrrrrrrrrrk', 'kk.kkxxxxxxxxkk.', '.....kkkkkkkk...', '.....kBYBYBk....', '.....kkkkkkk....'],
  topo: ['..kkkkkk......', '.kRkkkkRk.....', 'krrkcCckrkk...', 'krrkcCckrkGk..', 'kyyyyyyyykwGkk', 'krrrrrrrrkGwGk', 'kkkkkkkkkkwkk.', 'kGkGkGkGkkk...', '.kkkkkkkk.....'],
  b_quitar: ['..kkk.....', '.kGGwk....', '.kGkGk....', '.kGGGbk...', '..kkkBbk..', '....kBBbk.', '.....kBBbk', '......kBbk', '.......kk.'],
  cabeza0: ['.bbbbb.', 'bbbbbbb', '1111111', 'bssksk.', 'bssssss', '.sSSSs.', '..ss...'],
  cabeza1: ['.kkkkk.', 'kkkkkkk', '1111111', 'kssksk.', 'kssssss', '.sSSSs.', '..ss...'],
  casco0: ['.22222.', '2111112', '2111111', '2222222', 'kssksks', '.sSSSs.', '..ss...'],
  ojosx: ['.bbbbb.', 'bbbbbbb', '1111111', 'bskSks.', 'bssssss', '.sxxSs.', '..xx...'],
};
export const TEAM = [
  { main: '#4f8fe8', dark: '#28508f', light: '#a8d0ff', name: 'Azul' },
  { main: '#e2593f', dark: '#8f2c26', light: '#ffb59c', name: 'Rojo' },
] as const;

const cache = new Map<string, HTMLCanvasElement>();
export function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d')!; g.imageSmoothingEnabled = false;
  return [c, g];
}
/** Píxeles de un sprite; se generan aquí para no tener que leerlos de un canvas. */
const raws = new Map<string, ImageData>();
function raw(key: string, team: number): ImageData {
  const k = key + team, hit = raws.get(k);
  if (hit) return hit;
  const art = ART[key]!, img = new ImageData(Math.max(...art.map((r) => r.length)), art.length), b = new Uint32Array(img.data.buffer);
  art.forEach((row, y) => [...row].forEach((ch, x) => {
    if (ch === '.') return;
    const n = parseInt((ch === '1' ? TEAM[team]!.main : ch === '2' ? TEAM[team]!.dark : PAL[ch]!).slice(1), 16);
    b[y * img.width + x] = 255 << 24 | (n & 255) << 16 | (n & 0xff00) | n >> 16;
  }));
  raws.set(k, img);
  return img;
}
export function sprite(key: string, team = 0): HTMLCanvasElement {
  const k = key + team, hit = cache.get(k);
  if (hit) return hit;
  const img = raw(key, team), [c, g] = canvas(img.width, img.height);
  g.putImageData(img, 0, 0);
  cache.set(k, c);
  return c;
}
const STEPS = 32;
/** Rotación por vecino más próximo: mantiene el píxel limpio en cualquier ángulo. */
export function drawRot(g: CanvasRenderingContext2D, key: string, team: number, x: number, y: number, a: number, flip: boolean, px: number, py: number, z = 1): void {
  const n = ((Math.round((a / (Math.PI * 2)) * STEPS) % STEPS) + STEPS) % STEPS, k = `${key}${team}|${n}|${flip ? 1 : 0}|${px},${py}|${z}`;
  let c = cache.get(k);
  if (!c) {
    const s = raw(key, team), R = Math.ceil(Math.hypot(Math.max(px, s.width - px), Math.max(py, s.height - py)) * z) + 1;
    const [out, og] = canvas(R * 2, R * 2), dst = og.createImageData(R * 2, R * 2), from = new Uint32Array(s.data.buffer), to = new Uint32Array(dst.data.buffer);
    const an = (n / STEPS) * Math.PI * 2, co = Math.cos(an), si = Math.sin(an);
    for (let j = 0; j < R * 2; j++) for (let i = 0; i < R * 2; i++) {
      const dx = (i + 0.5 - R) / z, dy = (j + 0.5 - R) / z, u = Math.floor(dx * co + dy * si + px), v0 = -dx * si + dy * co, v = Math.floor((flip ? -v0 : v0) + py);
      if (u < 0 || v < 0 || u >= s.width || v >= s.height) continue;
      to[j * R * 2 + i] = from[v * s.width + u]!;
    }
    og.putImageData(dst, 0, 0);
    cache.set(k, c = out);
  }
  g.drawImage(c, Math.round(x - c.width / 2), Math.round(y - c.height / 2));
}
export function iconUrl(id: number): string { return sprite(WEAPONS[id]!.key).toDataURL(); }
const FLAT: Record<number, string> = { [M.WOOD]: '#7a4d2a', [M.CONCRETE]: '#85858c', [M.METAL]: '#606c82', [M.PLATFORM]: '#936238', [M.COLUMN]: '#54607a', [M.LADDER]: '#a3682f' };
/** Icono de una pieza: las máquinas tienen sprite y las estructuras se dibujan con su propia forma. */
export function buildIcon(d: BuildDef, team: number): string {
  if (d.kind !== 'estructura') return sprite(d.key).toDataURL();
  const [c, g] = canvas(d.w / 2 + 2, d.h / 2 + 2);
  const at = (i: number, j: number): string => { const m = i < 0 || j < 0 || i >= d.w || j >= d.h || (d.key === 'b_escala' && i > 1 && i < 6 && j % 6 > 1) ? 0 : d.cell(i, j); return m ? FLAT[m] ?? TEAM[team]!.main : ''; };
  for (let j = -2; j < d.h + 2; j += 2) for (let i = -2; i < d.w + 2; i += 2) {
    const k = at(i, j); g.fillStyle = k || '#17131f';
    if (!k && !at(i - 2, j) && !at(i + 2, j) && !at(i, j - 2) && !at(i, j + 2)) continue;
    g.fillRect(i / 2 + 1, j / 2 + 1, 1, 1);
    if (k && !at(i, j - 2)) { g.fillStyle = '#ffffff40'; g.fillRect(i / 2 + 1, j / 2 + 1, 1, 1); }
  }
  return c.toDataURL();
}

// Fuente de 3x5 para rótulos dentro del mundo.
const F: Record<string, string> = {
  A: '757755', B: '', 0: '75557', 1: '26227', 2: '71747', 3: '71717', 4: '55711', 5: '74717', 6: '74757', 7: '71122', 8: '75757', 9: '75717',
  C: '74447', D: '65556', E: '74647', F: '74644', G: '74557', H: '55755', I: '72227', J: '11157', K: '55655', L: '44447', M: '57755', N: '65555', O: '75557', P: '75744', Q: '75563', R: '75655',
  S: '74717', T: '72222', U: '55557', V: '55552', W: '55775', X: '55255', Y: '55222', Z: '71247', '+': '02720', '-': '00700', '!': '22202', '.': '00002', '%': '51245', '*': '05250', ':': '02020',
};
F.A = '25755'; F.B = '65656';
const labels = new Map<string, HTMLCanvasElement>();
export function text(g: CanvasRenderingContext2D, str: string, x: number, y: number, color: string, center = true): void {
  const key = color + str;
  let c = labels.get(key);
  if (!c) { if (labels.size > 500) labels.clear(); labels.set(key, c = render(str, color)); }
  g.drawImage(c, Math.round(center ? x - (c.width - 3) / 2 : x) - 1, Math.round(y) - 1);
}
/** Rótulo con borde, con un píxel de margen. */
function render(str: string, color: string): HTMLCanvasElement {
  const s = str.toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''), [cv, g] = canvas(s.length * 4 + 2, 7), x0 = 1, y0 = 1;
  const pass = (ox: number, oy: number): void => {
    for (let i = 0; i < s.length; i++) {
      const f = F[s[i]!];
      if (!f) continue;
      for (let r = 0; r < 5; r++) { const b = +f[r]!; for (let q = 0; q < 3; q++) if (b & (4 >> q)) g.fillRect(x0 + i * 4 + q + ox, y0 + r + oy, 1, 1); }
    }
  };
  g.fillStyle = '#17131f'; pass(1, 0); pass(-1, 0); pass(0, 1); pass(0, -1);
  g.fillStyle = color; pass(0, 0);
  return cv;
}
