/* convertitore.js — Convertitore video karaoke (v95.6)
   Video karaoke (testo che si evidenzia durante il canto) → base karaoke
   nell'app: tempi del testo letti dal video + audio reale.
   Stessa pipeline validata di convertitorekar.py:
     1. maschere colore: parole cantate BLU, da cantare CREMA, riga dopo bianca;
     2. sessioni di canto = presenza del crema (chiusura dopo breve pausa);
     3. OCR della riga cantata in ogni sessione (tesseract.js, caricato al volo);
     4. allineamento per parole col testo fornito (edit distance tra caratteri);
     5. .lrc con i tempi reali + base audio tra "Le tue basi". */
(() => {
  'use strict';

  const TESSERIT_CDN = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';

  /* --- stato --- */
  const C = {
    videoFile: null, audioFile: null, testoFile: null,
    videoURL: null, worker: null, inCorso: false,
    sessioni: [], testiOcr: [], lrc: '', righeTesto: null,
  };

  const $ = id => document.getElementById(id);
  const fmt = t => {
    const mm = Math.floor(t / 60), ss = t - mm * 60;
    return String(mm).padStart(2, '0') + ':' + ss.toFixed(2).padStart(5, '0');
  };
  const normParola = w => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

  function stato(msg) { const el = $('conv-status'); if (el) el.textContent = msg; }

  /* cede il turno all'event loop senza timer (i timer sono limitati nelle
     pagine in background; un canale di postMessage è un macrotask libero) */
  const _canale = (typeof MessageChannel !== 'undefined') ? new MessageChannel() : null;
  if (_canale) _canale.port1.onmessage = () => { /* keep-alive */ };
  let telemDbg = null;
  function cedila() {
    return new Promise(res => {
      if (_canale) {
        const h = () => { _canale.port1.removeEventListener('message', h); res(); };
        _canale.port1.addEventListener('message', h);
        _canale.port2.postMessage(0);
      } else {
        setTimeout(res, 0);
      }
    });
  }

  /* ================= analisi video ================= */
  /* soglie come convertitorekar.py, scalate alla risoluzione del video */
  function analizzaFrame(ctx, W, H) {
    const y0 = Math.round(H * 170 / 720), y1 = Math.round(H * 430 / 720), x1 = Math.round(W * 1150 / 1280);
    const img = ctx.getImageData(0, y0, x1, y1 - y0).data;
    const n = (y1 - y0) * x1;
    const warm = new Uint8Array(n), blue = new Uint8Array(n);
    let nWarm = 0, nBlue = 0;
    let warmX0 = 1e9, frontier = -1;
    const righeWarm = [];
    for (let y = 0; y < y1 - y0; y++) {
      let warmInRiga = 0, warmX0Riga = -1;
      for (let x = 0; x < x1; x++) {
        const i = (y * x1 + x) * 4;
        const r = img[i], g = img[i + 1], b = img[i + 2];
        const lum = (r + g + b) / 3;
        if (lum > 95 && (b - r) > 30 && b > 80) { blue[y * x1 + x] = 1; nBlue++; }
        if (lum > 130 && (r - b) > 25 && r > 140) {
          warm[y * x1 + x] = 1; nWarm++;
          warmInRiga++;
          if (warmX0Riga < 0) warmX0Riga = x;
        }
      }
      /* frontiera = blu più a destra appena prima del crema di questa riga */
      if (warmInRiga > 0) {
        righeWarm.push(y);
        if (warmX0Riga < warmX0) warmX0 = warmX0Riga;
        let blueMax = -1;
        for (let x = 0; x <= Math.min(warmX0Riga + 15, x1 - 1); x++) {
          if (blue[y * x1 + x] && x > blueMax) blueMax = x;
        }
        if (blueMax > frontier) frontier = blueMax;
      }
    }
    const warmY = righeWarm.length ? righeWarm.reduce((a, b) => a + b, 0) / righeWarm.length + y0 : -1;
    return { nWarm, nBlue, frontier, warmY };
  }

  function estraiSessioni(eventi, W, H) {
    const sx = W / 1280, sy = H / 720;
    /* soglie in pixel scalate alla risoluzione (base: 1280x720) */
    const soglia = Math.max(30, 120 * sx * sy);
    const dx = 120 * sx, dy = 45 * sy;
    const sessioni = [];
    let cur = null;
    for (const ev of eventi) {
      if (ev.nWarm > soglia) {
        if (!cur) {
          cur = { t0: ev.t, t1: ev.t, frontierMax: Math.max(ev.frontier, 0), warmY: Math.max(ev.warmY, 0), n: 1 };
        } else {
          const saltoFront = ev.frontier >= 0 && ev.frontier < cur.frontierMax - dx;
          const saltoY = ev.warmY >= 0 && cur.warmY >= 0 && Math.abs(ev.warmY - cur.warmY) > dy;
          if (saltoFront || saltoY) {
            sessioni.push(cur);
            cur = { t0: ev.t, t1: ev.t, frontierMax: Math.max(ev.frontier, 0), warmY: Math.max(ev.warmY, 0), n: 1 };
          } else {
            cur.t1 = ev.t;
            if (ev.frontier > cur.frontierMax) cur.frontierMax = ev.frontier;
            if (ev.warmY >= 0) cur.warmY = ev.warmY;
            cur.n++;
          }
        }
      } else if (cur && ev.t - cur.t1 > 0.12) {
        sessioni.push(cur);
        cur = null;
      }
    }
    if (cur) sessioni.push(cur);
    return sessioni.filter(s => s.n >= 2 && (s.t1 - s.t0) >= 0.25);
  }

  async function seekA(video, t) {
    /* seek robusto: attende l'evento 'seeked' (alcuni ambienti non lo emettono:
       doppia rete con timeout). Dopo, il loop lascia presentare il frame. */
    const obiettivo = Math.min(Math.max(t, 0), Math.max(0, (video.duration || 1e6) - 0.05));
    return new Promise(res => {
      let finito = false;
      const fin = () => {
        if (finito) return;
        finito = true;
        video.removeEventListener('seeked', fin);
        res();
      };
      video.addEventListener('seeked', fin);
      try { video.currentTime = obiettivo; } catch (e) { fin(); return; }
      setTimeout(fin, 2500);
    });
  }

  function attesa(ms) {
    return new Promise(res => setTimeout(res, ms));
  }

  async function analizzaVideo(onProg) {
    const video = document.createElement('video');
    video.muted = true; video.playsInline = true; video.preload = 'auto';
    video.src = URL.createObjectURL(C.videoFile);
    await new Promise((res, rej) => {
      video.onloadedmetadata = res;
      video.onerror = () => rej(new Error('video non leggibile'));
    });
    const W = video.videoWidth || 1280, H = video.videoHeight || 720;
    const canvas = $('conv-canvas');
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const dur = video.duration;
    const eventi = [];
    const campiona = () => {
      const t = video.currentTime;
      if (t > 0.05 && t < dur - 0.05 && (eventi.length === 0 || t - eventi[eventi.length - 1].t >= 0.09)) {
        ctx.drawImage(video, 0, 0, W, H);
        const ev = analizzaFrame(ctx, W, H);
        ev.t = t;
        eventi.push(ev);
        if (onProg && eventi.length % 8 === 0) onProg(t / dur, t, dur);
      }
    };
    /* prova la riproduzione accelerata; se l'ambiente non temporizza i frame
       (headless: avanza a velocità di decodifica) si passa ai seek.
       play() può restare pendente a lungo: gara con un limite di round. */
    let modalita = 'play';
    let rate = 3;
    let riprodotto = false;
    try {
      video.playbackRate = rate;
      const p = video.play();
      p.then(() => { riprodotto = true; }).catch(() => { riprodotto = false; });
      for (let k = 0; k < 300 && !riprodotto; k++) await cedila();
    } catch (e) { riprodotto = false; }
    if (!riprodotto) {
      /* una play() pendente blocca la pipeline media: ricarica pulita */
      try {
        video.pause();
        video.load();
        await new Promise(res => {
          const on = () => { video.removeEventListener('loadedmetadata', on); res(); };
          video.addEventListener('loadedmetadata', on);
          setTimeout(res, 2500);
        });
      } catch (e) { /* noop */ }
      modalita = 'seek';
    }
    if (modalita === 'play') {
      const tIniz = video.currentTime;
      const w0 = performance.now();
      while (performance.now() - w0 < 450) { /* misura senza timer (throttling) */ }
      const avanza = (video.currentTime - tIniz) / 0.45;
      if (video.ended || video.currentTime >= dur - 0.05 || !isFinite(avanza) || avanza <= 0) {
        /* il video è già arrivato in fondo (ambiente non temporizzato o clip
           breve): i seek sono l'unica via precisa */
        modalita = 'seek';
      } else if (avanza > 4.5) {
        modalita = 'seek';
      } else if (avanza > 4 || avanza < 1.5) {
        rate = Math.min(16, Math.max(0.0625, rate * 3 / avanza));
        try { video.playbackRate = rate; } catch (e) { /* noop */ }
      }
    }
    if (modalita === 'play') {
      const timer = setInterval(campiona, 30);
      await new Promise(res => {
        const chk = setInterval(() => {
          if (video.ended || video.currentTime >= dur - 0.12) { clearInterval(chk); res(); }
        }, 250);
        setTimeout(() => res(), (dur / Math.max(0.5, rate) + 40) * 1000);
      });
      clearInterval(timer);
      try { video.pause(); } catch (e) { /* noop */ }
      /* se il campionamento è venuto troppo scarso (ambiente strano), rifai a seek */
      if (eventi.length < Math.min(20, dur * 2)) modalita = 'seek';
    }
    if (modalita === 'seek') {
      try { video.pause(); } catch (e) { /* noop */ }
      const fps = dur <= 150 ? 6 : 4, nFrame = Math.floor(dur * fps);
      const telem = telemDbg = { msSeek: 0, msDraw: 0, msAn: 0, n: 0 };
      for (let i = 0; i < nFrame; i++) {
        let q0 = performance.now();
        await seekA(video, i / fps);
        const q1 = performance.now();
        ctx.drawImage(video, 0, 0, W, H);
        const q2 = performance.now();
        const ev = analizzaFrame(ctx, W, H);
        const q3 = performance.now();
        telem.msSeek += q1 - q0; telem.msDraw += q2 - q1; telem.msAn += q3 - q2; telem.n++;
        ev.t = i / fps;
        eventi.push(ev);
        if (i % 5 === 0 && onProg) onProg(i / nFrame, i / fps, dur);
      }
    }
    URL.revokeObjectURL(video.src);
    return { eventi, W, H };
  }

  /* ================= OCR ================= */
  function trovaTesseract() {
    const cand = [
      window.Tesseract,
      (typeof self !== 'undefined') && self.Tesseract,
      window.module && window.module.exports,
      window.exports && window.exports.Tesseract,
    ];
    for (const c of cand) if (c && typeof c.createWorker === 'function') return c;
    return null;
  }

  async function caricaTesseract() {
    if (trovaTesseract()) { window.Tesseract = trovaTesseract(); return; }
    for (let tentativo = 0; tentativo < 2; tentativo++) {
      await new Promise((res, rej) => {
        const s = document.createElement('script');
        s.src = TESSERIT_CDN + (tentativo ? '?retry=1' : '');
        s.onload = () => res();
        s.onerror = () => rej(new Error('impossibile caricare il riconoscimento testi (serve la rete la prima volta)'));
        document.head.appendChild(s);
      });
      for (let k = 0; k < 30; k++) {
        const T = trovaTesseract();
        if (T) { window.Tesseract = T; return; }
        await attesa(100);
      }
    }
    throw new Error('riconoscimento testi non disponibile: riprova');
  }

  async function ocrSessioni(video, sessioni, canvas, onProg) {
    await caricaTesseract();
    if (!C.worker) {
      stato('Preparo il riconoscimento testi (prima volta: scarica i dati)…');
      C.worker = await window.Tesseract.createWorker('ita+eng', 1, {
        logger: m => { if (m.status === 'recognizing text') { /* silenzio */ } },
      });
    }
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const W = canvas.width, H = canvas.height;
    const testi = [];
    for (let k = 0; k < sessioni.length; k++) {
      const s = sessioni[k];
      const t = s.t0 + Math.min(0.45, (s.t1 - s.t0) * 0.35);
      await seekA(video, t);
      ctx.drawImage(video, 0, 0, W, H);
      const y0 = Math.round(H * 170 / 720), y1 = Math.round(H * 430 / 720), x1 = Math.round(W * 1150 / 1280);
      const img = ctx.getImageData(0, y0, x1, y1 - y0);
      /* inverti (testo scuro su chiaro) e ingrandisci: OCR più affidabile */
      const d = img.data;
      for (let i = 0; i < d.length; i += 4) {
        d[i] = 255 - d[i]; d[i + 1] = 255 - d[i + 1]; d[i + 2] = 255 - d[i + 2];
      }
      const crop = document.createElement('canvas');
      crop.width = x1 * 2; crop.height = (y1 - y0) * 2;
      const cctx = crop.getContext('2d');
      cctx.putImageData(img, 0, 0);
      cctx.drawImage(crop, 0, 0, x1, y1 - y0, 0, 0, crop.width, crop.height);
      const { data } = await C.worker.recognize(crop);
      const righe = data.lines || (data.paragraphs || []).map(p => ({ text: p.text, bbox: p.bbox }));
      let best = '', bestD = 1e9;
      const warmY = s.warmY; /* assoluta */
      for (const ln of righe) {
        const box = ln.bbox || {};
        const cy = ((box.y0 + box.y1) / 2) / 2 + y0;
        const dd = warmY >= 0 ? Math.abs(cy - warmY) : 0;
        const testo = (ln.text || '').trim();
        if (testo && dd < bestD) { best = testo; bestD = dd; }
      }
      testi.push(best.replace(/\s+/g, ' ').trim());
      if (onProg) onProg((k + 1) / sessioni.length);
    }
    return testi;
  }

  /* ================= allineamento parole (testo utente) ================= */
  function lev(a, b, cache) {
    const key = a + '\u0000' + b;
    if (cache.has(key)) return cache.get(key);
    let res;
    if (Math.abs(a.length - b.length) > 6) res = 9;
    else {
      let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
      for (let i = 1; i <= a.length; i++) {
        const cur = [i];
        for (let j = 1; j <= b.length; j++) {
          cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] !== b[j - 1] ? 1 : 0));
        }
        prev = cur;
      }
      res = prev[b.length];
    }
    cache.set(key, res);
    return res;
  }

  function allineaParole(righe, sessioni, testiOcr) {
    const GAP = 3;
    const cache = new Map();
    /* parole del video in sequenza */
    const pv = [];
    testiOcr.forEach((tx, k) => {
      const ws = tx.split(/\s+/).map(normParola).filter(Boolean);
      ws.forEach((w, i) => pv.push({ w, k, i, m: ws.length }));
    });
    /* parole del testo utente in sequenza */
    const pt = [], primaIdx = {};
    righe.forEach((riga, r) => {
      riga.split(/\s+/).map(normParola).filter(Boolean).forEach(w => {
        if (!(r in primaIdx)) primaIdx[r] = pt.length;
        pt.push({ w, r });
      });
    });
    const N = pt.length, M = pv.length;
    const tempi = new Array(righe.length).fill(null);
    if (!M || !N) {
      sessioni.forEach((s, k) => { if (k < righe.length) tempi[k] = s.t0; });
      return tempi;
    }
    /* programmazione dinamica */
    const dp = [];
    for (let i = 0; i <= N; i++) dp.push(new Float64Array(M + 1));
    for (let i = 1; i <= N; i++) dp[i][0] = i * GAP;
    for (let j = 1; j <= M; j++) dp[0][j] = j * GAP;
    for (let i = 1; i <= N; i++) {
      const wi = pt[i - 1].w, riga = dp[i], prec = dp[i - 1];
      for (let j = 1; j <= M; j++) {
        const costo = Math.min(lev(wi, pv[j - 1].w, cache), GAP + 1);
        riga[j] = Math.min(prec[j - 1] + costo, prec[j] + GAP, riga[j - 1] + GAP);
      }
    }
    /* ricostruzione */
    const allinea = new Array(N).fill(null);
    let i = N, j = M;
    while (i > 0 && j > 0) {
      const costo = Math.min(lev(pt[i - 1].w, pv[j - 1].w, cache), GAP + 1);
      if (dp[i][j] === dp[i - 1][j - 1] + costo) {
        if (costo <= 2) allinea[i - 1] = pv[j - 1];
        i--; j--;
      } else if (dp[i][j] === dp[i - 1][j] + GAP) i--;
      else j--;
    }
    const originale = allinea.map(a => a !== null);
    let ult = null;
    for (let x = 0; x < N; x++) { if (allinea[x]) ult = allinea[x]; else if (ult) allinea[x] = ult; }
    ult = null;
    for (let x = N - 1; x >= 0; x--) { if (allinea[x]) ult = allinea[x]; else if (ult) allinea[x] = ult; }
    /* onset di ogni riga = prima parola originariamente allineata */
    for (let r = 0; r < righe.length; r++) {
      const i0 = primaIdx[r]; if (i0 === undefined) continue;
      const i1 = primaIdx[r + 1] !== undefined ? primaIdx[r + 1] : N;
      let a = null;
      for (let x = i0; x < i1; x++) { if (originale[x]) { a = allinea[x]; break; } }
      if (!a) for (let x = i0; x < i1; x++) { if (allinea[x]) { a = allinea[x]; break; } }
      if (a) {
        const s = sessioni[a.k];
        const dur = Math.max(0.3, s.t1 + 0.25 - s.t0);
        tempi[r] = s.t0 + dur * a.i / Math.max(1, a.m);
      }
    }
    /* monotonia + fallback */
    let ultT = sessioni.length ? sessioni[0].t0 : 0;
    for (let r = 0; r < righe.length; r++) {
      if (tempi[r] === null || tempi[r] < ultT) tempi[r] = ultT;
      ultT = tempi[r];
    }
    return tempi;
  }

  /* ================= testo utente (.kar / .txt / .lrc) ================= */
  async function leggiTesto(file) {
    const nome = file.name.toLowerCase();
    if (/\.(kar|mid)$/.test(nome)) {
      const buf = await file.arrayBuffer();
      const parsed = (window.MIDI && MIDI.parse) ? MIDI.parse(buf) : null;
      const rows = (parsed && parsed.lyrics) || [];
      return rows.map(r => (r.text || '').trim()).filter(t => t.replace(/\s/g, '').length > 0);
    }
    const testo = await file.text();
    if (/\.lrc$/.test(nome) && typeof Subs !== 'undefined') {
      const p = Subs.parse(testo, 'lrc');
      return (p.lines || []).map(l => (l.text || '').trim()).filter(Boolean);
    }
    return testo.split(/\r?\n/).map(t => t.trim()).filter(t => t.length > 0);
  }

  /* ================= flusso principale ================= */
  async function converti() {
    if (C.inCorso) return;
    if (!C.videoFile) { stato('Scegli prima il video karaoke.'); return; }
    C.inCorso = true;
    $('conv-start').disabled = true;
    $('conv-result').hidden = true;
    try {
      stato('1/3 · Analizzo il video (le parole che si colorano)…');
      const { eventi, W, H } = await analizzaVideo((p, t, d) =>
        stato(`1/3 · Analizzo il video… ${Math.round(t)}s / ${Math.round(d)}s`));
      const sessioni = estraiSessioni(eventi, W, H);
      C.sessioni = sessioni;
      if (sessioni.length < 3) {
        const warmMax = eventi.reduce((a, e) => Math.max(a, e.nWarm), 0);
        const attivi = eventi.filter(e => e.nWarm > 120).length;
        throw new Error(`non trovo righe di testo nel video (${eventi.length} campioni, warmMax=${warmMax}, campiAttivi=${attivi}, sessioni=${sessioni.length})`);
      }
      stato(`2/3 · Riconosco il testo di ${sessioni.length} righe…`);
      const canvas = $('conv-canvas');
      const video = document.createElement('video');
      video.muted = true; video.playsInline = true;
      video.src = URL.createObjectURL(C.videoFile);
      await new Promise((res, rej) => { video.onloadedmetadata = res; video.onerror = () => rej(new Error('video non leggibile')); });
      canvas.width = video.videoWidth || 1280; canvas.height = video.videoHeight || 720;
      const testiOcr = await ocrSessioni(video, sessioni, canvas, p =>
        stato(`2/3 · Riconosco il testo… ${Math.round(p * 100)}%`));
      URL.revokeObjectURL(video.src);
      C.testiOcr = testiOcr;

      stato('3/3 · Preparo il karaoke…');
      let righe = [], tempi = [];
      if (C.testoFile) {
        righe = await leggiTesto(C.testoFile);
        C.righeTesto = righe;
        if (righe.length >= 1 && testiOcr.some(t => t)) {
          tempi = allineaParole(righe, sessioni, testiOcr);
        } else {
          tempi = sessioni.map(s => s.t0);
        }
      } else {
        righe = testiOcr.map((t, k) => t || '…');
        tempi = sessioni.map(s => s.t0);
      }
      const lrc = righe.map((r, k) => '[' + fmt(tempi[k]) + '] ' + r).join('\n') + '\n';
      C.lrc = lrc;
      $('conv-lrc').textContent = lrc;
      $('conv-info').textContent = `${righe.length} righe sincronizzate · ${sessioni.length} blocchi di canto riconosciuti`;
      $('conv-result').hidden = false;
      stato('Fatto ✓');
    } catch (e) {
      stato('⚠ ' + (e.message || e));
    }
    C.inCorso = false;
    $('conv-start').disabled = false;
  }

  /* ================= audio della base ================= */
  function wavDaBuffer(buffer) {
    const n = buffer.length, ch = Math.min(2, buffer.numberOfChannels);
    const rate = buffer.sampleRate;
    const bytes = 44 + n * ch * 2;
    const ab = new ArrayBuffer(bytes);
    const dv = new DataView(ab);
    const scrivi = (o, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
    scrivi(0, 'RIFF'); dv.setUint32(4, bytes - 8, true); scrivi(8, 'WAVEfmt ');
    dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, ch, true);
    dv.setUint32(24, rate, true); dv.setUint32(28, rate * ch * 2, true);
    dv.setUint16(32, ch * 2, true); dv.setUint16(34, 16, true);
    scrivi(36, 'data'); dv.setUint32(40, n * ch * 2, true);
    const canali = [];
    for (let c = 0; c < ch; c++) canali.push(buffer.getChannelData(c));
    let o = 44;
    for (let i = 0; i < n; i++) {
      for (let c = 0; c < ch; c++) {
        let v = Math.max(-1, Math.min(1, canali[c][i]));
        dv.setInt16(o, v < 0 ? v * 32768 : v * 32767, true);
        o += 2;
      }
    }
    return new Blob([ab], { type: 'audio/wav' });
  }

  async function aggiungiBase() {
    if (!C.lrc) { stato('Converti prima il video.'); return; }
    try {
      let audio = C.audioFile;
      if (!audio) {
        stato('Estraggo l\'audio dal video…');
        const ab = await C.videoFile.arrayBuffer();
        const ctx = new (window.AudioContext || window.webkitAudioContext)();
        let buffer;
        try { buffer = await ctx.decodeAudioData(ab); }
        catch (e) {
          stato('⚠ Questo browser non estrae l\'audio dal video: carica anche il file audio (mp3/m4a) del brano.');
          return;
        }
        const nomeBase = C.videoFile.name.replace(/\.[^.]+$/, '');
        audio = new File([wavDaBuffer(buffer)], nomeBase + '.wav', { type: 'audio/wav' });
        try { ctx.close(); } catch (e) { /* noop */ }
      }
      const nomeBase = audio.name.replace(/\.[^.]+$/, '');
      const lrcFile = new File([C.lrc], nomeBase + '.lrc', { type: 'text/plain' });
      const agg = await PALCO.aggiungiBasiMie([audio, lrcFile], 'Convertite');
      if (agg) stato('Base aggiunta tra le tue basi ✓ (cartella «Convertite»)');
    } catch (e) {
      stato('⚠ ' + (e.message || e));
    }
  }

  function scaricaLrc() {
    if (!C.lrc) return;
    const nome = (C.videoFile ? C.videoFile.name.replace(/\.[^.]+$/, '') : 'karaoke');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([C.lrc], { type: 'text/plain;charset=utf-8' }));
    a.download = nome + '.lrc';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }

  /* ================= UI ================= */
  function bind() {
    const segS = $('conv-tab-sync'), segV = $('conv-tab-video');
    const attiva = video => {
      const sc = $('screen-sync');
      if (!sc) return;
      sc.classList.toggle('conv-mode', !!video);
      if (segS) segS.classList.toggle('on', !video);
      if (segV) segV.classList.toggle('on', !!video);
    };
    if (segS) segS.onclick = () => attiva(false);
    if (segV) segV.onclick = () => attiva(true);

    const pick = (btnId, inputId, accetta) => {
      const b = $(btnId), inp = $(inputId);
      if (!b || !inp) return;
      b.onclick = () => inp.click();
      inp.onchange = () => {
        const f = inp.files && inp.files[0];
        inp.value = '';
        if (f) accetta(f);
      };
    };
    const chip = (id, testo, ok) => {
      const el = $(id);
      if (!el) return;
      el.textContent = testo;
      el.classList.toggle('missing', !ok);
    };
    pick('conv-pick-video', 'conv-input-video', f => {
      C.videoFile = f;
      chip('conv-video-name', f.name, true);
      stato('Video pronto. Puoi convertire.');
    });
    pick('conv-pick-audio', 'conv-input-audio', f => {
      C.audioFile = f;
      chip('conv-audio-name', f.name, true);
    });
    pick('conv-pick-testo', 'conv-input-testo', f => {
      C.testoFile = f;
      chip('conv-testo-name', f.name, true);
    });
    const avvia = $('conv-start');
    if (avvia) avvia.onclick = converti;
    const agg = $('conv-add');
    if (agg) agg.onclick = aggiungiBase;
    const dl = $('conv-download');
    if (dl) dl.onclick = scaricaLrc;
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();

  window.CONV = { converti, aggiungiBase, scaricaLrc, C, _dbg: { analizzaFrame, estraiSessioni, seekA, allineaParole, leggiTesto, ocrSessioni, get telem() { return telemDbg; } } };
})();
