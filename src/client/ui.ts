import { DIFFICULTY } from '../sim/bots.ts';
import { buildFort, FORTS } from '../sim/fortress.ts';
import { BG, M } from '../sim/materials.ts';
import { BUILDS, encodeBuild, encodeOrder, ORDERS } from '../sim/build.ts';
import { VEHICLE } from '../sim/vehicles.ts';
import { MODULE_NAME, SUDDEN_DEATH, type Module, type Sim } from '../sim/sim.ts';
import { Terrain } from '../sim/terrain.ts';
import { CMD_BUY, PACK_HP, type Unit } from '../sim/unit.ts';
import { AMMO_PRICE, WEAPONS, type Cat } from '../sim/weapons.ts';
import { BEDROCK_Y, BIOMES, GROUND, WORLD_H, WORLD_W } from '../sim/world.ts';
import type { LobbyPlayer, RoomConfig } from '../protocol.ts';
import { TerrainPainter } from './paint.ts';
import type { Renderer } from './render.ts';
import { buildIcon, iconUrl, TEAM } from './sprites.ts';

export type Child = Node | string | null | false;
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: Child[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'class') e.className = String(v);
    else if (v === true) e.setAttribute(k, ''); else if (v !== false && v != null) e.setAttribute(k, String(v));
  }
  for (const c of kids) if (c) e.append(c);
  return e;
}
export function seg<T>(options: readonly (readonly [T, string])[], value: T, set: (v: T) => void, disabled = false, label = ''): HTMLElement {
  const box = h('div', { class: 'seg', role: 'group', 'aria-label': label });
  options.forEach(([v, name]) => box.append(h('button', { type: 'button', disabled, 'aria-pressed': String(v === value), onclick: () => set(v) }, name)));
  return box;
}

const previews = new Map<number, HTMLCanvasElement>();
/** Miniatura de una fortaleza usando el mismo constructor y pintor del juego. */
export function fortPreview(id: number): HTMLCanvasElement {
  let src = previews.get(id);
  if (!src) {
    const w = 1152, vw = 592, top = GROUND - 400, t = new Terrain(w, WORLD_H, GROUND);
    for (let y = GROUND; y < WORLD_H; y++) for (let x = 0; x < 600; x++) { t.set(x, y, y < GROUND + 4 ? M.GRASS : y > BEDROCK_Y ? M.BEDROCK : M.DIRT); t.bg[y * w + x] = BG.EARTH; }
    const plan = buildFort(t, 0, id), oy = GROUND - top;
    src = document.createElement('canvas'); src.width = vw; src.height = 690;
    const g = src.getContext('2d')!;
    new TerrainPainter(t, 0).draw(g, 0, top, vw, 690);
    for (const m of plan.modules) { const c = m.type === 'nucleo' ? '#ffffff' : m.type === 'torreta' ? '#e2593f' : m.type === 'generador' ? '#4cc3e6' : '#f2b632', s = m.type === 'nucleo' ? 32 : 20; g.fillStyle = '#17131f'; g.fillRect(m.x - s / 2 - 2, oy + m.y - s - 2, s + 4, s + 2); g.fillStyle = c; g.fillRect(m.x - s / 2, oy + m.y - s, s, s); }
    previews.set(id, src);
  }
  const c = document.createElement('canvas'); c.width = src.width; c.height = src.height; c.getContext('2d')!.drawImage(src, 0, 0);
  c.setAttribute('role', 'img'); c.setAttribute('aria-label', `Plano de ${FORTS[id]!.name}`);
  return c;
}

/** Ajustes de partida, comunes al modo con bots y a la sala online. `forts` dice qué fortalezas puede elegir quien mira y cómo. */
export function matchForm(cfg: RoomConfig, set: (c: RoomConfig) => void, locked: boolean, forts: { can: [boolean, boolean]; pick: (team: 0 | 1, fort: number) => void }): HTMLElement {
  const fort = (team: 0 | 1): HTMLElement => {
    const f = FORTS[cfg.forts[team]]!;
    return h('div', { class: `fortpick t${team}` },
      h('h3', {}, `Fortaleza ${team ? 'roja' : 'azul'}`, !forts.can[team] && h('small', { class: 'soft' }, ' La elige su equipo')),
      seg(FORTS.map((q, i) => [i, q.name] as const), cfg.forts[team], (v) => forts.pick(team, v), !forts.can[team], `Fortaleza ${team ? 'roja' : 'azul'}`),
      fortPreview(cfg.forts[team]), h('p', {}, f.desc), h('p', { class: 'soft' }, f.traits.join(', ')));
  };
  const opt = (name: string, el: HTMLElement): HTMLElement => h('div', { class: 'field' }, h('span', { class: 'soft' }, name), el);
  return h('div', { style: 'display:grid;gap:18px' },
    h('div', { class: 'forts' }, fort(0), fort(1)),
    h('div', { class: 'legend soft' }, ...[['#ffffff', 'Núcleo'], ['#4cc3e6', 'Generador de escudo'], ['#e2593f', 'Torreta'], ['#f2b632', 'Bóveda y cuartel']].map(([c, n]) => h('span', {}, h('i', { style: `background:${c}` }), n!))),
    h('div', { class: 'opts' },
      opt('Mapa', seg(BIOMES.map((b, i) => [i, b] as const), cfg.biome, (v) => set({ ...cfg, biome: v }), locked, 'Mapa')),
      opt('Soldados por bando', seg([1, 2, 3, 4].map((n) => [n, String(n)] as const), cfg.size, (v) => set({ ...cfg, size: v }), locked, 'Soldados por bando')),
      opt('Dificultad de los bots', seg(DIFFICULTY.map((d, i) => [i, d] as const), cfg.skill, (v) => set({ ...cfg, skill: v }), locked, 'Dificultad')),
      opt('Oro inicial', seg([[300, '300'], [1500, '1500'], [5000, '5000']] as const, cfg.gold as 300, (v) => set({ ...cfg, gold: v }), locked, 'Oro inicial'))));
}

export function lobbyTeams(players: LobbyPlayer[], you: number, host: number, move: (t: 0 | 1) => void): HTMLElement {
  return h('div', { class: 'teams' }, ...([0, 1] as const).map((t) => h('div', {},
    h('div', { class: 'row' }, h('h3', { class: `t${t}c` }, `Equipo ${TEAM[t].name.toLowerCase()}`), players.find((p) => p.id === you)?.team !== t && h('button', { class: 'btn', onclick: () => move(t) }, 'Cambiarme aquí')),
    h('ul', {}, ...players.filter((p) => p.team === t).map((p) => h('li', {}, p.name + (p.id === host ? ' (anfitrión)' : '') + (p.id === you ? ' (tú)' : '')))))));
}

export function help(): HTMLElement {
  const k: [string, string][] = [['A D', 'Moverse'], ['W o Espacio', 'Saltar y trepar escaleras. Con mochila, mantén para volar'], ['S', 'Bajar por escaleras y trampillas'], ['Ratón', 'Apuntar'], ['Clic izquierdo', 'Disparar'], ['Clic derecho o Mayús', 'Cavar'],
    ['1 a 9, rueda', 'Cambiar de arma'], ['R', 'Recargar'], ['G', 'Lanzar granada'], ['E', 'Detonar C4'], ['X', 'Dejarse caer (ragdoll)'], ['B', 'Tienda'], ['C', 'Construir (T gira la pieza)'], ['F', 'Usar una máquina o un vehículo, y salir'], ['V', 'Mandar a los bots de tu equipo'], ['Z', 'Alejar la cámara'], ['Tab', 'Marcador'], ['Esc', 'Pausa']];
  return h('div', { style: 'display:grid;gap:16px' },
    h('p', {}, 'Destruye el núcleo de la fortaleza rival antes de que destruyan el tuyo.'),
    h('div', { class: 'keys' }, ...k.map(([a, b]) => h('div', {}, h('kbd', {}, a), h('span', {}, b)))),
    h('ul', { class: 'tips' },
      h('li', {}, 'Dos generadores protegen el núcleo. Con ambos en pie solo recibe el 20 % del daño.'),
      h('li', {}, 'El suelo se puede excavar. Las vetas doradas dan oro y un túnel llega al sótano rival.'),
      h('li', {}, 'Con C construyes muros, puentes y máquinas en cualquier sitio, siempre que tengan apoyo. Se rompen y se derrumban como todo lo demás.'),
      h('li', {}, 'Cañón y mortero: aleja el cursor para tirar con más fuerza. En vuelo, A y D corrigen el rumbo y el salto lo corta.'),
      h('li', {}, 'Con V ordenas a tus bots atacar, construir o defender: elige la orden con 1 a 4, el bot con la rueda y haz clic en el sitio o en el minimapa.'),
      h('li', {}, 'Los vehículos se compran con C. El helicóptero y el zepelín se rearman y se reparan en casa; el topo cava túneles a toda velocidad.'),
      h('li', {}, 'Lo que se queda sin apoyo se derrumba y aplasta lo que haya debajo. Ataca columnas y cimientos.'),
      h('li', {}, 'La mochila cohete cuesta 2000 de oro. Se conserva al morir, pero los tiros por la espalda y las explosiones pueden reventarla.'),
      h('li', {}, 'Las armas especiales tienen munición limitada: no se pierden, y en la tienda se rellenan por el 30 % de su precio.'),
      h('li', {}, 'Perder un brazo empeora la puntería y perder una pierna te frena. El botiquín devuelve ambas.'),
      h('li', {}, 'Compras dentro de tu fortaleza o mientras esperas a reaparecer.'),
      h('li', {}, 'La bóveda da más oro y el cuartel acorta la reaparición. A los 8 minutos caen los escudos y llueven meteoritos.')));
}

const MASC = new Set<string>(['generador', 'cuartel', 'canon', 'mortero_fijo', 'extractor', 'trampolin', 'helicoptero', 'zepelin', 'topo']);
const ORDER_HELP = ['Vuelve a actuar por su cuenta.', 'Va a por la máquina enemiga que señales.', 'Levanta un fortín y máquinas en ese sitio con su propio oro, y luego lo defiende.', 'Va a ese sitio y lo mantiene.'];
/** Orden en que salen en el panel: libre va al final. */
const ORDER_KEYS = [1, 2, 3, 0];
const CATS: [Cat, string][] = [['arma', 'Armas'], ['explosivo', 'Explosivos'], ['herramienta', 'Herramientas'], ['apoyo', 'Apoyo'], ['mejora', 'Mejoras']];
const MAP_COLOR = new Uint32Array(32);
for (const [m, c] of [[M.DIRT, 0xff30435f], [M.LOOSE_DIRT, 0xff30435f], [M.GRASS, 0xff40944a], [M.STONE, 0xff70605f], [M.GOLD, 0xff32b6f2], [M.BEDROCK, 0xff2d1f22], [M.RUBBLE, 0xff7d7176], [M.RUIN, 0xff7a909a], [M.LADDER, 0xff2f68a3]] as const) MAP_COLOR[m] = c;
/** Filas de cielo que el minimapa no enseña. */
const MAP_TOP = 12;
/** Marcadores, minimapa y tienda durante la partida. */
export class Hud {
  readonly el: HTMLElement; private readonly shop: HTMLElement; private readonly goods: HTMLElement; private readonly desc: HTMLElement; private readonly shopGold: HTMLElement; private readonly tabs: HTMLElement;
  private readonly cores: { bar: HTMLElement; txt: HTMLElement }[] = []; private readonly time: HTMLElement; private readonly map: HTMLCanvasElement; private readonly terr: HTMLCanvasElement;
  private readonly port: HTMLCanvasElement; private readonly hp: HTMLElement; private readonly hpTxt: HTMLElement; private readonly fuel: HTMLElement; private readonly fuelBar: HTMLElement; private readonly pack: HTMLElement; private readonly armor: HTMLElement;
  private readonly slots: HTMLElement; private readonly gold: HTMLElement; private readonly goldHint: HTMLElement; private readonly feed: HTMLElement; private readonly msg: HTMLElement; private readonly board: HTMLElement; private readonly hint: HTMLElement;
  private cat: Cat = 'arma'; private slotKey = ''; private shopKey = ''; private mapRev = -1; private msgT = 0; private alertT = -9999; private frame = 0;
  private readonly yard: HTMLElement; private yardKey = ''; private readonly staff: HTMLElement; private staffKey = ''; private readonly seen = new WeakMap<object, Record<string, string>>();
  /** Orden elegida (índice de ORDERS) mientras el panel de mando está abierto; -1 si está cerrado. */
  order = -1; /** Destinatario: 0 todos, o la posición del bot en la lista más uno. */ private who = 0; private lastOrder = 1; private team: Unit[] = [];
  /** Pieza elegida mientras se construye; -1 si no se está construyendo. */
  piece = -1; flip = false; private lastPiece = 0;
  shopOpen = false; private readonly send: (c: number) => void;

  constructor(send: (cmd: number) => void) {
    this.send = send;
    const core = (t: number): HTMLElement => { const bar = h('i'), txt = h('span'); this.cores.push({ bar, txt }); return h('div', { class: `core t${t}` }, bar, txt); };
    const c0 = core(0), c1 = core(1);
    this.time = h('div', { class: 'time' }); this.map = h('canvas', { class: 'map', width: WORLD_W / 4, height: 172, 'aria-label': 'Minimapa' }); this.terr = h('canvas', { width: WORLD_W / 4, height: WORLD_H / 4 });
    this.port = h('canvas', { width: 18, height: 26 }); this.hp = h('i'); this.fuel = h('i', { style: 'background:#4cc3e6' }); this.pack = h('i', { style: 'background:#cfd6e4' }); this.fuelBar = h('div', { class: 'jet', hidden: true }, h('div', { class: 'bar', title: 'Combustible' }, this.fuel), h('div', { class: 'bar thin', title: 'Estado de la mochila' }, this.pack)); this.armor = h('i', { style: 'background:#62a354' }); this.hpTxt = h('div', { class: 'big' });
    this.yard = h('div', { class: 'panel yard', hidden: true });
    this.staff = h('div', { class: 'panel yard', hidden: true });
    this.slots = h('div', { class: 'slots' }); this.gold = h('div', { class: 'big' }); this.goldHint = h('div'); this.feed = h('div', { class: 'feed' }); this.msg = h('div', { class: 'msg', role: 'status' }); this.board = h('div', { class: 'panel board', hidden: true }); this.hint = h('div', { class: 'hint' });
    this.goods = h('div', { class: 'goods' }); this.desc = h('p', { class: 'desc soft' }); this.shopGold = h('span', { class: 'big', style: 'color:var(--gold)' }); this.tabs = h('div');
    this.shop = h('div', { class: 'panel shop', hidden: true }, h('header', {}, h('h2', {}, 'Tienda'), this.shopGold, h('button', { class: 'btn', onclick: () => this.toggleShop(false) }, 'Cerrar (B)')), this.tabs, this.goods, this.desc);
    this.el = h('div', { style: 'display:contents' }, h('div', { class: 'hud' },
      h('div', { class: 'top' }, c0, this.time, c1, this.map), this.hint, this.feed, this.msg,
      h('div', { class: 'me' }, this.port, h('div', { class: 'bars' }, this.hpTxt, h('div', { class: 'bar', title: 'Vida' }, this.hp), h('div', { class: 'bar', title: 'Chaleco' }, this.armor), this.fuelBar)),
      this.slots, h('div', { class: 'gold' }, this.goldHint, this.gold), this.board), this.shop, this.yard, this.staff);
  }
  /** Escribe solo si cambia: tocar el DOM en cada fotograma obliga a recalcular la página. */
  private put(e: HTMLElement, k: 'text' | 'width' | 'background', v: string): void {
    let o = this.seen.get(e); if (!o) this.seen.set(e, o = {});
    if (o[k] === v) return;
    o[k] = v; if (k === 'text') e.textContent = v; else e.style[k] = v;
  }
  toggleOrders(v = this.order < 0): void { if (v) { this.toggleShop(false); this.toggleBuild(false); } this.order = v ? this.lastOrder : -1; this.staff.hidden = !v; this.staffKey = ''; }
  /** Elige orden con los números (0 = primera). «Libre» no necesita sitio y se da al momento. */
  pickOrder(k: number): void { const o = ORDER_KEYS[k]; if (o === undefined) return; if (o === 0) this.command(0, 0, 0); else this.order = this.lastOrder = o; }
  turnWho(d: number): void { const n = this.team.length + 1; this.who = (this.who + d + n) % n; }
  /** Da la orden elegida para ese punto del mundo. */
  command(x: number, y: number, kind = this.order): void { if (this.team.length) this.send(encodeOrder(kind, this.who ? this.team[this.who - 1]!.id + 1 : 0, x, y)); this.toggleOrders(false); }
  /** Punto del mundo bajo el ratón si está sobre el minimapa. */
  mapPoint(mx: number, my: number): [number, number] | null {
    const b = this.map.getBoundingClientRect();
    return mx < b.left || my < b.top || mx > b.right || my > b.bottom ? null : [((mx - b.left) / b.width) * WORLD_W, (((my - b.top) / b.height) * this.map.height + MAP_TOP) * 4];
  }
  private drawStaff(s: Sim, me: Unit): void {
    this.team = s.units.filter((u) => u.bot && u.team === me.team);
    if (this.who > this.team.length) this.who = 0;
    const key = `${this.order}|${this.who}|${this.team.map((u) => `${u.name}${u.brain!.order}${u.alive}`)}`;
    if (key === this.staffKey) return;
    this.staffKey = key;
    const item = (label: string, note: string, on: boolean, fn: () => void, n = ''): HTMLElement => h('button', { type: 'button', class: `piece wide${on ? ' on' : ''}`, 'aria-pressed': String(on), onclick: (e: MouseEvent) => { fn(); (e.currentTarget as HTMLElement).blur(); } }, h('small', {}, n), h('b', {}, label), note ? h('span', { class: 'soft' }, note) : null);
    this.staff.replaceChildren(
      h('div', { class: 'yardtext' }, h('strong', {}, 'Mandar a los bots'), h('span', {}, this.team.length ? ORDER_HELP[this.order]! : 'No hay bots en tu equipo.'), h('span', { class: 'soft' }, 'Clic en el sitio o en el minimapa: dar la orden. Rueda: a quién. V: salir.')),
      h('div', { class: 'pieces' }, h('div', { class: 'row' }, ...ORDER_KEYS.map((o, i) => item(ORDERS[o]!, '', o === this.order, () => this.pickOrder(i), String(i + 1)))),
        h('div', { class: 'row' }, item('Todos', '', this.who === 0, () => { this.who = 0; }), ...this.team.map((u, i) => item(u.name, u.alive ? ORDERS[u.brain!.order]! : 'Caído', this.who === i + 1, () => { this.who = i + 1; })))));
  }
  toggleBuild(v = this.piece < 0): void { if (v) { this.toggleShop(false); this.toggleOrders(false); } this.piece = v ? this.lastPiece : -1; this.yard.hidden = !v; this.yardKey = ''; }
  choose(i: number): void { this.piece = this.lastPiece = ((i % BUILDS.length) + BUILDS.length) % BUILDS.length; }
  /** Pide colocar la pieza elegida en ese punto del mundo. */
  placeAt(x: number, y: number): void { this.send(encodeBuild(this.piece, this.flip, x, y)); }
  private drawYard(me: Unit): void {
    const key = `${this.piece}|${BUILDS.map((d) => +(me.gold >= d.price))}`;
    if (key === this.yardKey) return;
    this.yardKey = key;
    const item = (d: (typeof BUILDS)[number]): HTMLElement => h('button', { type: 'button', class: `piece${d.id === this.piece ? ' on' : ''}${me.gold < d.price ? ' poor' : ''}`, 'aria-pressed': String(d.id === this.piece), 'aria-label': `${d.name}, ${d.price} de oro`, title: d.name, onclick: (e: MouseEvent) => { this.choose(d.id); (e.currentTarget as HTMLElement).blur(); } },
      h('small', {}, d.id < 9 ? String(d.id + 1) : d.id === 9 ? '0' : ''), h('img', { src: buildIcon(d, me.team), alt: '' }), h('b', {}, d.price ? String(d.price) : '½'));
    const cur = BUILDS[this.piece]!;
    this.yard.replaceChildren(
      h('div', { class: 'yardtext' }, h('strong', {}, cur.name), h('span', {}, cur.desc), h('span', { class: 'soft' }, 'Clic: colocar. Rueda: cambiar. T: girar. C: salir.')),
      h('div', { class: 'pieces' }, h('div', { class: 'row' }, ...BUILDS.filter((d) => d.kind === 'estructura').map(item)), h('div', { class: 'row' }, ...BUILDS.filter((d) => d.kind !== 'estructura' && !VEHICLE[d.type!]).map(item)), h('div', { class: 'row' }, ...BUILDS.filter((d) => VEHICLE[d.type!]).map(item))));
  }
  toggleShop(v = !this.shopOpen): void { if (v && this.piece >= 0) this.toggleBuild(false); if (v && this.order >= 0) this.toggleOrders(false); this.shopOpen = v; this.shop.hidden = !v; this.shopKey = ''; }
  say(t: string, ticks = 150): void { this.put(this.msg, 'text', t); this.msgT = ticks; }
  /** Línea en la lista de bajas. */
  note(row: HTMLElement): void { this.feed.append(row); setTimeout(() => row.remove(), 6000); while (this.feed.children.length > 5) this.feed.firstChild!.remove(); }

  events(s: Sim, me: Unit): void {
    if (s.core(me.team).hitT === s.tick && s.tick - this.alertT > 900) { this.alertT = s.tick; this.say('¡Atacan tu núcleo!'); }
    for (const e of s.events) {
      if (e.t === 'pack' && e.a === me.id) this.say('¡Te han reventado la mochila cohete!', 260); else if (e.t === 'empty' && e.b === me.id) this.say(`${WEAPONS[e.a]!.name} sin munición: rellénala en la tienda`);
      if (e.t === 'order' && s.units[e.b]!.team === me.team) this.say(`${e.b === me.id ? 'Orden dada' : `${s.units[e.b]!.name} ordena`}: ${ORDERS[e.a]!.toLowerCase()} (${e.c} ${e.c === 1 ? 'bot' : 'bots'})`);
      if (e.t === 'kill') {
        const v = s.units[e.b]!, k = e.a >= 0 ? s.units[e.a]! : null, w = WEAPONS[e.c];
        const row = h('div', {}, k && h('span', { class: `t${k.team}c` }, k.name), w ? h('img', { src: iconUrl(w.id), alt: w.name }) : h('span', { class: 'soft' }, 'cayó'), h('span', { class: `t${v.team}c` }, v.name));
        this.note(row);
      } else if (e.t === 'module') { const m = s.modules[e.a]!; if (m.type !== 'nucleo') this.say(`${MODULE_NAME[m.type]} ${m.team === me.team ? 'aliad' : 'enemig'}${MASC.has(m.type) ? 'o' : 'a'} ${MASC.has(m.type) ? 'destruido' : 'destruida'}`); } else if (e.t === 'crate') this.say('Cae una caja de suministros');
      else if (e.t === 'loot' && e.b === me.id) this.say(`Has conseguido: ${WEAPONS[e.a]!.name}`);
      else if (e.t === 'siren') this.say(`${WEAPONS.find((w) => w.kind === 'strike' && w.proj === e.a)?.name ?? 'Ataque'} en camino`); else if (e.t === 'sudden') this.say('Muerte súbita: los escudos han caído', 300);
    }
  }

  update(s: Sim, me: Unit, r: Renderer, tab: boolean): void {
    this.frame++;
    for (const t of [0, 1] as const) {
      const c = s.core(t), f = Math.max(0, c.hp / c.max), g = s.generators(t), o = this.cores[t]!;
      this.put(o.bar, 'width', `${(f * 100).toFixed(1)}%`); this.put(o.txt, 'text', `Núcleo ${Math.ceil(f * 100)} %${s.shieldFactor(t) < 1 ? ` · escudo ${g}/2` : ''}`);
    }
    const left = SUDDEN_DEATH - s.tick, q = Math.max(0, Math.ceil(left / 60));
    this.put(this.time, 'text', left > 0 ? `${Math.floor(q / 60)}:${String(q % 60).padStart(2, '0')}` : '¡YA!');
    this.put(this.hp, 'width', `${Math.ceil(me.hp)}%`); this.put(this.hp, 'background', me.hp > 40 ? '#7fd06a' : '#ff5a3c'); this.put(this.hpTxt, 'text', me.alive ? String(Math.ceil(me.hp)) : '0');
    this.put(this.armor, 'width', `${Math.round((me.armor / 60) * 100)}%`); if (this.fuelBar.hidden !== me.pack <= 0) this.fuelBar.hidden = me.pack <= 0; if (me.pack > 0) { this.put(this.fuel, 'width', `${Math.round((me.fuel / me.maxFuel) * 100)}%`); this.put(this.pack, 'width', `${Math.round((me.pack / PACK_HP) * 100)}%`); this.put(this.pack, 'background', me.pack > PACK_HP * 0.5 ? '#cfd6e4' : '#ff7a5c'); }
    const face = `${me.alive}|${me.limbs}|${me.helmet}|${me.armor > 0}`; if (face !== this.faceKey) { this.faceKey = face; r.portrait(this.port.getContext('2d')!, me); }
    const gold = String(Math.floor(me.gold)); this.put(this.gold, 'text', gold); this.put(this.shopGold, 'text', gold);
    const can = s.canShop(me); this.put(this.goldHint, 'text', can ? 'B: tienda · C: construir · V: mandar' : 'C: construir · V: mandar');
    if (!me.alive) { this.put(this.msg, 'text', `Reapareces en ${Math.ceil(me.respawn / 60)}`); this.msgT = 1; } else if (this.msgT > 0 && --this.msgT === 0) this.put(this.msg, 'text', '');
    const car = me.seat >= 0 ? s.modules[me.seat]! : null, ride = car && VEHICLE[car.type], quiet = !ride && s.tick > 60 * 25;
    if (this.hint.hidden !== quiet) this.hint.hidden = quiet;
    this.put(this.hint, 'text', ride ? ride.help : 'Clic derecho para cavar. W trepa las escaleras y S las baja. B abre la tienda, C construye y V manda a tus bots.');
    if (ride) this.drawRide(car!); else this.drawSlots(me);
    const busy = this.piece >= 0 || this.order >= 0; if (this.slots.hidden !== busy) this.slots.hidden = busy;
    r.orders = this.order >= 0; if (this.order >= 0) this.drawStaff(s, me); if (this.piece >= 0) this.drawYard(me); if (this.shopOpen) this.drawShop(s, me); if (this.frame % 3 === 0) this.drawMap(s, me, r);
    this.board.hidden = !tab; if (tab && this.frame % 15 === 1) this.board.replaceChildren(scoreboard(s, me));
  }
  private faceKey = '';
  /** A bordo, en lugar de las armas: vida y munición del vehículo. */
  private drawRide(m: Module): void {
    const d = VEHICLE[m.type]!, id = WEAPONS.findIndex((w) => w.key === m.type), hp = Math.ceil((m.hp / m.max) * 100), key = `v${m.type}|${hp}|${m.ammo}|${m.heat > 150}`;
    if (key === this.slotKey) return;
    this.slotKey = key;
    this.slots.replaceChildren(h('div', { class: 'slot on ride', title: MODULE_NAME[m.type] }, h('img', { src: iconUrl(id), alt: '' }), h('span', {}, `${MODULE_NAME[m.type]} · ${hp} %${d.ammo ? ` · ${m.ammo} ${d.load}` : ''}${m.heat > 150 && d.ammo ? ' · arma caliente' : ''}`)));
  }
  private drawSlots(me: Unit): void {
    const key = `${me.cur}|${me.reload > 0 ? 1 : 0}|${me.inv.map((i) => `${i.id}.${i.ammo}.${i.res}`)}`;
    if (key === this.slotKey) return;
    this.slotKey = key;
    this.slots.replaceChildren(...me.inv.map((it, i) => { const w = WEAPONS[it.id]!; return h('div', { class: `slot${i === me.cur ? ' on' : ''}${w.stock && !it.ammo && !it.res ? ' dry' : ''}`, title: w.name }, h('small', {}, i < 9 ? String(i + 1) : i === 9 ? '0' : ''), h('img', { src: iconUrl(it.id), alt: w.name }), h('b', {}, it.rl > 0 ? '…' : w.stock ? `${it.ammo}/${it.res}` : w.mag || w.pack ? String(it.ammo) : '')); }));
  }
  private drawShop(s: Sim, me: Unit): void {
    const list = WEAPONS.filter((w) => w.cat === this.cat && w.price > 0), deny = list.map((w) => s.denyBuy(me, w.id)), key = `${this.cat}|${deny}|${me.fuelLevel}|${list.map((w) => s.priceOf(me, w.id))}`;
    if (key === this.shopKey) return;
    this.shopKey = key;
    this.tabs.replaceChildren(seg(CATS, this.cat, (c) => { this.cat = c; this.shopKey = ''; this.desc.textContent = ''; }, false, 'Categorías'));
    const focus = (document.activeElement as HTMLElement | null)?.dataset?.id;
    this.goods.replaceChildren(...list.map((w, i) => {
      const show = (): void => { this.desc.textContent = w.stock ? `${w.desc} Munición limitada: ${w.mag + w.stock} disparos; rellenarla cuesta ${Math.round((w.price * AMMO_PRICE) / 10) * 10}.` : w.desc; }, refill = !!w.stock && !!me.owns(w.id);
      return h('button', { class: 'good', type: 'button', 'data-id': w.id, 'aria-disabled': String(!!deny[i]), onmouseenter: show, onfocus: show, onclick: (e: MouseEvent) => {
        if (!deny[i]) this.send(CMD_BUY + w.id);
        if (e.detail) (e.currentTarget as HTMLElement).blur(); // que Espacio (saltar) no vuelva a comprar
      } },
        h('img', { src: iconUrl(w.id), alt: '' }), h('span', {}, refill ? `Munición: ${w.name}` : w.name), h('b', {}, String(s.priceOf(me, w.id))), deny[i] ? h('small', {}, deny[i]) : null);
    }));
    if (focus) this.goods.querySelector<HTMLElement>(`[data-id="${focus}"]`)?.focus();
  }
  private drawMap(s: Sim, me: Unit, r: Renderer): void {
    const t = s.terrain, mw = WORLD_W / 4, mh = WORLD_H / 4;
    if (this.mapRev !== t.rev && this.frame % 24 === 0 || this.mapRev < 0) {
      this.mapRev = t.rev;
      const g = this.terr.getContext('2d')!, img = g.createImageData(mw, mh), b = new Uint32Array(img.data.buffer), shut = new Uint8Array(mw);
      for (let y = 0; y < mh; y++) for (let x = 0; x < mw; x++) { const i = y * 4 * t.w + x * 4, m = t.mat[i]!; if (m) shut[x] = 1; b[y * mw + x] = m ? MAP_COLOR[m] || (x < mw / 2 ? 0xffc8a08a : 0xff85a0d0) : t.bg[i]! > BG.EARTH || (t.bg[i] && shut[x]) ? 0xff2a1e22 : 0; }
      g.putImageData(img, 0, 0);
    }
    const g = this.map.getContext('2d')!, oy = MAP_TOP;
    g.clearRect(0, 0, mw, 172); g.drawImage(this.terr, 0, -oy);
    const dot = (x: number, y: number, z: number, c: string): void => { g.fillStyle = '#17131f'; g.fillRect((x / 4 - z / 2 - 1) | 0, (y / 4 - oy - z / 2 - 1) | 0, z + 2, z + 2); g.fillStyle = c; g.fillRect((x / 4 - z / 2) | 0, (y / 4 - oy - z / 2) | 0, z, z); };
    for (const m of s.modules) if (m.hp > 0) dot(m.x, m.y - m.h / 2, m.type === 'nucleo' ? 6 : VEHICLE[m.type] ? 5 : 3, m.type === 'nucleo' ? '#ffffff' : m.built && !VEHICLE[m.type] ? '#ffe48a' : TEAM[m.team].light);
    for (const c of s.crates) dot(c.x, Math.max(150, c.y), 3, '#f2b632');
    for (const u of s.units) if (u.alive && (u.team === me.team || s.tick - u.seenT < 120 || Math.hypot(u.x - me.x, u.y - me.y) < 260)) dot(u.x, u.y - 10, u === me ? 4 : 3, u === me ? '#7fff6a' : TEAM[u.team].main);
    g.strokeStyle = '#ffffffb0'; g.strokeRect(((r.camX / 4) | 0) + 0.5, ((r.camY / 4 - oy) | 0) + 0.5, r.vw / 4, r.vh / 4);
  }
}

export function scoreboard(s: Sim, me: Unit | null): HTMLElement {
  const rows = [...s.units].sort((a, b) => a.team - b.team || b.kills - a.kills || a.id - b.id);
  return h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Soldado'), h('th', { class: 'n' }, 'Bajas'), h('th', { class: 'n' }, 'Muertes'), h('th', { class: 'n' }, 'Demolición'), h('th', { class: 'n' }, 'Oro'))),
    h('tbody', {}, ...rows.map((u) => h('tr', { class: `t${u.team}c` }, h('td', {}, u.name + (u === me ? ' (tú)' : u.merc ? ' (mercenario)' : '')), ...[u.kills, u.deaths, Math.round(u.demolition), !me || u.team === me.team ? Math.floor(u.gold) : '?'].map((v) => h('td', { class: 'n' }, String(v)))))));
}
