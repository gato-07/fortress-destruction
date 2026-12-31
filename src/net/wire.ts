import { CMD_MAX } from '../sim/unit.ts';

// Mensajes de partida en binario. Van 30 por segundo y por jugador, así que solo viaja lo que cambia;
// la sala y los avisos siguen en JSON porque son pocos.
// El canal es fiable y ordenado: basta con decir qué jugadores cambian respecto al turno anterior.

/** Entrada de un jugador en un turno: botones, cursor en el mundo y órdenes. */
export interface TurnInput { b: number; x: number; y: number; c?: number[] }
export interface Frame { i: TurnInput[]; /** Jugadores que se han ido. */ l: number[] }
const FRAME = 1, INPUT = 2, HAS_CMDS = 0x8000;
export const BTN_MAX = 2047, CMDS_PER_MSG = 8;
const POS_MIN = -2000, POS_MAX = 4000;
const pos = (v: number): number => (v !== v ? 0 : Math.max(POS_MIN, Math.min(POS_MAX, Math.round(v))));

export function encodeInput(i: TurnInput): ArrayBuffer {
  const c = i.c ?? [], n = Math.min(c.length, CMDS_PER_MSG), v = new DataView(new ArrayBuffer(7 + n * 4));
  v.setUint8(0, INPUT); v.setUint16(1, i.b & BTN_MAX); v.setInt16(3, pos(i.x)); v.setInt16(5, pos(i.y));
  for (let k = 0; k < n; k++) v.setUint32(7 + k * 4, c[k]!);
  return v.buffer as ArrayBuffer;
}
/** Lo que llega de otro navegador puede ser cualquier cosa: null si no es una entrada válida. */
export function decodeInput(buf: ArrayBuffer): Required<TurnInput> | null {
  const n = (buf.byteLength - 7) / 4;
  if (n < 0 || n > CMDS_PER_MSG || !Number.isInteger(n)) return null;
  const v = new DataView(buf);
  if (v.getUint8(0) !== INPUT) return null;
  const c = Array.from({ length: n }, (_, k) => Math.min(CMD_MAX, v.getUint32(7 + k * 4)));
  return { b: v.getUint16(1) & BTN_MAX, x: pos(v.getInt16(3)), y: pos(v.getInt16(5)), c };
}

/** Escribe turnos seguidos de una partida de `slots` personas (8 como mucho). */
export class FrameWriter {
  private readonly prev: TurnInput[];
  constructor(slots: number) { this.prev = Array.from({ length: slots }, () => ({ b: 0, x: 0, y: 0 })); }
  write(f: Frame): ArrayBuffer {
    let mask = 0, size = 3;
    f.i.forEach((q, k) => { const p = this.prev[k]!, n = q.c?.length ?? 0; if (n || q.b !== p.b || q.x !== p.x || q.y !== p.y) { mask |= 1 << k; size += 6 + (n ? 1 + n * 4 : 0); } });
    const v = new DataView(new ArrayBuffer(size));
    v.setUint8(0, FRAME); v.setUint8(1, mask); v.setUint8(2, f.l.reduce((a, s) => a | (1 << s), 0));
    let o = 3;
    f.i.forEach((q, k) => {
      if (!(mask & (1 << k))) return;
      const n = q.c?.length ?? 0;
      v.setUint16(o, q.b | (n ? HAS_CMDS : 0)); v.setInt16(o + 2, q.x); v.setInt16(o + 4, q.y); o += 6;
      if (n) { v.setUint8(o++, n); for (const c of q.c!) { v.setUint32(o, c); o += 4; } }
      this.prev[k] = { b: q.b, x: q.x, y: q.y };
    });
    return v.buffer as ArrayBuffer;
  }
}
/** Lee en el mismo orden en que se escribieron. */
export class FrameReader {
  private readonly prev: TurnInput[];
  constructor(slots: number) { this.prev = Array.from({ length: slots }, () => ({ b: 0, x: 0, y: 0 })); }
  read(buf: ArrayBuffer): Frame {
    const v = new DataView(buf), mask = v.getUint8(1), gone = v.getUint8(2), out: Frame = { i: [], l: [] };
    if (v.getUint8(0) !== FRAME) throw new Error('turno ilegible');
    let o = 3;
    for (let k = 0; k < this.prev.length; k++) {
      let c: number[] | undefined;
      if (mask & (1 << k)) {
        const b = v.getUint16(o); this.prev[k] = { b: b & BTN_MAX, x: v.getInt16(o + 2), y: v.getInt16(o + 4) }; o += 6;
        if (b & HAS_CMDS) { const n = v.getUint8(o++); c = []; for (let j = 0; j < n; j++, o += 4) c.push(v.getUint32(o)); }
      }
      out.i.push(c ? { ...this.prev[k]!, c } : { ...this.prev[k]! });
    }
    for (let k = 0; k < 8; k++) if (gone & (1 << k)) out.l.push(k);
    return out;
  }
}
