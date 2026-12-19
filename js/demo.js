/* ============================================================
 * PALCO — Canzone demo "Luce nella Notte"
 * Composizione originale generata con Web Audio (OfflineAudioContext):
 * melodia + basso + pad + batteria + click di count-in.
 * Include testi sincronizzati parola-per-parola e track note.
 * ============================================================ */
'use strict';

const Demo = (() => {

  const BPM = 96;
  const SPB = 60 / BPM;                 // secondi per battito
  const TOTAL_BEATS = 40;               // 10 battute da 4/4
  const TAIL = 2.2;                     // coda nella resa

  const TITLE = 'Luce nella Notte';
  const ARTIST = 'Palco Studio · demo';

  const midiFreq = m => 440 * Math.pow(2, (m - 69) / 12);

  /* [battito, durata, midi, sillaba] — una sillaba per nota */
  const M = [
    [4,  1, 60, 'Sto'], [5,  1, 64, 'can'], [6,  1, 67, 'tan'], [7,  1, 64, 'do'],
    [8,  1, 69, 'la'],  [9,  1, 67, 'mia'], [10, 1, 64, 'can'], [11, 1, 62, 'zone'],
    [12, 1, 57, 'Le'],  [13, 1, 60, 'pa'],  [14, 1, 64, 'ro'],  [15, 1, 60, 'le'],
    [16, 1, 69, 'vo'],  [17, 1, 67, 'lan'], [18, 1, 64, 'no'],  [19, 1, 64, 'oltre'],
    [20, 1, 64, 'Fin'], [21, 1, 67, 'ché'], [22, 1, 72, 'du'],  [23, 1, 69, 'ra'],
    [24, 1, 67, 'la'],  [25, 1, 64, 'me'],  [26, 1, 62, 'lo'],  [27, 1, 64, 'dia'],
    [28, 1, 60, 'An'],  [29, 1, 62, 'che'], [30, 1, 64, 'tu'],  [31, 1, 65, 'can'],
    [32, 1, 64, 'te'],  [33, 1, 62, 'rai'], [34, 1, 64, 'con'], [35, 1, 62, 'me'],
    [36, 1, 67, 'Per'], [37, 1, 72, 'sem'], [38, 2, 72, 'pre'],
  ];

  /* righe di testo: sillabe raggruppate in parole */
  const LINES = [
    { beat: 4,  words: [['Sto'], ['can', 'tan', 'do'], ['la'], ['mia'], ['can', 'zone']] },
    { beat: 12, words: [['Le'], ['pa', 'ro', 'le'], ['vo', 'lan', 'no'], ['oltre']] },
    { beat: 20, words: [['Fin', 'ché'], ['du', 'ra'], ['la'], ['me', 'lo', 'dia']] },
    { beat: 28, words: [['An', 'che'], ['tu'], ['can', 'te', 'rai'], ['con'], ['me']] },
    { beat: 36, words: [['Per'], ['sem', 'pre']] },
  ];

  /* accordi per battuta: basso (midi) + voicing del pad */
  const CHORDS = [
    { b: 0,  bass: 36, pad: [60, 64, 67] },  // Do
    { b: 4,  bass: 36, pad: [60, 64, 67] },  // Do
    { b: 8,  bass: 43, pad: [59, 62, 67] },  // Sol
    { b: 12, bass: 45, pad: [57, 60, 64] },  // La min
    { b: 16, bass: 41, pad: [57, 60, 65] },  // Fa
    { b: 20, bass: 36, pad: [60, 64, 67] },  // Do
    { b: 24, bass: 41, pad: [57, 60, 65] },  // Fa
    { b: 28, bass: 41, pad: [57, 60, 65] },  // Fa
    { b: 32, bass: 43, pad: [59, 62, 67] },  // Sol
    { b: 36, bass: 36, pad: [60, 64, 67] },  // Do
  ];

  /* ---------------- strumenti ---------------- */

  let _noise = null;
  function noiseBuffer(off) {
    if (_noise) return _noise;
    const len = Math.floor(off.sampleRate * 1);
    const b = off.createBuffer(1, len, off.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    _noise = b;
    return b;
  }

  function melodyNote(off, dest, t, freq, dur) {
    const o1 = off.createOscillator(); o1.type = 'triangle'; o1.frequency.value = freq;
    const o2 = off.createOscillator(); o2.type = 'sine';     o2.frequency.value = freq; o2.detune.value = 6;
    const f = off.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 3400; f.Q.value = 0.4;
    const g = off.createGain();
    const peak = 0.22, sus = 0.15;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + 0.02);
    g.gain.exponentialRampToValueAtTime(sus, t + 0.16);
    const rel = Math.min(0.09, dur * 0.35);
    g.gain.setValueAtTime(sus, Math.max(t + 0.16, t + dur - rel));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o1.connect(f); o2.connect(f); f.connect(g); g.connect(dest);
    const lfo = off.createOscillator(); lfo.frequency.value = 5.3;
    const lg = off.createGain(); lg.gain.value = 4;
    lfo.connect(lg); lg.connect(o1.detune); lg.connect(o2.detune);
    o1.start(t); o2.start(t); lfo.start(t);
    o1.stop(t + dur + 0.05); o2.stop(t + dur + 0.05); lfo.stop(t + dur + 0.05);
  }

  function bassNote(off, dest, t, freq, dur) {
    const o = off.createOscillator(); o.type = 'sine'; o.frequency.value = freq;
    const g = off.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.30, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.17, t + 0.12);
    g.gain.setValueAtTime(0.17, Math.max(t + 0.12, t + dur - 0.1));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(dest);
    o.start(t); o.stop(t + dur + 0.05);
  }

  function padNote(off, dest, t, freq, dur) {
    const o = off.createOscillator(); o.type = 'triangle'; o.frequency.value = freq;
    o.detune.value = Math.random() * 8 - 4;
    const f = off.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 850;
    const g = off.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.05, t + 0.35);
    g.gain.setValueAtTime(0.05, Math.max(t + 0.35, t + dur - 0.4));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(f); f.connect(g); g.connect(dest);
    o.start(t); o.stop(t + dur + 0.05);
  }

  function kick(off, dest, t) {
    const o = off.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(150, t);
    o.frequency.exponentialRampToValueAtTime(45, t + 0.11);
    const g = off.createGain();
    g.gain.setValueAtTime(0.5, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    o.connect(g); g.connect(dest);
    o.start(t); o.stop(t + 0.18);
  }

  function hat(off, dest, t, vel = 1) {
    const src = off.createBufferSource(); src.buffer = noiseBuffer(off);
    const f = off.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 7500;
    const g = off.createGain();
    g.gain.setValueAtTime(0.13 * vel, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
    src.connect(f); f.connect(g); g.connect(dest);
    src.start(t); src.stop(t + 0.06);
  }

  function click(off, dest, t, freq) {
    const o = off.createOscillator(); o.type = 'square'; o.frequency.value = freq;
    const g = off.createGain();
    g.gain.setValueAtTime(0.11, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.04);
    o.connect(g); g.connect(dest);
    o.start(t); o.stop(t + 0.05);
  }

  /* ---------------- resa offline ---------------- */

  async function render() {
    const sr = 44100;
    const dur = TOTAL_BEATS * SPB + TAIL;
    const off = new OfflineAudioContext(2, Math.ceil(sr * dur), sr);

    const master = off.createGain(); master.gain.value = 0.9;
    const comp = off.createDynamicsCompressor();
    comp.threshold.value = -14; comp.knee.value = 8; comp.ratio.value = 4;
    master.connect(comp); comp.connect(off.destination);

    // batteria (battute 0..8) + click di count-in
    for (let bar = 0; bar < 9; bar++) {
      const t0 = bar * 4 * SPB;
      kick(off, master, t0);
      kick(off, master, t0 + 2 * SPB);
      hat(off, master, t0 + 1 * SPB, 0.55);
      hat(off, master, t0 + 3 * SPB, 0.85);
      hat(off, master, t0 + 1.5 * SPB, 0.3);
      hat(off, master, t0 + 3.5 * SPB, 0.3);
    }
    for (let i = 0; i < 4; i++) click(off, master, i * SPB, i === 3 ? 1250 : 840);

    // basso: fonica + quinta a metà battuta
    for (const c of CHORDS) {
      const t = c.b * SPB;
      bassNote(off, master, t, midiFreq(c.bass), 1.7 * SPB);
      bassNote(off, master, t + 2 * SPB, midiFreq(c.bass + 7), 1.7 * SPB);
    }

    // pad: accordo lungo tutta la battuta
    for (const c of CHORDS) {
      for (const n of c.pad) padNote(off, master, c.b * SPB, midiFreq(n), 4 * SPB + 0.08);
    }

    // melodia
    for (const [b, d, m] of M) melodyNote(off, master, b * SPB, midiFreq(m), d * SPB);

    return off.startRendering();
  }

  /* ---------------- testi e track note ---------------- */

  function buildLines() {
    const lines = [];
    let ni = 0;
    for (const def of LINES) {
      const notes = M.slice(ni, ni + def.words.flat().length);
      ni += notes.length;
      const chars = [];
      let sylIdx = 0;
      let firstWord = true;
      for (const word of def.words) {
        /* lo spazio separa le PAROLE, non le sillabe (v68) */
        if (!firstWord) chars.push({ t: notes[sylIdx][0] * SPB, text: ' ' });
        firstWord = false;
        for (const syl of word) {
          const note = notes[sylIdx];
          const sStart = note[0] * SPB;
          const sEnd = (sylIdx + 1 < notes.length ? notes[sylIdx + 1][0] : note[0] + note[1]) * SPB;
          [...syl].forEach((ch, ci) => {
            chars.push({ t: sStart + (ci / Math.max(1, syl.length)) * (sEnd - sStart), text: ch });
          });
          sylIdx++;
        }
      }
      const text = def.words.map(w => w.join('')).join(' ');
      lines.push({ time: def.beat * SPB, text, chars });
    }
    return lines;
  }

  function buildPitch() {
    return M.map(([b, d, m]) => ({ s: b * SPB, e: (b + d) * SPB, midi: m }));
  }

  let cache = null;
  function load() {
    if (cache) return Promise.resolve(cache);
    return render().then(buffer => {
      const lines = buildLines();
      const pitch = buildPitch();
      const lrcText = LRC.build(lines, { title: TITLE, artist: ARTIST });
      cache = { title: TITLE, artist: ARTIST, buffer, lines, pitch, lrcText, duration: buffer.duration };
      return cache;
    });
  }

  return { load, TITLE, ARTIST };
})();
