/* ============================================================
 * PALCO — Rilevamento del tono vocale (autocorrelazione)
 * Misura la frequenza fondamentale dal microfono per il
 * punteggio in tempo reale. Nomi delle note in solfeggio.
 * ============================================================ */
'use strict';

const Pitch = (() => {

  const NOTE_NAMES = ['Do', 'Do#', 'Re', 'Re#', 'Mi', 'Fa', 'Fa#', 'Sol', 'Sol#', 'La', 'La#', 'Si'];

  const freqToMidi = f => 69 + 12 * Math.log2(f / 440);
  const midiToFreq = m => 440 * Math.pow(2, (m - 69) / 12);
  const midiToName = m => {
    const r = Math.round(m);
    return NOTE_NAMES[((r % 12) + 12) % 12] + (Math.floor(r / 12) - 1);
  };

  /* Converte "C4", "La3", "Sol#4", "Fa b3" -> MIDI */
  function noteNameToMidi(name) {
    const m = /^([A-Za-z\u00C0-\u017E]+)\s*(#|b|bb)?\s*(-?\d+)$/.exec(name.trim());   // v84 — escape unicode: nessun problema di encoding
    if (!m) return NaN;
    const base = m[1].toLowerCase();
    const map = { c: 0, do: 0, d: 2, re: 2, e: 4, mi: 4, f: 5, fa: 5, g: 7, sol: 7, a: 9, la: 9, b: 11, si: 11, h: 11 };
    if (!(base in map)) return NaN;
    let semi = map[base];
    if (m[2] === '#') semi += 1;
    else if (m[2] === 'b') semi -= 1;
    else if (m[2] === 'bb') semi -= 2;
    const oct = parseInt(m[3], 10);
    return semi + (oct + 1) * 12;
  }

  class Detector {
    constructor(ctx) {
      this.ctx = ctx;
      this.analyser = null;
      this.micSource = null;
      this.stream = null;
      this.buf = null;
    }

    /* start(opts) -> MediaStreamAudioSourceNode (per il monitor).
       opts: con le cuffie si disattivano i filtri del browser (qualità
       migliore); con gli altoparlanti servono anti-eco e anti-fruscio. */
    async start(opts) {
      const o = opts || {};
      const audio = {
        channelCount: 1,
        echoCancellation: o.echoCancellation !== false,
        noiseSuppression: o.noiseSuppression !== false,
        autoGainControl: o.autoGainControl !== false
      };
      if (o.deviceId) audio.deviceId = { exact: o.deviceId };
      this.stream = await navigator.mediaDevices.getUserMedia({ audio });
      this.micSource = this.ctx.createMediaStreamSource(this.stream);
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 2048;
      this.analyser.smoothingTimeConstant = 0;
      this.micSource.connect(this.analyser);
      this.buf = new Float32Array(this.analyser.fftSize);
      return this.micSource;
    }

    stop() {
      if (this.stream) this.stream.getTracks().forEach(t => t.stop());
      try { if (this.micSource) this.micSource.disconnect(); } catch (e) { /* noop */ }
      this.stream = this.micSource = this.analyser = null;
    }

    /* read() -> {freq|null, clarity, rms} */
    read() {
      if (!this.analyser || !this.buf) return null;
      const buf = this.buf;
      const SIZE = buf.length;
      const sr = this.ctx.sampleRate;
      this.analyser.getFloatTimeDomainData(buf);

      let rms = 0;
      for (let i = 0; i < SIZE; i++) rms += buf[i] * buf[i];
      rms = Math.sqrt(rms / SIZE);
      if (rms < 0.015) return { freq: null, clarity: 0, rms };

      // ritaglia silenzio iniziale/finale
      let r1 = 0, r2 = SIZE - 1;
      const th = 0.2;
      for (let i = 0; i < SIZE / 2; i++) { if (Math.abs(buf[i]) < th) { r1 = i; break; } }
      for (let i = 1; i < SIZE / 2; i++) { if (Math.abs(buf[SIZE - i]) < th) { r2 = SIZE - i; break; } }
      let b = buf.slice(r1, r2);
      let N = b.length;
      if (N < 64) { b = buf; N = SIZE; }

      const maxLag = Math.min(Math.floor(sr / 60), N - 2);   // fino a 60 Hz
      const minLag = Math.max(2, Math.floor(sr / 1300));    // fino a 1300 Hz
      if (maxLag <= minLag + 2) return { freq: null, clarity: 0, rms };

      let c0 = 0;
      for (let i = 0; i < N; i++) c0 += b[i] * b[i];
      if (c0 <= 0) return { freq: null, clarity: 0, rms };

      const corr = new Float64Array(maxLag + 1);
      let bestLag = -1, bestVal = -1;
      for (let lag = 0; lag <= maxLag; lag++) {
        let sum = 0;
        for (let i = 0; i < N - lag; i++) sum += b[i] * b[i + lag];
        sum /= N;
        corr[lag] = sum;
        if (lag >= minLag && lag <= maxLag - 2 && sum > bestVal) { bestVal = sum; bestLag = lag; }
      }
      if (bestLag < 0) return { freq: null, clarity: 0, rms };

      const clarity = bestVal / corr[0];
      if (clarity < 0.62) return { freq: null, clarity, rms };

      // interpolazione parabolica per maggiore precisione
      const x0 = corr[bestLag - 1], x1 = corr[bestLag], x2 = corr[bestLag + 1];
      const denom = x0 - 2 * x1 + x2;
      const shift = Math.abs(denom) > 1e-12 ? (x0 - x2) / (2 * denom) : 0;
      const lag = bestLag + (Math.abs(shift) < 1 ? shift : 0);
      if (lag <= 0) return { freq: null, clarity, rms };
      return { freq: sr / lag, clarity, rms };
    }
  }

  return { Detector, freqToMidi, midiToFreq, midiToName, noteNameToMidi };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = Pitch;
