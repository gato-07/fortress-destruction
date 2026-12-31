import type { GameEvent } from '../sim/sim.ts';
import { WEAPONS } from '../sim/weapons.ts';

/** Efectos y música sintetizados con Web Audio: sin archivos externos. */
export class Audio {
  private ctx: AudioContext | null = null; private master!: GainNode; private mus!: GainNode; private noise!: AudioBuffer;
  sfx = 0.7; music = 0.35; private last = new Map<string, number>(); private step = 0; private next = 0; playing = false;

  unlock(): void {
    if (this.ctx) { if (this.ctx.state === 'suspended') void this.ctx.resume(); return; }
    try {
      const c = this.ctx = new AudioContext(), comp = c.createDynamicsCompressor();
      comp.connect(c.destination);
      this.master = c.createGain(); this.master.connect(comp); this.mus = c.createGain(); this.mus.connect(comp);
      this.noise = c.createBuffer(1, c.sampleRate, c.sampleRate);
      const d = this.noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      this.volumes(this.sfx, this.music);
    } catch { this.ctx = null; }
  }
  volumes(s: number, m: number): void { this.sfx = s; this.music = m; if (this.ctx) { this.master.gain.value = s; this.mus.gain.value = m * 0.5; } }

  private tone(type: OscillatorType, f0: number, f1: number, dur: number, vol: number, pan = 0, at = 0, bus = this.master): void {
    const c = this.ctx!, t = at || c.currentTime, o = c.createOscillator(), g = c.createGain(), p = c.createStereoPanner();
    o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0008, t + dur); p.pan.value = pan;
    o.connect(g).connect(p).connect(bus); o.start(t); o.stop(t + dur + 0.02);
  }
  private hiss(freq: number, end: number, dur: number, vol: number, pan = 0, type: BiquadFilterType = 'lowpass', at = 0, bus = this.master): void {
    const c = this.ctx!, t = at || c.currentTime, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), p = c.createStereoPanner();
    s.buffer = this.noise; s.loop = true; f.type = type; f.frequency.setValueAtTime(freq, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, end), t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0008, t + dur); p.pan.value = pan;
    s.connect(f).connect(g).connect(p).connect(bus); s.start(t, Math.random() * 0.8); s.stop(t + dur + 0.02);
  }
  private gate(k: string, ms: number): boolean { const n = performance.now(); if (n - (this.last.get(k) ?? -1e9) < ms) return false; this.last.set(k, n); return true; }

  events(list: readonly GameEvent[], lx: number, ly: number, me: number): void {
    if (!this.ctx || this.ctx.state !== 'running' || this.sfx <= 0) return;
    for (const e of list) {
      const d = Math.hypot(e.x - lx, e.y - ly), v = Math.max(0, 1 - d / 620) ** 1.6, pan = Math.max(-0.8, Math.min(0.8, (e.x - lx) / 300)), mine = e.b === me;
      switch (e.t) {
        case 'boom': { const b = Math.min(3, e.a / 28), V = Math.max(e.b === 3 ? 0.8 : 0, v); if (V < 0.02 || !this.gate('boom', 35)) break; this.hiss(900 * b, 60, 0.35 + b * 0.35, 0.75 * V, pan); this.tone('sine', 130, 28, 0.35 + b * 0.25, 0.9 * V, pan); break; }
        case 'shot': {
          if (v < 0.03) break;
          const w = WEAPONS[e.a]!;
          if (w.kind === 'saw') { if (this.gate('saw' + e.b, 60)) this.tone('sawtooth', 95 + Math.random() * 30, 70, 0.09, 0.16 * v, pan); break; }
          if (w.kind === 'flame') { if (this.gate('fl' + e.b, 70)) this.hiss(700, 300, 0.16, 0.16 * v, pan, 'bandpass'); break; }
          if (w.kind === 'tesla' || w.kind === 'beam' || w.kind === 'push' || w.kind === 'melee') break; // suenan con su propio suceso
          if (w.kind === 'rail') { this.tone('sawtooth', 1800, 90, 0.5, 0.35 * v, pan); this.hiss(5000, 400, 0.4, 0.3 * v, pan); break; }
          if (w.key === 'mortero_fijo') { this.tone('sine', 150, 40, 0.3, 0.8 * v, pan); this.hiss(700, 120, 0.3, 0.5 * v, pan); break; }
          if (w.cat === 'explosivo') { this.hiss(500, 1400, 0.22, 0.35 * v, pan, 'bandpass'); this.tone('triangle', 170, 60, 0.16, 0.4 * v, pan); break; }
          if (!this.gate('sh' + e.b, 28)) break;
          const h = w.dmg * w.pellets;
          this.hiss(h > 60 ? 2600 : 4200, 250, h > 60 ? 0.24 : 0.08, (h > 60 ? 0.5 : 0.24) * v, pan); this.tone('square', h > 60 ? 190 : 340, 60, h > 60 ? 0.14 : 0.05, 0.16 * v, pan);
          break;
        }
        case 'arc': if (v > 0.03 && this.gate('arc', 45)) { this.hiss(6500, 1200, 0.09, 0.22 * v, pan, 'highpass'); this.tone('sawtooth', 120 + Math.random() * 500, 60, 0.08, 0.14 * v, pan); } break;
        case 'beam': if (v > 0.03 && this.gate('beam', 50)) this.tone('sawtooth', 620 + Math.random() * 40, 560, 0.08, 0.08 * v, pan); break;
        case 'sonic': if (v > 0.03) { this.tone('sine', 420, 40, 0.45, 0.8 * v, pan); this.tone('triangle', 900, 90, 0.3, 0.25 * v, pan); } break;
        case 'slam': if (v > 0.03) { this.tone('sine', 150, 36, 0.2, 0.7 * v, pan); this.hiss(1800, 200, 0.12, 0.35 * v, pan); } break;
        case 'orbital': if (this.gate('orb', 70)) { const V = Math.max(0.2, v); this.tone('sawtooth', 210 + Math.random() * 60, 90, 0.14, 0.22 * V, pan); this.hiss(3000, 300, 0.12, 0.25 * V, pan); } break;
        case 'launch': if (v > 0.02) { this.tone('sine', 190, 30, 0.5, 0.9 * v, pan); this.hiss(1600, 120, 0.4, 0.6 * v, pan); this.tone('triangle', 500, 1500, 0.5, 0.12 * v, pan); } break;
        case 'ignite': if (v > 0.03) { this.hiss(1400, 300, 0.5, 0.4 * v, pan, 'bandpass'); this.hiss(6000, 3000, 0.06, 0.3 * v, pan, 'highpass'); } break;
        case 'boing': if (v > 0.05) this.tone('triangle', 180, 720, 0.22, 0.3 * v, pan); break;
        case 'steam': if (v > 0.05) this.hiss(5000, 2500, 0.7, 0.2 * v, pan, 'highpass'); break;
        case 'build': if (v > 0.05) for (let i = 0; i < 3; i++) this.tone('square', 260 + i * 60, 140, 0.05, 0.13 * v, pan, this.ctx.currentTime + i * 0.07); break;
        case 'dig': if (v > 0.05 && this.gate('dig', 45)) { this.hiss(e.b ? 3200 : 1300, 300, 0.07, 0.22 * v, pan, 'bandpass'); if (e.b) this.tone('square', 1300, 1700, 0.06, 0.06 * v, pan); } break;
        case 'spark': if (v > 0.1 && this.gate('spark', 40)) this.hiss(5200, 1800, 0.04, 0.1 * v, pan, 'highpass'); break;
        case 'hit': if (v > 0.05 && this.gate('hit', 40)) this.hiss(700, 200, 0.08, 0.34 * v, pan); break;
        case 'sever': if (v > 0.03) { this.hiss(1800, 140, 0.2, 0.5 * v, pan); this.tone('sawtooth', 160, 45, 0.16, 0.22 * v, pan); } break;
        case 'thud': if (v > 0.05 && this.gate('thud', 50)) this.tone('sine', 100, 34, 0.16, Math.min(0.7, 0.15 + e.a / 500) * v, pan); break;
        case 'collapse': if (this.gate('col', 300)) this.hiss(420, 60, 1.3, 0.7 * Math.max(0.15, v), pan); break;
        case 'gold': if (mine && this.gate('gold', 60)) { this.tone('square', 990, 990, 0.05, 0.07); this.tone('square', 1480, 1480, 0.12, 0.07, 0, this.ctx.currentTime + 0.05); } break;
        case 'buy': case 'loot': if (mine) { this.tone('square', 520, 780, 0.09, 0.1); this.tone('square', 1040, 1040, 0.12, 0.08, 0, this.ctx.currentTime + 0.08); } break;
        case 'reload': if (mine) { this.hiss(2500, 1500, 0.03, 0.2, 0, 'bandpass'); this.hiss(1800, 900, 0.04, 0.25, 0, 'bandpass', this.ctx.currentTime + 0.07); } break;
        case 'repair': if (v > 0.05) this.tone('triangle', 420, 640, 0.09, 0.2 * v, pan); break;
        case 'empty': if (mine) this.hiss(3000, 2000, 0.025, 0.25, 0, 'bandpass'); break;
        case 'pack': if (v > 0.03) { this.hiss(4500, 900, 0.8, 0.4 * v, pan, 'highpass'); this.tone('sawtooth', 700, 80, 0.5, 0.2 * v, pan); } break;
        case 'jump': if (v > 0.2 && this.gate('jump', 60)) this.tone('triangle', 190, 300, 0.07, 0.09 * v, pan); break;
        case 'clink': if (v > 0.1 && this.gate('clink', 50)) this.tone('square', 900, 600, 0.03, 0.05 * v, pan); break;
        case 'siren': case 'sudden': for (let i = 0; i < 3; i++) this.tone('sawtooth', 420, 760, 0.42, 0.12, 0, this.ctx.currentTime + i * 0.5); break;
        case 'module': this.tone('sawtooth', 500, 50, 0.9, 0.3); break;
        case 'win': [523, 659, 784, 1047].forEach((f, i) => this.tone('square', f, f, 0.28, 0.12, 0, this.ctx!.currentTime + i * 0.14)); break;
      }
    }
  }
  jet(on: boolean): void { if (on && this.ctx?.state === 'running' && this.gate('jet', 55)) this.hiss(900, 500, 0.12, 0.11, 0, 'bandpass'); }
  /** Motor del vehículo que se lleva; '' si va a pie. */
  engine(type: string, v: number): void {
    if (!type || this.ctx?.state !== 'running') return;
    if (type === 'helicoptero') { if (this.gate('motor', 85)) this.hiss(420 + v * 60, 120, 0.09, 0.2, 0, 'lowpass'); } else if (type === 'zepelin') { if (this.gate('motor', 130)) this.tone('triangle', 62 + v * 10, 52, 0.16, 0.13); } else if (this.gate('motor', 90)) { this.tone('sawtooth', 58 + v * 22, 46, 0.1, 0.06); if (v > 0.3) this.hiss(1500, 600, 0.08, 0.06, 0, 'bandpass'); }
  }
  click(): void { this.unlock(); if (this.ctx) this.tone('square', 620, 820, 0.05, 0.07); }

  /** Secuenciador: marcha en re menor, 16 pasos por compás. */
  tick(): void {
    const c = this.ctx;
    if (!c || c.state !== 'running' || !this.playing || this.music <= 0) { this.next = 0; return; }
    if (this.next < c.currentTime - 0.3) this.next = c.currentTime + 0.05;
    const bass = [38, 38, 34, 36, 38, 38, 41, 33], lead = [62, 0, 65, 0, 69, 0, 67, 65, 64, 0, 0, 60, 62, 0, 0, 0, 62, 0, 65, 0, 70, 0, 69, 67, 69, 0, 0, 0, 0, 0, 57, 60];
    const hz = (n: number): number => 440 * 2 ** ((n - 69) / 12);
    while (this.next < c.currentTime + 0.15) {
      const s = this.step++, bar = Math.floor(s / 16) % 8, q = s % 16, t = this.next;
      this.next += 0.118;
      if (q % 4 === 0 || q === 6 || q === 14) this.tone('triangle', hz(bass[bar]!), hz(bass[bar]!), 0.2, 0.5, 0, t, this.mus);
      if (q === 0 || q === 8 || q === 10) this.tone('sine', 120, 40, 0.12, 0.6, 0, t, this.mus);
      if (q === 4 || q === 12) this.hiss(2600, 700, 0.12, 0.22, 0, 'bandpass', t, this.mus);
      if (q % 2 === 0) this.hiss(8000, 6000, 0.03, 0.07, 0.2, 'highpass', t, this.mus);
      const n = lead[s % 32]!;
      if (bar >= 2 && n) this.tone('square', hz(n), hz(n), 0.17, 0.09, -0.15, t, this.mus);
      if (bar >= 6 && q % 4 === 2) this.tone('square', hz(bass[bar]! + 36), hz(bass[bar]! + 36), 0.08, 0.05, 0.3, t, this.mus);
    }
  }
}
