import { BTN, CMD_SELECT, type Input } from '../sim/unit.ts';

const KEYS: Record<string, number> = {
  KeyA: BTN.LEFT, ArrowLeft: BTN.LEFT, KeyD: BTN.RIGHT, ArrowRight: BTN.RIGHT, KeyW: BTN.JUMP, ArrowUp: BTN.JUMP, Space: BTN.JUMP,
  KeyS: BTN.DOWN, ArrowDown: BTN.DOWN, KeyR: BTN.RELOAD, KeyG: BTN.GRENADE, KeyE: BTN.DETONATE, KeyX: BTN.RAGDOLL, KeyF: BTN.USE, ShiftLeft: BTN.DIG,
};
/** Teclado y ratón. `sticky` conserva las pulsaciones más cortas que un tick. */
export class Controls {
  mx = innerWidth / 2; my = innerHeight / 2; tab = false; enabled = false;
  private held = new Set<string>(); private mouse = 0; private sticky = 0; private cmds: number[] = [];
  /** Teclas de interfaz: devuelve true si la consumió. */
  onKey: (code: string) => boolean = () => false;
  slots: () => [number, number] = () => [0, 1];
  /** Mientras se construye, el clic, la rueda y los números van aquí en lugar de al arma. Devuelve true si lo consume. */
  grab: (what: 'clic' | 'rueda' | 'numero', n: number) => boolean = () => false;

  constructor(target: HTMLElement) {
    addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement && e.target.type === 'text') return;
      if (!e.repeat && this.onKey(e.code)) { e.preventDefault(); return; }
      if (!this.enabled || e.ctrlKey || e.metaKey) return;
      if (e.code === 'Tab') this.tab = true;
      if (KEYS[e.code] || e.code === 'Tab') e.preventDefault();
      if (e.repeat) return;
      const n = /^Digit([0-9])$/.exec(e.code);
      if (n) { const k = (+n[1]! + 9) % 10; if (!this.grab('numero', k)) this.pick(k); }
      if (e.code === 'KeyQ') { const [c, t] = this.slots(); this.pick((c + t - 1) % t); }
      this.held.add(e.code); this.sticky |= KEYS[e.code] ?? 0;
    });
    addEventListener('keyup', (e) => { this.held.delete(e.code); if (e.code === 'Tab') this.tab = false; });
    addEventListener('blur', () => this.reset());
    addEventListener('mousemove', (e) => { this.mx = e.clientX; this.my = e.clientY; });
    target.addEventListener('mousedown', (e) => { if (this.enabled && e.button === 0 && this.grab('clic', 0)) return; const b = e.button === 0 ? BTN.FIRE : e.button === 2 ? BTN.DIG : 0; this.mouse |= b; this.sticky |= b; });
    addEventListener('mouseup', (e) => { this.mouse &= ~(e.button === 0 ? BTN.FIRE : e.button === 2 ? BTN.DIG : 0); });
    target.addEventListener('contextmenu', (e) => e.preventDefault());
    target.addEventListener('wheel', (e) => { e.preventDefault(); if (!this.enabled || this.grab('rueda', e.deltaY > 0 ? 1 : -1)) return; const [c, t] = this.slots(); this.pick((c + (e.deltaY > 0 ? 1 : t - 1)) % t); }, { passive: false });
  }
  reset(): void { this.held.clear(); this.mouse = 0; this.sticky = 0; this.tab = false; }
  pick(i: number): void { if (i < this.slots()[1]) this.cmds.push(CMD_SELECT + i); }
  command(c: number): void { this.cmds.push(c); }
  read(wx: number, wy: number): Input {
    let b = 0;
    if (this.enabled) { b = this.mouse | this.sticky; for (const k of this.held) b |= KEYS[k] ?? 0; }
    this.sticky = 0;
    const c = this.cmds.splice(0, 8);
    return { b, x: Math.round(wx), y: Math.round(wy), ...(c.length ? { c } : {}) };
  }
}
