/* ============================================================
 * PALCO — Player audio
 * Bufffer + playbackRate: tempo e tonalità ("key") regolabili
 * in modo indipendente, seek preciso, callback di fine brano.
 * ============================================================ */
'use strict';

class Player {
  constructor(ctx) {
    this.ctx = ctx;
    this.out = ctx.createGain();          // catena verso master -> analyser -> uscita
    this.src = null;
    this.buffer = null;
    this.rate = 1;                        // tempo: 1 = 100%
    this.keySemi = 0;                     // tonalità: semitoni
    this.offset = 0;                      // posizione (s) quando in pausa/stop
    this.startedAt = 0;
    this.playing = false;
    this.onend = null;
  }

  /* detune necessario affinché lo shift totale di tono = keySemi,
     compensando l'effetto del playbackRate sul pitch */
  get detune() {
    return this.keySemi * 100 - 1200 * Math.log2(this.rate);
  }

  load(buffer) {
    this.stop();
    this.buffer = buffer;
    this.offset = 0;
  }

  play(offset = 0) {
    if (!this.buffer) return;
    this.stopSrc();
    const src = this.ctx.createBufferSource();
    src.buffer = this.buffer;
    src.playbackRate.value = this.rate;
    src.detune.value = this.detune;
    src.connect(this.out);
    src.onended = () => {
      if (this.src === src && this.playing) {
        this.playing = false;
        this.offset = this.buffer.duration;
        if (this.onend) this.onend();
      }
    };
    const off = Math.max(0, Math.min(offset, this.buffer.duration - 0.01));
    src.start(0, off);
    this.src = src;
    this.startedAt = this.ctx.currentTime;
    this.offset = off;
    this.playing = true;
  }

  stopSrc() {
    if (this.src) {
      this.src.onended = null;
      try { this.src.stop(); } catch (e) { /* già fermato */ }
      try { this.src.disconnect(); } catch (e) { /* noop */ }
      this.src = null;
    }
  }

  stop() {
    this.stopSrc();
    this.playing = false;
  }

  /* pausa -> restituisce la posizione corrente */
  pause() {
    const t = this.currentTime();
    this.stopSrc();
    this.playing = false;
    this.offset = t;
    return t;
  }

  currentTime() {
    if (!this.playing) return this.offset;
    const dur = this.buffer ? this.buffer.duration : 0;
    return Math.min(this.offset + (this.ctx.currentTime - this.startedAt) * this.rate, dur);
  }

  seek(t) {
    const dur = this.buffer ? this.buffer.duration : 0;
    t = Math.max(0, Math.min(t, dur));
    if (this.playing) this.play(t);
    else this.offset = t;
  }

  /* Ri-applica i parametri correnti senza salti audibili */
  applyParams() {
    if (this.playing) {
      const t = this.currentTime();
      this.play(t);
    }
  }

  setRate(r) { this.rate = r; this.applyParams(); }
  setKey(k) { this.keySemi = k; this.applyParams(); }
}

if (typeof module !== 'undefined' && module.exports) module.exports = Player;
