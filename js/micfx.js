/* ============================================================
 * PALCO — Catena microfono pulita
 * Porting da sci-fi_karaoke (src/lib/engine.ts): highpass, noise
 * gate con calibrazione, compressore, monitor e effetti voce
 * (riverbero a convoluzione, eco, ring-mod) con preset.
 * Tutto Web Audio: nessun sintetizzatore, nessuna risorsa esterna.
 * ============================================================ */
'use strict';

const MicFX = (() => {

  /* Preset "Effetti voce": stessi valori di FX_PRESETS in engine.ts */
  const PRESET = {
    secco:      { label: 'Secco',      reverb: 0,    echo: 0,    ring: 0,    ringHz: 30 },
    studio:     { label: 'Studio',     reverb: 0.18, echo: 0,    ring: 0,    ringHz: 30 },
    arena:      { label: 'Arena',      reverb: 0.35, echo: 0.20, ring: 0,    ringHz: 30 },
    cattedrale: { label: 'Cattedrale', reverb: 0.72, echo: 0.10, ring: 0,    ringHz: 30 },
    cyborg:     { label: 'Cyborg',     reverb: 0.15, echo: 0.10, ring: 0.65, ringHz: 42 },
    alieno:     { label: 'Alieno',     reverb: 0.30, echo: 0.38, ring: 0.50, ringHz: 9  },
  };

  /* Risposta all'impulso del riverbero: rumore filtrato (lowpass) con
     decadimento esponenziale, come makeImpulse() in engine.ts. Così il
     riverbero è morbido e non aggiunge fruscio. */
  function makeImpulse(ctx, seconds, decay) {
    const rate = ctx.sampleRate;
    const len = Math.max(1, Math.floor(rate * (seconds || 2.4)));
    const ir = ctx.createBuffer(2, len, rate);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const env = Math.pow(1 - i / len, decay || 3.2);
        const n = Math.random() * 2 - 1;
        lp += 0.35 * (n - lp);
        d[i] = lp * env * (i < 40 ? i / 40 : 1);
      }
    }
    return ir;
  }

  class Chain {
    /* ctx: AudioContext; src: MediaStreamAudioSourceNode del microfono;
       dest: nodo di uscita (di norma il master dell'app). */
    constructor(ctx, src, dest) {
      this.ctx = ctx;
      this.src = src;
      this.dest = dest;
      this.on = true;
      this.open = false;
      this.holdUntil = 0;
      this.rms = 0;
      this.threshold = 0.012;     // soglia lineare del noise gate
      this.monitor = false;
      this.micVol = 0.7;
      this._timer = null;

      // --- catena principale: hp -> gate -> compressore -> volume -> monitor
      this.hp = ctx.createBiquadFilter();
      this.hp.type = 'highpass';
      this.hp.frequency.value = 85;
      this.hp.Q.value = 0.7;

      this.analyser = ctx.createAnalyser();
      this.analyser.fftSize = 2048;
      this.analyser.smoothingTimeConstant = 0;
      this.buf = new Float32Array(this.analyser.fftSize);

      this.gate = ctx.createGain();
      this.gate.gain.value = 0;

      this.comp = ctx.createDynamicsCompressor();
      this.comp.threshold.value = -26;
      this.comp.knee.value = 14;
      this.comp.ratio.value = 3;
      this.comp.attack.value = 0.006;
      this.comp.release.value = 0.2;

      this.micGain = ctx.createGain();
      this.micGain.gain.value = this.micVol;

      this.micMaster = ctx.createGain();
      this.micMaster.gain.value = 0.9;

      this.micMon = ctx.createGain();
      this.micMon.gain.value = 0;

      this.src.connect(this.hp);
      this.hp.connect(this.analyser);
      this.hp.connect(this.gate);
      this.gate.connect(this.comp);
      this.comp.connect(this.micGain);
      this.micGain.connect(this.micMaster);
      this.micMaster.connect(this.micMon);
      this.micMon.connect(dest);

      // --- effetti: riverbero (convolver), eco (delay), ring-mod
      this.revSend = ctx.createGain(); this.revSend.gain.value = 0;
      this.revWet = ctx.createGain();  this.revWet.gain.value = 1.1;
      this.conv = ctx.createConvolver();
      try { this.conv.buffer = makeImpulse(ctx); } catch (e) { /* noop */ }
      this.micMaster.connect(this.revSend);
      this.revSend.connect(this.conv);
      this.conv.connect(this.revWet);
      this.revWet.connect(this.micMon);

      this.echoSend = ctx.createGain(); this.echoSend.gain.value = 0;
      this.echoWet = ctx.createGain();  this.echoWet.gain.value = 0.9;
      this.delay = ctx.createDelay(1.5);
      this.delay.delayTime.value = 0.32;
      this.fb = ctx.createGain(); this.fb.gain.value = 0.34;
      this.dlp = ctx.createBiquadFilter();
      this.dlp.type = 'lowpass'; this.dlp.frequency.value = 3800;
      this.micMaster.connect(this.echoSend);
      this.echoSend.connect(this.delay);
      this.delay.connect(this.dlp);
      this.dlp.connect(this.fb);
      this.fb.connect(this.delay);
      this.dlp.connect(this.echoWet);
      this.echoWet.connect(this.micMon);

      this.ringGain = ctx.createGain(); this.ringGain.gain.value = 0;
      this.ringOsc = ctx.createOscillator();
      this.ringOsc.frequency.value = 40;
      this.ringOsc.connect(this.ringGain.gain);
      this.ringOsc.start();
      this.ringWet = ctx.createGain(); this.ringWet.gain.value = 0;
      this.micMaster.connect(this.ringGain);
      this.ringGain.connect(this.ringWet);
      this.ringWet.connect(this.micMon);

      this.fx = { reverb: 0, echo: 0, ring: 0, ringHz: 30 };
      this._timer = setInterval(() => this._process(), 33);
    }

    /* Segue il rumore di fondo: apre il gate soltanto quando la voce
       supera la soglia, la chiude dopo 0,18 s di silenzio. */
    _process() {
      if (!this.on) return;
      try {
        this.analyser.getFloatTimeDomainData(this.buf);
      } catch (e) { return; }
      let s = 0;
      const b = this.buf;
      for (let i = 0; i < b.length; i++) s += b[i] * b[i];
      const r = Math.sqrt(s / b.length);
      this.rms = r;
      const now = this.ctx.currentTime;
      const openT = this.threshold;
      const closeT = this.threshold * 0.6;
      if (r > openT || (this.open && r > closeT)) {
        this.holdUntil = now + 0.18;
        if (!this.open) {
          this.open = true;
          this.gate.gain.setTargetAtTime(1, now, 0.012);
        }
      } else if (this.open && now > this.holdUntil) {
        this.open = false;
        this.gate.gain.setTargetAtTime(0, now, 0.07);
      }
    }

    setThreshold(v) {
      const n = Math.max(0.001, Math.min(0.2, +v || 0.012));
      this.threshold = n;
      return n;
    }

    /* Misura il rumore di fondo per "ms" millisecondi e imposta la soglia
       del gate (come calibrateNoise() in engine.ts). Resta in silenzio. */
    calibrate(ms) {
      const vals = [];
      const t0 = (typeof performance !== 'undefined' ? performance.now() : Date.now());
      const dur = ms || 1400;
      return new Promise(resolve => {
        const step = () => {
          vals.push(this.rms);
          const t = (typeof performance !== 'undefined' ? performance.now() : Date.now());
          if (t - t0 < dur) { setTimeout(step, 40); return; }
          vals.sort((a, b) => a - b);
          const floor = vals[Math.floor(vals.length * 0.9)] || 0.003;
          const thr = Math.min(0.05, Math.max(0.006, floor * 2.6));
          this.threshold = thr;
          resolve(thr);
        };
        step();
      });
    }

    setMonitor(on) {
      this.monitor = !!on;
      if (this.ctx) this.micMon.gain.setTargetAtTime(this.monitor ? 1 : 0, this.ctx.currentTime, 0.02);
      return this.monitor;
    }

    setMicVolume(v) {
      const n = Math.max(0, Math.min(1.5, +v || 0));
      this.micVol = n;
      if (this.ctx) this.micGain.gain.setTargetAtTime(n, this.ctx.currentTime, 0.03);
      return n;
    }

    setFx(reverb, echo, ring, ringHz) {
      if (!this.ctx) return;
      const n = this.ctx.currentTime;
      const r = Math.max(0, Math.min(1, +reverb || 0));
      const e = Math.max(0, Math.min(0.7, +echo || 0));
      const g = Math.max(0, Math.min(1, +ring || 0));
      this.fx = { reverb: r, echo: e, ring: g, ringHz: +ringHz || 30 };
      this.revSend.gain.setTargetAtTime(r, n, 0.05);
      this.echoSend.gain.setTargetAtTime(e, n, 0.05);
      this.ringWet.gain.setTargetAtTime(g, n, 0.05);
      this.ringOsc.frequency.setTargetAtTime(this.fx.ringHz, n, 0.05);
      return this.fx;
    }

    applyPreset(nome) {
      const p = PRESET[nome] || PRESET.secco;
      this.setFx(p.reverb, p.echo, p.ring, p.ringHz);
      return p;
    }

    level() { return { rms: this.rms, open: this.open, threshold: this.threshold }; }

    dispose() {
      this.on = false;
      if (this._timer) { clearInterval(this._timer); this._timer = null; }
      const nodes = [this.src, this.hp, this.analyser, this.gate, this.comp,
        this.micGain, this.micMaster, this.micMon, this.revSend, this.revWet,
        this.conv, this.echoSend, this.echoWet, this.delay, this.fb, this.dlp,
        this.ringGain, this.ringWet];
      for (const nd of nodes) { try { nd.disconnect(); } catch (e) { /* noop */ } }
      try { this.ringOsc.stop(); } catch (e) { /* noop */ }
      try { this.ringOsc.disconnect(); } catch (e) { /* noop */ }
    }
  }

  return { PRESET, Chain, makeImpulse };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = MicFX;
if (typeof window !== 'undefined') window.MicFX = MicFX;
