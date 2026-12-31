import '@fontsource/press-start-2p/400.css';
import '@fontsource/jersey-15/400.css';
import './style.css';
import { Audio } from './client/audio.ts';
import { Controls } from './client/input.ts';
import { Net } from './net/net.ts';
import type { Frame } from './net/wire.ts';
import { Renderer } from './client/render.ts';
import { h, help, Hud, lobbyTeams, matchForm, scoreboard, seg } from './client/ui.ts';
import { BOT_NAMES, HASH_EVERY, TICKS_PER_TURN, type RoomConfig, type ServerMsg } from './protocol.ts';
import { Sim, type MatchConfig, type PlayerSetup } from './sim/sim.ts';
import type { Input } from './sim/unit.ts';
import { VEHICLE } from './sim/vehicles.ts';

const ui = document.querySelector<HTMLElement>('#ui')!, canvas = document.querySelector<HTMLCanvasElement>('#game')!;
const r = new Renderer(canvas), audio = new Audio(), ctl = new Controls(canvas), net = new Net();

// ───────────── Preferencias ─────────────
interface Prefs { name: string; sfx: number; music: number; gore: boolean; shake: boolean; /** Efectos: 'auto' o un nivel de Renderer.level. */ fx: 'auto' | 0 | 1 | 2; cfg: RoomConfig }
const prefs: Prefs = { name: '', sfx: 0.7, music: 0.35, gore: true, shake: !matchMedia('(prefers-reduced-motion: reduce)').matches, fx: 'auto', cfg: { biome: 0, forts: [0, 1], size: 2, skill: 1, gold: 300 } };
try { Object.assign(prefs, JSON.parse(localStorage.getItem('fortress-destruction') ?? '{}')); } catch { /* sin almacenamiento */ }
function save(): void { r.gore = prefs.gore; r.shakeOn = prefs.shake; if (prefs.fx !== 'auto') r.level = prefs.fx; audio.volumes(prefs.sfx, prefs.music); try { localStorage.setItem('fortress-destruction', JSON.stringify(prefs)); } catch { /* idem */ } }
save();

// ───────────── Estado ─────────────
type Mode = 'demo' | 'local' | 'online';
let mode: Mode = 'demo', sim: Sim, slot = -1, hud: Hud | null = null, paused = false, endAt = 0, ended = false;
let frames: Frame[] = [], acc = 0, last = performance.now(), sent = 0, demoFocus = 0;
let lobby: Extract<ServerMsg, { t: 'lobby' }> | null = null;

function makePlayers(cfg: RoomConfig, human: string | null): PlayerSetup[] {
  const names = [...BOT_NAMES], out: PlayerSetup[] = human === null ? [] : [{ name: human, team: 0, bot: false, skill: 1 }];
  for (const team of [0, 1] as const) for (let k = out.filter((p) => p.team === team).length; k < cfg.size; k++) out.push({ name: names.shift()!, team, bot: true, skill: cfg.skill });
  return out;
}
function begin(m: Mode, cfg: MatchConfig, mySlot: number): void {
  mode = m; sim = new Sim(cfg); slot = mySlot; frames = []; acc = 0; paused = false; ended = false; endAt = 0; r.zoom = 0; r.resize(); r.attach(sim);
  ctl.reset();
  const f = slot >= 0 ? sim.units[slot]! : null;
  r.camX = f ? f.x - r.vw / 2 : 300; r.camY = 180;
  ctl.enabled = m !== 'demo'; audio.playing = m !== 'demo'; document.body.classList.toggle('playing', m !== 'demo');
  if (m === 'demo') { hud = null; return; }
  hud = new Hud((c) => ctl.command(c));
  ctl.grab = (what, n) => {
    const q = hud;
    if (q && q.order >= 0) { if (what === 'clic') q.command(...(q.mapPoint(ctl.mx, ctl.my) ?? r.toWorld(ctl.mx, ctl.my))); else if (what === 'numero') q.pickOrder(n); else q.turnWho(n); return true; }
    if (!q || q.piece < 0) return false;
    if (what === 'clic') q.placeAt(...r.toWorld(ctl.mx, ctl.my)); else q.choose(what === 'numero' ? n : q.piece + n);
    return true;
  };
  ctl.slots = () => [sim.units[slot]!.cur, sim.units[slot]!.inv.length];
  ui.replaceChildren(hud.el);
}
function demo(): void {
  begin('demo', { seed: (Math.random() * 2 ** 31) | 0, biome: (Math.random() * 3) | 0, forts: [(Math.random() * 3) | 0, (Math.random() * 3) | 0], startGold: 2600, players: makePlayers({ ...prefs.cfg, size: 4, skill: 2 }, null) }, -1);
}
function playLocal(): void { begin('local', { seed: (Math.random() * 2 ** 31) | 0, biome: prefs.cfg.biome, forts: prefs.cfg.forts, startGold: prefs.cfg.gold, players: makePlayers(prefs.cfg, prefs.name || 'Jugador') }, 0); }

// ───────────── Pantallas ─────────────
const btn = (label: string, fn: () => void, cls = '', disabled = false): HTMLElement => h('button', { class: `btn ${cls}`, type: 'button', disabled, onclick: () => { audio.click(); fn(); } }, label);
const sheet = (title: string, body: Node[], foot: Node[]): HTMLElement => h('div', { class: 'screen scrim' }, h('section', { class: 'panel sheet' }, h('header', {}, h('h2', {}, title)), ...body, h('footer', {}, ...foot)));
function show(el: HTMLElement): void { const y = ui.querySelector('.screen')?.scrollTop ?? 0; ui.replaceChildren(el); el.scrollTop = y; }

function menu(): void {
  net.close(); lobby = null;
  if (mode !== 'demo') demo();
  show(h('div', { class: 'screen title' }, h('h1', { class: 'logo' }, 'FORTRESS', h('b', {}, 'DESTRUCTION')),
    h('nav', { class: 'menu' }, btn('Jugar contra bots', setup, 'main'), btn('Jugar online', () => online()), btn('Cómo se juega', () => show(sheet('Cómo se juega', [help()], [btn('Volver', menu)]))), btn('Opciones', () => options(menu)))));
}
function setup(): void {
  show(sheet('Partida contra bots', [matchForm(prefs.cfg, (c) => { audio.click(); prefs.cfg = c; save(); setup(); }, false, { can: [true, true], pick: (t, f) => { audio.click(); prefs.cfg.forts = t ? [prefs.cfg.forts[0], f] : [f, prefs.cfg.forts[1]]; save(); setup(); } })], [h('p', { class: 'soft' }, 'Juegas en el equipo azul.'), btn('Volver', menu), btn('Empezar', playLocal, 'main')]));
}
function options(back: () => void): void {
  const slider = (label: string, key: 'sfx' | 'music'): HTMLElement => h('label', {}, label, h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: prefs[key], oninput: (e: Event) => { prefs[key] = +(e.target as HTMLInputElement).value; save(); audio.unlock(); } }));
  const check = (label: string, key: 'gore' | 'shake'): HTMLElement => h('label', { style: 'display:block' }, h('input', { type: 'checkbox', checked: prefs[key], onchange: (e: Event) => { prefs[key] = (e.target as HTMLInputElement).checked; save(); } }), ` ${label}`);
  show(sheet('Opciones', [h('div', { class: 'opts' }, slider('Efectos', 'sfx'), slider('Música', 'music'), check('Mostrar sangre', 'gore'), check('Temblor de cámara', 'shake'),
    h('div', { class: 'field', style: 'grid-column:1/-1' }, h('span', {}, 'Partículas y efectos'), seg([['auto', 'Automático'], [2, 'Alto'], [1, 'Medio'], [0, 'Bajo']] as const, prefs.fx, (v) => { prefs.fx = v; save(); options(back); }, false, 'Partículas y efectos'), h('p', { class: 'soft' }, 'En automático bajan solos cuando el equipo no llega a 60 imágenes por segundo.')))], [btn('Volver', back, 'main')]));
}
function online(err = ''): void {
  const name = h('input', { type: 'text', maxlength: 12, value: prefs.name, placeholder: 'Tu nombre', autocomplete: 'off' }), code = h('input', { type: 'text', maxlength: 4, placeholder: 'ABCD', autocomplete: 'off', style: 'text-transform:uppercase' });
  const msg = h('p', { class: 'err', role: 'alert' }, err);
  const go = (join: boolean): void => {
    prefs.name = name.value.trim(); save();
    if (join && code.value.trim().length !== 4) { msg.textContent = 'El código tiene 4 letras'; return; }
    msg.textContent = 'Conectando…';
    if (join) net.join(prefs.name, code.value.trim()); else net.host(prefs.name);
  };
  show(sheet('Jugar online', [h('div', { class: 'field' }, h('label', {}, 'Nombre', name)),
    h('div', { class: 'forts' }, h('div', { class: 'field' }, h('h3', {}, 'Crear una sala'), h('p', { class: 'soft' }, 'Recibes un código para compartir. La partida corre en tu navegador: no cierres la pestaña. Hasta 4 contra 4; los huecos los ocupan bots.'), btn('Crear sala', () => go(false), 'main')),
      h('div', { class: 'field' }, h('h3', {}, 'Unirse con código'), h('label', {}, 'Código de la sala', code), btn('Unirse', () => go(true)))), msg], [btn('Volver', menu)]));
}
function showLobby(): void {
  const l = lobby!, host = l.host === l.you, mine = l.players.find((p) => p.id === l.you)!.team;
  show(sheet('Sala online', [h('div', { class: 'row' }, h('span', {}, 'Código:'), h('span', { class: 'code' }, l.room)), lobbyTeams(l.players, l.you, l.host, (team) => net.send({ t: 'team', team })),
    matchForm(l.cfg, (cfg) => net.send({ t: 'cfg', cfg }), !host, {
      can: [0, 1].map((t) => t === mine || (host && !l.players.some((p) => p.team === t))) as [boolean, boolean],
      pick: (t, fort) => net.send(t === mine ? { t: 'fort', fort } : { t: 'cfg', cfg: { ...l.cfg, forts: t ? [l.cfg.forts[0], fort] : [fort, l.cfg.forts[1]] } }),
    })], [btn('Salir', menu), host ? btn('Empezar', () => net.send({ t: 'start' }), 'main') : h('p', { class: 'soft' }, 'El anfitrión empieza la partida')]));
}
function pause(): void {
  if (mode === 'demo' || ended || !hud) return;
  if (paused) { resume(); return; }
  paused = true; ctl.enabled = false; ctl.reset(); hud.toggleShop(false); hud.toggleBuild(false); hud.toggleOrders(false);
  const el = h('div', { class: 'screen scrim' }, h('section', { class: 'panel sheet', style: 'width:min(720px,100%)' }, h('h2', {}, mode === 'online' ? 'Menú (la partida sigue)' : 'Pausa'), help(), h('footer', {}, btn('Abandonar', menu), btn('Seguir', resume, 'main'))));
  el.dataset.pause = ''; ui.append(el);
}
function resume(): void { ui.querySelector('[data-pause]')?.remove(); paused = false; ctl.enabled = true; last = performance.now(); }
function finish(): void {
  ended = true; ctl.enabled = false; hud?.toggleShop(false); hud?.toggleBuild(false); hud?.toggleOrders(false); ui.querySelector('[data-pause]')?.remove(); paused = false;
  const me = sim.units[slot]!, w = sim.winner, host = lobby?.host === lobby?.you;
  ui.append(h('div', { class: 'screen scrim' }, h('section', { class: 'panel sheet', style: 'width:min(720px,100%)' },
    h('p', { class: 'wintitle', style: `color:${w === -1 ? 'var(--text)' : w === me.team ? 'var(--gold)' : 'var(--warn)'}` }, w === -1 ? 'Empate' : w === me.team ? 'Victoria' : 'Derrota'),
    h('p', {}, w === -1 ? 'Los dos núcleos cayeron a la vez.' : w === me.team ? 'El núcleo rival es historia.' : 'Tu núcleo ha sido destruido.'), scoreboard(sim, me),
    h('footer', {}, btn('Menú principal', menu), mode === 'local' && btn('Cambiar fortalezas', () => { demo(); setup(); }), mode === 'local' ? btn('Revancha', playLocal, 'main') : host ? btn('Volver a la sala y cambiar fortalezas', () => net.send({ t: 'again' }), 'main') : h('p', { class: 'soft' }, 'Esperando al anfitrión')))));
}

// ───────────── Red ─────────────
net.onMsg = (m) => {
  switch (m.t) {
    case 'lobby': lobby = m; if (mode !== 'demo') demo(); showLobby(); break;
    case 'start': begin('online', m.cfg, m.slot); break;
    case 'desync': hud?.say('Aviso: tu partida se ha desincronizado', 400); break;
    case 'err': net.close(); online(m.m); break;
  }
};
net.onFrame = (f) => { if (mode === 'online') frames.push(f); };
net.onClose = (why) => { lobby = null; if (mode === 'online') demo(); online(why); };

ctl.onKey = (code) => {
  if (mode === 'demo') return false;
  if (code === 'Escape') { if (hud && hud.piece >= 0) hud.toggleBuild(false); else if (hud && hud.order >= 0) hud.toggleOrders(false); else if (hud?.shopOpen) hud.toggleShop(false); else pause(); return true; }
  if (paused || ended) return false;
  if (code === 'KeyC') { hud!.toggleBuild(); return true; }
  if (code === 'KeyV') { hud!.toggleOrders(); return true; }
  if (code === 'KeyT' && hud!.piece >= 0) { hud!.flip = !hud!.flip; return true; }
  if (code === 'KeyB') { hud!.toggleShop(); return true; }
  if (code === 'KeyZ') { r.zoom = (r.zoom + 1) % Math.min(3, r.zoom + r.scale); const cx = r.camX + r.vw / 2, cy = r.camY + r.vh / 2; r.resize(); r.camX = cx - r.vw / 2; r.camY = cy - r.vh / 2; return true; }
  return false;
};
addEventListener('resize', () => r.resize());
// Con la pestaña oculta el bucle se detiene: soltar los controles para no seguir corriendo online.
document.addEventListener('visibilitychange', () => { if (document.hidden) { ctl.reset(); if (mode === 'online') { const [x, y] = r.toWorld(ctl.mx, ctl.my); net.input({ b: 0, x: Math.round(x), y: Math.round(y) }); } } });
addEventListener('pointerdown', () => audio.unlock());

// ───────────── Bucle ─────────────
function tick(inputs: (Input | null)[]): void {
  sim.step(inputs);
  const me = slot >= 0 ? sim.units[slot]! : null;
  r.consume(sim.events, me); r.tickFx();
  if (me) { audio.events(sim.events, r.camX + r.vw / 2, r.camY + r.vh / 2, me.id); audio.jet(me.jet); const car = me.seat >= 0 ? sim.modules[me.seat]! : null; audio.engine(car && VEHICLE[car.type] ? car.type : '', car ? Math.hypot(car.vx, car.vy) : 0); hud!.events(sim, me); }
  if (sim.winner !== null && !endAt) endAt = sim.tick + 210;
}
/** Encuadre: el jugador, desplazado hacia donde apunta. */
function camera(): void {
  if (slot >= 0) {
    const u = sim.units[slot]!, k = u.alive ? 0.42 : 0;
    if (sim.winner !== null && sim.winner >= 0) { const c = sim.core(1 - sim.winner); r.look(c.x, c.y - 30, 0.06); return; }
    r.look(u.x + (ctl.mx / r.scale - r.vw / 2) * k, u.y - 20 + (ctl.my / r.scale - r.vh / 2) * k);
    return;
  }
  const u = sim.units[demoFocus % sim.units.length]!;
  if (sim.tick % 540 === 0 || (!u.alive && u.respawn < 200)) demoFocus = (demoFocus + 1 + ((Math.random() * 5) | 0)) % sim.units.length;
  r.look(u.x - r.vw * 0.12, u.y - 30, 0.035);
}
const STEP = 1000 / 60;
let busy = 8, gap = 16, calm = 0;
/** En automático, sube o baja los efectos según lo que tarda cada fotograma. */
function adapt(work: number, dt: number): void {
  if (document.hidden || dt > 200) return;
  busy += (work - busy) * 0.04; gap += (dt - gap) * 0.04;
  if (prefs.fx !== 'auto' || ++calm < 90) return; // deja que la media refleje el último cambio
  if ((busy > 13 || (gap > 24 && busy > 9)) && r.level > 0) { r.level--; calm = 0; } else if (busy < 6.5 && gap < 19 && r.level < 2 && calm > 900) { r.level++; calm = 0; }
}
function loop(now: number): void {
  requestAnimationFrame(loop);
  const dt = Math.min(250, now - last); last = now;
  const start = performance.now();
  if (mode === 'online') {
    const [wx, wy] = r.toWorld(ctl.mx, ctl.my);
    if (now - sent > 30) { sent = now; net.input(ctl.read(wx, wy)); }
    // Reproduce los turnos recibidos. Si se acumulan acelera, poco a poco para que no se note el tirón.
    acc = Math.min(acc + (dt / STEP) * (1 + Math.max(0, Math.min(1, (frames.length - 2) * 0.07))), frames.length > 30 ? 400 : 8);
    while (acc >= TICKS_PER_TURN && frames.length && performance.now() - start < 40) {
      acc -= TICKS_PER_TURN;
      const f = frames.shift()!;
      for (const id of f.l) { sim.makeBot(id); hud?.note(h('div', {}, `${sim.units[id]!.name} se ha ido y lo sustituye un bot`)); }
      tick(f.i); tick(f.i.map(({ b, x, y }) => ({ b, x, y })));
      if (sim.tick % HASH_EVERY === 0) net.send({ t: 'hash', k: sim.tick, h: sim.hash() });
    }
  } else if (!paused) {
    acc = Math.min(acc + dt / STEP, 6);
    while (acc >= 1) {
      acc--;
      const [wx, wy] = r.toWorld(ctl.mx, ctl.my);
      tick(slot >= 0 ? [ctl.read(wx, wy)] : []);
      if (performance.now() - start > 30) { acc = 0; break; }
    }
    if (mode === 'demo' && endAt && sim.tick > endAt + 200) demo();
  }
  if (endAt && !ended && mode !== 'demo' && sim.tick > endAt) finish();
  camera();
  if (hud && hud.piece >= 0) { const [x, y] = r.toWorld(ctl.mx, ctl.my); r.ghost = { id: hud.piece, flip: hud.flip, x, y }; } else r.ghost = null;
  r.draw(slot >= 0 ? sim.units[slot]! : null, slot >= 0);
  if (hud && slot >= 0) hud.update(sim, sim.units[slot]!, r, ctl.tab);
  audio.tick();
  adapt(performance.now() - start, dt);
}
demo(); menu();
requestAnimationFrame((t) => { last = t; loop(t); });
if (import.meta.env.DEV) Object.assign(window, { fd: { get sim() { return sim; }, r, ctl, get hud() { return hud; } } });
