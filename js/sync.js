/* ============================================================
 * PALCO — Auto-Karaoke Lab
 * Analisi del brano (envelope vocale + onsets) e allineamento
 * automatico del testo, oppure allineamento "tap" guidato.
 * ============================================================ */
'use strict';

const Sync = (() => {

  const FRAME = 0.02;      // 20 ms per frame
  const HOP_S = 0.02;

  /* --- filtri biquad (RBJ) per isolare la banda vocale --- */
  function biquadCoeffs(type, freq, sr, Q) {
    const w0 = 2 * Math.PI * freq / sr;
    const cw = Math.cos(w0), sw = Math.sin(w0);
    const alpha = sw / (2 * Q);
    let b0, b1, b2, a0, a1, a2;
    if (type === 'highpass') {
      b0 = (1 + cw) / 2; b1 = -(1 + cw); b2 = (1 + cw) / 2;
    } else {
      b0 = (1 - cw) / 2; b1 = 1 - cw; b2 = (1 - cw) / 2;
    }
    a0 = 1 + alpha; a1 = -2 * cw; a2 = 1 - alpha;
    return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
  }

  function applyBiquad(data, c) {
    const [b0, b1, b2, a1, a2] = c;
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < data.length; i++) {
      const x = data[i];
      const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      x2 = x1; x1 = x; y2 = y1; y1 = y;
      data[i] = y;
    }
  }

  /* --- analisi: segmenti vocali + onsets --- */
  function analyze(buffer) {
    const sr = buffer.sampleRate;
    const n = buffer.length;
    const ch = Math.min(2, buffer.numberOfChannels);
    const L = buffer.getChannelData(0);
    const R = ch > 1 ? buffer.getChannelData(1) : L;

    let mix = new Float32Array(n);
    for (let i = 0; i < n; i++) mix[i] = (L[i] + R[i]) * 0.5;

    // banda vocale ~180 Hz – 3.8 kHz
    applyBiquad(mix, biquadCoeffs('highpass', 180, sr, 0.7));
    applyBiquad(mix, biquadCoeffs('lowpass', 3800, sr, 0.7));

    const hop = Math.max(1, Math.round(sr * HOP_S));
    const win = Math.max(2, Math.round(sr * 0.04));
    const frames = Math.max(1, Math.floor((n - win) / hop));
    const energy = new Float32Array(frames);
    for (let f = 0; f < frames; f++) {
      const off = f * hop;
      let s = 0;
      for (let i = 0; i < win; i += 2) { const v = mix[off + i]; s += v * v; }
      energy[f] = Math.sqrt(s / (win / 2));
    }
    const sorted = Array.from(energy).sort((a, b) => a - b);
    const pct = p => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
    const floor = pct(0.30), peak = pct(0.98);
    const th = Math.max(floor * 2.2, peak * 0.10);

    const mergeGap = Math.round(0.35 / HOP_S);
    const minLen = Math.round(0.55 / HOP_S);
    let segs = [];
    let start = -1, lastActive = -1;
    for (let f = 0; f < frames; f++) {
      if (energy[f] > th) {
        if (start < 0) start = f;
        lastActive = f;
      } else if (start >= 0 && f - lastActive > mergeGap) {
        if (lastActive - start >= minLen) segs.push({ s: start * HOP_S, e: lastActive * HOP_S + 0.04 });
        start = -1;
      }
    }
    if (start >= 0 && lastActive - start >= minLen) segs.push({ s: start * HOP_S, e: lastActive * HOP_S + 0.04 });

    // dividi i segmenti lunghi (> 8 s) al punto di minimo energetico
    const splitLong = (sg, depth) => {
      const dur = sg.e - sg.s;
      if (dur <= 8 || depth > 4) return [sg];
      const f0 = Math.max(0, Math.floor(sg.s / HOP_S));
      const f1 = Math.min(frames - 1, Math.ceil(sg.e / HOP_S));
      let minF = f0;
      for (let f = f0 + 1; f < f1; f++) if (energy[f] < energy[minF]) minF = f;
      const a = { s: sg.s, e: minF * HOP_S };
      const b = { s: minF * HOP_S, e: sg.e };
      if (a.e - a.s < 0.8 || b.e - b.s < 0.8) return [sg];
      return [...splitLong(a, depth + 1), ...splitLong(b, depth + 1)];
    };
    if (segs.length) segs = segs.flatMap(sg => splitLong(sg, 0));

    // onsets: picchi del flusso di energia
    const flux = new Float32Array(frames);
    for (let f = 1; f < frames; f++) flux[f] = Math.max(0, Math.sqrt(energy[f]) - Math.sqrt(energy[f - 1]));
    const fsorted = Array.from(flux).sort((a, b) => a - b);
    const fth = Math.max(fsorted[Math.floor(fsorted.length * 0.75)] * 1.3, 1e-6);
    const minDist = Math.round(0.12 / HOP_S);
    const onsets = [];
    let last = -minDist;
    for (let f = 1; f < frames - 1; f++) {
      if (flux[f] > fth && flux[f] >= flux[f - 1] && flux[f] >= flux[f + 1] && f - last >= minDist) {
        onsets.push({ t: f * HOP_S, e: flux[f] });
        last = f;
      }
    }

    // Filtra gli onsets "a fiato": tieni solo i picchi con una fondamentale
    // chiara (voce), scartando batteria e transitori strumentali.
    let onsetsVocali = [];
    if (onsets.length) {
      for (const o of onsets) {
        if (clarityAt(mix, sr, o.t) > 0.45) onsetsVocali.push(o);
      }
      // se il filtro ha eliminato quasi tutto, meglio restare su quelli grezzi
      if (onsetsVocali.length < Math.max(6, Math.floor(onsets.length / 4))) onsetsVocali = onsets;
    }

    return { duration: n / sr, segments: segs, onsets: onsetsVocali, sr };
  }

  /* --- chiarezza della fondamentale in un istante (rilevamento voce) --- */
  function clarityAt(mix, sr, t) {
    const win = 2048;
    const start = Math.max(0, Math.min(mix.length - win, Math.floor(t * sr - win / 2)));
    const len = Math.min(win, mix.length - start);
    if (len < 256) return 0;
    let rms = 0;
    for (let i = 0; i < len; i++) { const v = mix[start + i]; rms += v * v; }
    rms = Math.sqrt(rms / len);
    if (rms < 0.008) return 0;
    const minLag = Math.max(2, Math.floor(sr / 900));
    const maxLag = Math.min(Math.floor(sr / 70), len - 2);
    let c0 = 0;
    for (let i = 0; i < len; i++) { const v = mix[start + i]; c0 += v * v; }
    if (c0 <= 0) return 0;
    let best = -1;
    for (let lag = minLag; lag <= maxLag; lag++) {
      let s = 0;
      for (let i = 0; i < len - lag; i += 2) s += mix[start + i] * mix[start + i + lag];
      if (s > best) best = s;
    }
    if (best < 0) return 0;
    return best / (c0 / 2);
  }

  /* --- posizionamento parole: griglia regolare "agganciata" agli onsets --- */
  function placeWords(k, slot, onsetTimes) {
    const times = [];
    if (k <= 0) return times;
    const len = Math.max(0.1, slot.e - slot.s);
    for (let j = 0; j < k; j++) {
      const target = slot.s + ((j + 0.35) / (k + 0.3)) * len;
      let best = target, bd = 0.30;               // snap entro ±0.30 s
      for (const ot of onsetTimes) {
        const d = Math.abs(ot - target);
        if (d < bd) { bd = d; best = ot; }
      }
      times.push(best);
    }
    // tempi strettamente crescenti
    for (let j = 1; j < times.length; j++) if (times[j] <= times[j - 1]) times[j] = times[j - 1] + 0.04;
    return times;
  }

  /* --- adegua il numero di segmenti vocali al numero di righe --- */
  function mergeTo(segs, n) {
    const arr = segs.map(s => ({ ...s }));
    while (arr.length > n) {
      let bi = 0, bg = Infinity;
      for (let i = 0; i < arr.length - 1; i++) {
        const gap = arr[i + 1].s - arr[i].e;
        if (gap < bg) { bg = gap; bi = i; }
      }
      arr[bi] = { s: arr[bi].s, e: arr[bi + 1].e };
      arr.splice(bi + 1, 1);
    }
    return arr;
  }

  function splitTo(segs, n) {
    const arr = segs.map(s => ({ ...s }));
    while (arr.length < n) {
      let li = 0, ld = -1;
      for (let i = 0; i < arr.length; i++) {
        const d = arr[i].e - arr[i].s;
        if (d > ld) { ld = d; li = i; }
      }
      if (ld < 0.6) break;
      const sg = arr[li];
      const mid = (sg.s + sg.e) / 2;
      arr.splice(li, 1, { s: sg.s, e: mid }, { s: mid, e: sg.e });
    }
    return arr;
  }

  /* --- costruisce una riga con char timings --- */
  function timedLine(text, slot, onsetsAll) {
    const words = text.split(/\s+/).filter(Boolean);
    const ons = onsetsAll
      .filter(o => o.t > slot.s + 0.02 && o.t < slot.e - 0.02)
      .map(o => o.t);
    const times = placeWords(words.length, slot, ons);
    const chars = [];
    words.forEach((w, wi) => {
      const ws = times[wi];
      const we = wi + 1 < words.length ? times[wi + 1] : slot.e;
      if (wi > 0) chars.push({ t: ws, text: ' ' });
      const chars2 = [...w];
      const span = Math.max(0.05, we - ws);
      chars2.forEach((ch, ci) => chars.push({ t: ws + (ci / Math.max(1, chars2.length)) * span, text: ch }));
    });
    return { time: times[0], text, chars };
  }

  /* --- allineamento automatico: righe -> segmenti vocali --- */
  function vocalSpan(segments, onsets, duration) {
    if (segments.length) return { s: segments[0].s, e: segments[segments.length - 1].e };
    if (onsets.length) return { s: onsets[0].t, e: onsets[onsets.length - 1].t + 0.3 };
    return { s: 0, e: duration };
  }

  function align(lines, analysis) {
    const clean = lines.map(t => t.trim()).filter(Boolean);
    if (!clean.length) return [];
    const { segments, onsets, duration } = analysis;

    let slots;
    if (segments.length >= clean.length) {
      // troppi segmenti: fonde quelli debolmente separati
      slots = segments.length === clean.length
        ? segments.map(sg => ({ s: sg.s, e: sg.e }))
        : mergeTo(segments, clean.length);
    } else if (segments.length > 0) {
      // troppi pochi: divide i segmenti più lunghi
      slots = splitTo(segments, clean.length);
      if (slots.length < clean.length) {
        const span = vocalSpan(segments, onsets, duration);
        const step = Math.max(0.3, (span.e - span.s) / clean.length);
        slots = clean.map((_, i) => ({ s: span.s + i * step, e: span.s + (i + 1) * step }));
      }
    } else {
      const step = duration / clean.length;
      slots = clean.map((_, i) => ({ s: i * step, e: (i + 1) * step }));
    }
    // niente sovrapposizioni
    for (let i = 1; i < slots.length; i++) {
      if (slots[i].s < slots[i - 1].e) slots[i].s = slots[i - 1].e + 0.02;
      if (slots[i].e <= slots[i].s) slots[i].e = Math.min(duration, slots[i].s + 0.4);
    }
    const out = clean.map((text, i) => timedLine(text, slots[i], onsets));
    const diff = Math.abs(segments.length - clean.length);
    out.quality = segments.length === 0 ? 'bassa' : diff === 0 ? 'alta' : diff <= 2 ? 'media' : 'bassa';
    return out;
  }

  /* --- allineamento tap: ogni tap = inizio riga --- */
  function fromTaps(lines, taps, duration) {
    const clean = lines.map(t => t.trim()).filter(Boolean);
    if (!clean.length || !taps.length) return [];
    const used = Math.min(clean.length, taps.length);
    const out = [];
    for (let i = 0; i < used; i++) {
      const s = Math.max(0, taps[i]);
      const e = i + 1 < used ? Math.max(s + 0.3, taps[i + 1]) : Math.min(duration, Math.max(s + 0.5, s + 3));
      out.push(timedLine(clean[i], { s, e }, []));
    }
    return out;
  }

  return { analyze, align, fromTaps };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = Sync;
