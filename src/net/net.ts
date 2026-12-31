import { Peer, type DataConnection } from 'peerjs';
import type { ClientMsg, ServerMsg } from '../protocol.ts';
import { Room, type Link } from './room.ts';
import { encodeInput, FrameReader, type Frame, type TurnInput } from './wire.ts';

// Juego entre navegadores (WebRTC). El servicio público de PeerJS solo presenta a los jugadores
// a partir del código de sala; la partida viaja directamente entre anfitrión y clientes.
const PREFIX = 'fortress-destruction-', PATIENCE = 20000;
const newCode = (): string => Array.from(crypto.getRandomValues(new Uint8Array(4)), (v) => 'ABCDEFGHJKLMNPQRSTUVWXYZ'[v % 24]).join('');
const NO_SIGNAL = 'No se pudo contactar con el servicio de salas. Revisa tu conexión e inténtalo de nuevo';

/** Los temporizadores de una pestaña oculta bajan a uno por segundo; los de un worker, no. */
function workerTimer(ms: number, fn: () => void): () => void {
  const url = URL.createObjectURL(new Blob([`setInterval(() => postMessage(0), ${ms})`], { type: 'text/javascript' })), w = new Worker(url);
  w.onmessage = fn;
  return () => { w.terminate(); URL.revokeObjectURL(url); };
}
const linkOf = (c: DataConnection): Link => ({ send: (s) => { if (c.open) void c.send(s); }, close: () => c.close(), backlog: () => c.dataChannel?.bufferedAmount ?? 0 });
/** Si el otro lado desaparece sin despedirse, el navegador tarda en darlo por perdido: se corta a los 6 s sin señal. */
function dropDead(c: DataConnection): void {
  let t = 0; const pc = c.peerConnection;
  pc.addEventListener('iceconnectionstatechange', () => { clearTimeout(t); if (pc.iceConnectionState === 'disconnected') t = window.setTimeout(() => c.close(), 6000); });
}

export class Net {
  private peer: Peer | null = null; private room: Room | null = null; private out: ((data: string | ArrayBuffer) => void) | null = null; private reader = new FrameReader(0); private last: TurnInput | null = null; private timer = 0;
  onMsg: (m: ServerMsg) => void = () => {}; onFrame: (f: Frame) => void = () => {}; onClose: (why: string) => void = () => {};

  constructor() { addEventListener('pagehide', () => this.close()); } // avisa al resto sin esperar a que caduque la conexión

  /** Abre una sala en este navegador. */
  host(name: string): void {
    this.close();
    const code = newCode(), peer = this.peer = new Peer(PREFIX + code), live = (): boolean => this.peer === peer;
    this.patience(NO_SIGNAL);
    peer.on('open', () => {
      if (!live() || this.room) return; // también salta al reconectar
      clearTimeout(this.timer);
      const room = this.room = new Room(code, __VERSION__, workerTimer);
      const me = room.attach({ send: (s) => queueMicrotask(() => { if (live()) this.take(s); }), close: () => {}, backlog: () => 0 });
      this.out = (s) => me.receive(s);
      this.send({ t: 'join', name, v: __VERSION__ });
    });
    peer.on('connection', (c) => {
      if (!this.room) { c.close(); return; }
      const them = this.room.attach(linkOf(c)); c.on('open', () => dropDead(c));
      c.on('data', (d) => them.receive(d)); c.on('close', () => them.gone()); c.on('error', () => { c.close(); them.gone(); });
    });
    // Perder el servicio de salas no corta a quien ya está dentro: solo hay que volver a anunciarse.
    peer.on('disconnected', () => { if (live() && this.room) setTimeout(() => { if (live() && peer.disconnected && !peer.destroyed) peer.reconnect(); }, 3000); });
    peer.on('error', (e) => { if (!live() || this.room) return; if (e.type === 'unavailable-id') this.host(name); else this.fail(NO_SIGNAL); });
  }

  /** Entra en la sala de otro navegador. */
  join(name: string, code: string): void {
    this.close();
    const peer = this.peer = new Peer(), live = (): boolean => this.peer === peer;
    let joined = false;
    this.patience(NO_SIGNAL);
    peer.on('open', () => {
      if (!live() || this.out) return;
      this.patience('No se pudo conectar con el anfitrión. Puede que una de las dos redes bloquee las conexiones directas');
      const c = peer.connect(PREFIX + code.toUpperCase(), { reliable: true, serialization: 'raw' });
      this.out = (s) => { if (c.open) void c.send(s); };
      c.on('open', () => { if (!live()) return; joined = true; dropDead(c); clearTimeout(this.timer); this.send({ t: 'join', name, v: __VERSION__ }); });
      c.on('data', (d) => { if (live()) this.take(d); });
      c.on('close', () => { if (live()) this.fail(joined ? 'Se perdió la conexión con el anfitrión' : 'No se pudo conectar con el anfitrión'); });
    });
    peer.on('error', (e) => { if (live() && !joined) this.fail(e.type === 'peer-unavailable' ? 'No existe ninguna sala con ese código' : e.type === 'browser-incompatible' ? 'Este navegador no admite conexiones directas (WebRTC)' : NO_SIGNAL); });
  }

  private take(d: unknown): void {
    if (d instanceof ArrayBuffer) { this.onFrame(this.reader.read(d)); return; }
    const m = JSON.parse(String(d)) as ServerMsg;
    if (m.t === 'start') { this.reader = new FrameReader(m.cfg.players.filter((p) => !p.bot).length); this.last = null; }
    this.onMsg(m);
  }
  /** Manda la entrada del jugador solo si ha cambiado: el anfitrión repite la última. */
  input(i: TurnInput): void {
    const p = this.last;
    if (p && !i.c?.length && p.b === i.b && p.x === i.x && p.y === i.y) return;
    this.last = i; this.out?.(encodeInput(i));
  }
  send(m: ClientMsg): void { this.out?.(JSON.stringify(m)); }
  close(): void { clearTimeout(this.timer); const { peer, room } = this; this.peer = this.room = this.out = null; room?.close(); peer?.destroy(); }
  private patience(why: string): void { clearTimeout(this.timer); this.timer = window.setTimeout(() => this.fail(why), PATIENCE); }
  private fail(why: string): void { this.close(); this.onClose(why); }
}
