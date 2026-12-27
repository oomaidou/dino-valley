/**
 * Tiny procedural soundscape — every sound is synthesized with WebAudio.
 * No assets, no network, gentle on the ears.
 */
export class DinoAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
    this.started = false;
    this._nextBird = 0;
    this._nextCricket = 0;
  }

  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return;
    }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = new AC();
      this.ctx = ctx;
      this.master = ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.56;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -18;
      comp.knee.value = 18;
      comp.ratio.value = 5;
      this.master.connect(comp);
      comp.connect(ctx.destination);

      // noise buffer reused for wind / footsteps / bites
      const len = Math.floor(ctx.sampleRate * 2.0);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this.noiseBuf = buf;
      this.startAmbient();
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    } catch {
      this.ctx = null;
    }
  }

  startAmbient() {
    if (this.started || !this.ctx) return;
    this.started = true;
    const ctx = this.ctx;
    // Soft valley wind
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 460;
    lp.Q.value = 0.25;
    const g = ctx.createGain();
    g.gain.value = 0.045;
    src.connect(lp); lp.connect(g); g.connect(this.master);
    src.start();
    this.windGain = g;
  }

  setMuted(muted) {
    this.muted = !!muted;
    if (this.ctx && this.master) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.56, this.ctx.currentTime, 0.04);
    }
    if (!this.muted) this.ensure();
  }

  toggleMuted() {
    this.setMuted(!this.muted);
    return this.muted;
  }

  _noise(duration, { gain = 0.1, type = 'lowpass', freq = 500, q = 0.7, slideTo = null, delay = 0 } = {}) {
    if (!this.ctx) return;
    try {
      const ctx = this.ctx;
      const t0 = ctx.currentTime + delay;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      src.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = type; f.frequency.setValueAtTime(freq, t0); f.Q.value = q;
      if (slideTo) f.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), t0 + duration);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
      src.connect(f); f.connect(g); g.connect(this.master);
      src.start(t0, Math.random() * 1.2, duration + 0.05);
    } catch { /* ignore */ }
  }

  _tone(freq, duration, { type = 'sine', gain = 0.15, to = null, delay = 0, attack = 0.01, pan = null } = {}) {
    if (!this.ctx) return;
    try {
      const ctx = this.ctx;
      const t0 = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t0);
      if (to) osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), t0 + duration);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
      let out = g;
      if (pan !== null && ctx.createStereoPanner) {
        const p = ctx.createStereoPanner();
        p.pan.value = pan;
        g.connect(p);
        out = p;
      }
      osc.connect(g); out.connect(this.master);
      osc.start(t0);
      osc.stop(t0 + duration + 0.05);
    } catch { /* ignore */ }
  }

  uiClick() {
    this.ensure();
    this._tone(520, 0.07, { type: 'triangle', gain: 0.07, to: 660 });
  }

  step(run = false) {
    const g = run ? 0.12 : 0.075;
    this._tone(run ? 64 : 55, 0.11, { type: 'sine', gain: g, to: 38 });
    this._noise(0.08, { gain: g * 0.65, freq: 180 });
  }

  playerAttack(species) {
    if (species === 'trike') {
      this._tone(86, 0.24, { type: 'sawtooth', gain: 0.16, to: 48 });
      this._noise(0.2, { gain: 0.13, freq: 420, slideTo: 180 });
    } else {
      this._tone(105, 0.2, { type: 'sawtooth', gain: 0.18, to: 52 });
      this._noise(0.14, { gain: 0.14, type: 'bandpass', freq: 780, q: 0.8, slideTo: 300 });
    }
  }

  playerHit() {
    this._tone(96, 0.19, { type: 'sine', gain: 0.23, to: 42 });
    this._noise(0.12, { gain: 0.15, freq: 380, slideTo: 130 });
  }

  hit() {
    this._tone(120, 0.1, { type: 'triangle', gain: 0.09, to: 60 });
  }

  playerHurt() {
    this._tone(170, 0.25, { type: 'sawtooth', gain: 0.18, to: 76 });
    this._noise(0.18, { gain: 0.13, type: 'bandpass', freq: 520, q: 0.9 });
  }

  hurtJuvenile() {
    this._tone(380, 0.2, { type: 'triangle', gain: 0.12, to: 170 });
  }

  preyAlarm() {
    this._tone(430, 0.1, { type: 'triangle', gain: 0.07, to: 620 });
    this._tone(560, 0.12, { type: 'triangle', gain: 0.06, to: 350, delay: 0.09 });
  }

  preyDown() {
    this._tone(190, 0.35, { type: 'sawtooth', gain: 0.1, to: 68 });
    this._noise(0.18, { gain: 0.1, freq: 300 });
  }

  killPredator() {
    this._tone(76, 0.28, { type: 'sine', gain: 0.22, to: 40 });
    this._noise(0.22, { gain: 0.15, freq: 270, slideTo: 100 });
  }

  predatorHiss() {
    this._noise(0.22, { gain: 0.14, type: 'bandpass', freq: 1900, q: 1.3, slideTo: 1100 });
    this._tone(310, 0.15, { type: 'sawtooth', gain: 0.08, to: 130 });
  }

  roar(big = true) {
    const len = big ? 0.85 : 0.6;
    this._tone(72, len, { type: 'sawtooth', gain: 0.22, to: 42, attack: 0.06 });
    this._tone(108, len * 0.9, { type: 'square', gain: 0.055, to: 55, attack: 0.08 });
    this._noise(len, { gain: 0.16, type: 'bandpass', freq: 320, q: 0.8, slideTo: 140 });
  }

  eat() {
    for (let i = 0; i < 3; i++) {
      this._noise(0.085, { gain: 0.14 - i * 0.02, type: 'bandpass', freq: 480 + i * 120, q: 0.9, delay: i * 0.095 });
    }
  }

  drink() {
    for (let i = 0; i < 3; i++) {
      this._tone(230 + i * 35, 0.13, { type: 'sine', gain: 0.08, to: 330 + i * 30, delay: i * 0.14 });
    }
  }

  nightfall() {
    this._tone(88, 1.0, { type: 'sine', gain: 0.07, to: 62, attack: 0.15 });
    this._noise(1.1, { gain: 0.045, freq: 300, slideTo: 180 });
  }

  dawn() {
    this._tone(760, 0.16, { type: 'sine', gain: 0.035, to: 1040, pan: -0.4 });
    this._tone(920, 0.18, { type: 'sine', gain: 0.03, to: 1200, delay: 0.16, pan: -0.2 });
  }

  win() {
    const notes = [262, 330, 392, 523];
    notes.forEach((f, i) => this._tone(f, 0.55, { type: 'triangle', gain: 0.11, delay: i * 0.17, attack: 0.04 }));
    this._tone(131, 1.0, { type: 'sine', gain: 0.1, attack: 0.1 });
  }

  lose() {
    const notes = [196, 165, 131, 98];
    notes.forEach((f, i) => this._tone(f, 0.55, { type: 'triangle', gain: 0.085, delay: i * 0.22, attack: 0.05 }));
    this._tone(65, 1.2, { type: 'sine', gain: 0.1, attack: 0.15 });
  }

  updateAmbient(dt, isNight = false) {
    if (!this.ctx || this.ctx.state !== 'running' || this.muted) return;
    const t = this.ctx.currentTime;
    if (this._nextBird === 0) this._nextBird = t + 2.5;
    if (this._nextCricket === 0) this._nextCricket = t + 3;
    if (!isNight && t > this._nextBird) {
      const base = 1900 + Math.random() * 1200;
      const pan = Math.random() * 1.4 - 0.7;
      const n = 2 + Math.floor(Math.random() * 2);
      for (let i = 0; i < n; i++) {
        this._tone(base, 0.12, { type: 'sine', gain: 0.022, to: base * 1.23, delay: i * 0.15, pan });
      }
      this._nextBird = t + 3.5 + Math.random() * 6.5;
    }
    if (isNight && t > this._nextCricket) {
      this._tone(3600 + Math.random() * 500, 0.1, { type: 'sine', gain: 0.012, pan: Math.random() * 1.2 - 0.6 });
      this._nextCricket = t + 1.8 + Math.random() * 3.5;
    }
  }
}
