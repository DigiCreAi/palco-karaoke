/* ============================================================
 * PALCO — Karaoke Studio · applicazione principale
 * Libreria, player, sincronia testi, punteggio intonazione,
 * visualizzatore, PWA.
 * ============================================================ */
'use strict';

(() => {

  const $ = id => document.getElementById(id);

  /* versione dell'app: compare sul pulsante «Aggiorna» */
  const VERSIONE = 'v95.39';

  /* v95.14 — installazione PWA: registrazione service worker SUBITO, a livello
     di modulo (non dentro init ne' in attesa dell'evento load), cosi' il worker
     e' attivo e controllante gia' alla visita successiva; prompt catturato qui. */
  let installPrompt = null;
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    installPrompt = e;
    const bi = $('mn-installa');
    if (bi) bi.hidden = false;
  });
  window.addEventListener('appinstalled', () => {
    installPrompt = null;
    const bi = $('mn-installa');
    if (bi) bi.hidden = true;
    try { toast('📲 PALCO installato sulla schermata Home', 3000); } catch (e) { /* noop */ }
  });
  try {
    const bi0 = $('mn-installa');
    if (bi0 && window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) bi0.hidden = true;
    if (bi0) bi0.onclick = () => {
      if (installPrompt) {
        installPrompt.prompt();
        installPrompt.userChoice.then(() => { installPrompt = null; bi0.hidden = true; }).catch(() => {});
      } else {
        toast('Per installare: menu ⋮ di Chrome → «Installa app»', 3600);
      }
    };
  } catch (e) { /* noop */ }
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    try { navigator.serviceWorker.register('sw.js', { scope: './', updateViaCache: 'none' }).catch(() => { /* noop */ }); } catch (e) { /* noop */ }
  }

  /* ---------------- stato ---------------- */
  const S = {
    ctx: null,
    master: null,
    vizAnalyser: null,
    player: null,
    song: null,            // {title, artist, buffer, duration, lines, pitch, lrcText}
    playing: false,
    raf: 0,
    pending: { audio: null, lyrics: null, pitch: null, audioName: '' },
    pendingRecent: null,
    mic: { det: null, on: false, monitor: null, echo: null, chain: null },
    micMonitor: false,      // monitoraggio del microfono (spento = niente fischio)
    cuffie: false,          // con le cuffie: filtri del browser disattivati
    micVol: 0.7,            // volume della voce nel monitor
    gate: { on: true, threshold: 0.012 },
    fx: { preset: 'secco' },
    video: {
      el: null, file: null, kind: '',      // kind: 'mp4' | 'cdg'
      audioFromVideo: false, op: 0.95,
      cdg: null, cdgCanvas: null, cdgLast: -1,
      name: '', url: null, objUrl: null,
    },
    score: null,
    offsetMs: 0,
    lyrScale: 1,
    rate: 1,
    keySemi: 0,
    volume: 0.9,
    eq: { preset: 'piatto', clean: 1, low: 0, high: 0, hp: 34, lp: 13000, hs: -2 },   /* v95.36 */
    mix: 'banda', melodia: 1.15,   /* v95.38: banda=melodia chiara, controllo Melodia */
    /* banco strumenti GM predefinito (v35): GeneralUser GS (32 MB) su
       computer/TV perché è più pieno e più fedele; sul telefono resta il
       leggero TimGM6mb (5,7 MB) per non far aspettare il palco.
       Ora si decodificano solo i campioni del brano corrente (111 su 921):
       il primo caricamento misurato è 543 ms contro 244 ms — su un
       computer/TV non si nota. La scelta si può sempre cambiare dal menù
       (e resta salvata). */
    sfUrl: (function () {
      try {
        const touch = (navigator.maxTouchPoints || 0) > 0 || 'ontouchstart' in window;
        const piccolo = Math.min(window.innerWidth || 1280, window.innerHeight || 800) < 820;
        const uaTV = /TV|SmartTV|Android TV|CrKey|Bravia|Viera|Tizen|webOS|NetCast|HbbTV/i.test(navigator.userAgent || '');
        const tv = uaTV || /[?&](tv|TV)=1/.test(location.search) || !!window.PALCO_AUDIO_LEGGERO;   /* v95.19: anche la TV «senza ?tv=1» prende il banco leggero */
        return (tv || (touch && piccolo)) ? 'soundfont/TimGM6mb.sf2' : 'https://raw.githubusercontent.com/DigiCreAi/palco-karaoke/main/soundfont/GeneralUser-GS.sf2';
      } catch (e) { return 'https://raw.githubusercontent.com/DigiCreAi/palco-karaoke/main/soundfont/GeneralUser-GS.sf2'; }
    })(),
    lyrIdx: -2,            // indice riga corrente mostrata
    loading: false,        // banco GM in decodifica (pulsante play disabilitato)
    demoBusy: false,
    seeking: false,
    vizData: null,
    cdToken: 0,
    voiceMode: 'orig',
    voiceBuffers: {},
    sync: {
      buffer: null, name: '', analysis: null, result: null, lrcText: '',
      taps: [], lines: [], tapMode: false, playing: false, raf: 0,
    },
    catalog: { items: [], loaded: false, q: '', lang: 'all', busy: null, showAll: false },
    live: {
      mode: 'bars', fx: 'none', applause: false,
      rec: null, recStart: 0, recChunks: [], apLvl: 0, apPeak: 0, apPeakT: 0,
      cam: { stream: null, active: false },
    },
  };

  const LS_KEY = 'palco.recent.v1';

  /* ---------------- util ---------------- */
  const escapeHtml = s => String(s).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));

  /* ---------------- video karaoke / CD+G ---------------- */
  function vidEl() { return $('vid'); }

  function hasVideo() { return !!S.video.file; }

  function clearVideo() {
    const V = S.video;
    const v = vidEl();
    if (v) { try { v.pause(); } catch (e) {} v.removeAttribute('src'); v.load(); }
    if (V.objUrl) { try { URL.revokeObjectURL(V.objUrl); } catch (e) {} }
    V.file = null; V.kind = ''; V.cdg = null; V.name = ''; V.objUrl = null;
    const fx = $('video-fx');
    if (fx) { fx.hidden = true; const g = fx.getContext('2d'); if (g) g.clearRect(0, 0, fx.width, fx.height); }
    if (v) v.hidden = true;
  }

  /* Associa un video (.mp4/.webm) o una grafica CD+G (.cdg/.bin) al brano */
  function setVideoFile(file) {
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    const isCdg = ext === 'cdg' || ext === 'bin';
    const isVid = file.type.startsWith('video/') || ['mp4', 'webm', 'mkv', 'avi', 'ogv', 'm4v', 'mov'].includes(ext);
    if (!isCdg && !isVid) { toast('File non riconosciuto come video/CD+G.', 2800); return; }
    clearVideo();
    const V = S.video;
    V.file = file; V.name = file.name;
    const v = vidEl();
    if (isCdg) {
      V.kind = 'cdg';
      toast('Decodifica CD+G…', 2200);
      file.arrayBuffer().then(ab => {
        try {
          V.cdg = CDG.decode(ab);
          V.cdg.last = -1;
          $('video-fx').hidden = false;
          drawVideoLayer($('video-fx').getContext('2d'), $('video-fx').width, $('video-fx').height);
          toast('CD+G: grafica pronta (300 pacchetti/s)', 2600);
        } catch (e) {
          toast('CD+G non leggibile: ' + (e.message || e), 3600);
        }
      });
    } else {
      V.kind = 'mp4';
      V.objUrl = URL.createObjectURL(file);
      v.src = V.objUrl;
      v.hidden = false;
      v.loop = false;
      v.muted = $('ctl-video-mute').checked;
      v.setAttribute('playsinline', 'playsinline');
      v.onloadedmetadata = () => { if (S.playing) syncVideo(); };
      v.onerror = () => toast('Video non leggibile da questo browser.', 3200);
      toast('Video associato: ' + file.name, 2600);
    }
  }

  /* tiene il video allineato al player */
  function syncVideo() {
    const V = S.video, v = vidEl();
    if (!V.file || V.kind !== 'mp4' || !v.src || !S.playing) return;
    try {
      const t = S.player.currentTime();
      if (Math.abs((v.currentTime || 0) - t) > 0.5) v.currentTime = t;
      if (v.paused) v.play().catch(() => {});
    } catch (e) { /* noop */ }
  }

  function pauseVideo() {
    const v = vidEl();
    if (v && S.video.kind === 'mp4' && !v.paused) { try { v.pause(); } catch (e) {} }
  }

  function seekVideo(t) {
    const V = S.video, v = vidEl();
    if (V.kind === 'mp4' && v && v.src) {
      try { v.currentTime = Math.max(0, t); } catch (e) {}
    } else if (V.kind === 'cdg' && V.cdg) {
      const fx = $('video-fx');
      if (fx && !fx.hidden) drawVideoLayer(fx.getContext('2d'), fx.width, fx.height);
    }
  }

  /* Disegna il livello video su un canvas (usato per il canvas nascosto
     #video-fx, che resta disponibile per export/compositing). */
  function drawVideoLayer(g, w, h) {
    if (!g || !S.video.file) return;
    const V = S.video;
    g.clearRect(0, 0, w, h);
    let src = null, sw = 0, sh = 0;
    if (V.kind === 'mp4') {
      const v = vidEl();
      if (v && v.videoWidth) { src = v; sw = v.videoWidth; sh = v.videoHeight; }
    } else if (V.kind === 'cdg' && V.cdg && V.cdg.canvas) {
      cdgTo(S.player ? S.player.currentTime() : 0);
      src = V.cdg.canvas; sw = CDG.W; sh = CDG.H;
    }
    if (!src) return;
    const op = V.op == null ? 0.95 : V.op;
    const scale = Math.max(w / sw, h / sh);
    const dw = sw * scale, dh = sh * scale;
    g.save();
    g.globalAlpha = op;
    g.fillStyle = '#05050f';
    g.fillRect(0, 0, w, h);
    g.drawImage(src, (w - dw) / 2, (h - dh) / 2, dw, dh);
    g.restore();
  }

  /* CD+G: esegue i pacchetti fino al tempo t (300/s) */
  function cdgTo(t) {
    const V = S.video;
    if (!V.cdg || !V.cdg.packets) return;
    const target = Math.min(V.cdg.packets.length, Math.floor(Math.max(0, t) * (V.cdg.fps || 300)));
    if (target === V.cdg.last) return;
    const from = target > V.cdg.last ? V.cdg.last + 1 : 0;
    if (target <= V.cdg.last) V.cdg.last = -1;
    for (let i = Math.max(0, from); i < target; i++) CDG.exec(V.cdg, V.cdg.packets[i]);
    V.cdg.last = target - 1;
    CDG.render(V.cdg);
  }

  const fmtTime = t => {
    if (!isFinite(t) || t < 0) t = 0;
    return `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
  };

  let toastTimer = 0;
  function toast(msg, ms = 2600) {
    if (window.__palcoRipristino) return;
    const el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), ms);
  }

  /* ---------------- persistenza impostazioni menu (v95.5) ----------------
     Ogni range/checkbox/radio/select del menu conserva l'ultima configurazione
     usata (localStorage). I campi testo (codice licenza, ecc.) restano esclusi. */
  function persistiMenu() {
    try {
      document.querySelectorAll('#menu input[type="range"], #menu input[type="checkbox"], #menu select').forEach(el => {
        if (!el.id) return;
        const salva = () => {
          try {
            localStorage.setItem('palco-set-' + el.id,
              el.type === 'checkbox' ? (el.checked ? '1' : '0') : String(el.value));
          } catch (e) { /* noop */ }
        };
        el.addEventListener('change', salva);
        el.addEventListener('input', salva);
      });
      document.querySelectorAll('#menu input[type="radio"]').forEach(el => {
        if (!el.name) return;
        el.addEventListener('change', () => {
          if (el.checked) { try { localStorage.setItem('palco-set-radio-' + el.name, el.id); } catch (e) { /* noop */ } }
        });
      });
    } catch (e) { /* noop */ }
  }

  function ripristinaMenu() {
    window.__palcoRipristino = true;
    try {
      document.querySelectorAll('#menu input[type="range"], #menu input[type="checkbox"], #menu select').forEach(el => {
        if (!el.id) return;
        let v = null;
        try { v = localStorage.getItem('palco-set-' + el.id); } catch (e) { /* noop */ }
        if (v === null) return;
        if (el.type === 'checkbox') el.checked = (v === '1');
        else el.value = v;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      });
      document.querySelectorAll('#menu input[type="radio"]').forEach(el => {
        if (!el.name || !el.id) return;
        let v = null;
        try { v = localStorage.getItem('palco-set-radio-' + el.name); } catch (e) { /* noop */ }
        if (v && el.id === v) {
          el.checked = true;
          el.dispatchEvent(new Event('change', { bubbles: true }));
        }
      });
    } catch (e) { /* noop */ }
    window.__palcoRipristino = false;
  }

  /* ---------------- audio context ---------------- */
  /* Curva di saturazione morbida per la guardia anti-clipping: sotto la
     soglia t il segnale passa identico, sopra si avvicina a 1 senza
     superarlo mai (tanh). oversample 4x per non generare armoniche aliasing. */
  function curvaSaturazione(t) {
    const n = 2048;
    const c = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = -1 + (2 * i) / (n - 1);
      const ax = Math.abs(x);
      c[i] = ax <= t ? x : Math.sign(x) * (t + (1 - t) * Math.tanh((ax - t) / (1 - t)));
    }
    return c;
  }

  /* telefono/tablet: schermo piccolo e tocco. Su questi apparecchi gli
     altoparlanti non riproducono i sub-bassi (e il cono distorce), quindi si
     attiva il taglio sotto ~110 Hz; su TV/PC/console resta tutto com'è. */
  function eMobile() {
    try {
      if (S._mobile != null) return S._mobile;
      const touch = (navigator.maxTouchPoints || 0) > 0 || 'ontouchstart' in window;
      const piccolo = Math.min(window.innerWidth, window.innerHeight) < 820;
      S._mobile = !!(touch && piccolo);
    } catch (e) { S._mobile = false; }
    return S._mobile;
  }
  function audioProfilo() {
    /* profilo d'uscita: 'telefono' | 'normale' */
    return eMobile() ? 'telefono' : 'normale';
  }

  /* v95.26 — il limitatore si aggiorna anche a contesto gia' creato
     (es. quando "debole" arriva dalla regia a serata iniziata) */
  function aggiornaLimiter() {
    if (!S.limiter || !S.ctx) return;
    const leg = !!window.PALCO_AUDIO_LEGGERO;
    const deb = !!window.PALCO_DEBOLE;
    const tel = eMobile();
    const t = S.ctx.currentTime;
    const imp = (pp, v) => { try { pp.setTargetAtTime(v, t, 0.05); } catch (e) { pp.value = v; } };
    /* v95.36: in debole limitatore GENTILE (-6dB, ratio 5, knee 12,
       release 0,25): il vecchio -3/12/6 pompava e il makeup gain
       automatico del DynamicsCompressor (~+2,7dB) annullava
       l'headroom. Il tetto vero lo fa la catena ceiling dopo. */
    imp(S.limiter.threshold, deb ? -6 : (leg ? -2 : (tel ? -3 : -0.5)));
    imp(S.limiter.knee, deb ? 12 : (leg ? 18 : (tel ? 8 : 1)));
    imp(S.limiter.ratio, deb ? 5 : (leg ? 2 : (tel ? 6 : 20)));
    imp(S.limiter.attack, deb ? 0.003 : (leg ? 0.02 : 0.003));
    imp(S.limiter.release, deb ? 0.25 : (leg ? 0.35 : 0.12));   /* v95.28: quasi trasparente — a -6dB/ratio4 pompava il volume (tremolio) */
    if (S.ceilingGain) imp(S.ceilingGain.gain, deb ? 0.7 : 1);   /* v95.36: -3dB fissi dopo il limiter, cancella il makeup */
  }

  /* v95.26 — diagnostica audio a schermo (leggibile in una foto):
     contesto, sampleRate, latenze, core/RAM, modalità attive, limitatore,
     voci in volo e misura dei blocchi del thread (frame) in 2,5 s. */
  function diagnosticaAudio() {
    try { ensureCtx(); } catch (e) { /* noop */ }
    const ctx = S.ctx;
    const righe = [];
    righe.push('Versione: ' + VERSIONE + '   stato: ' + (ctx ? ctx.state : '-'));
    righe.push('sampleRate: ' + (ctx ? ctx.sampleRate : '-') + ' Hz');
    righe.push('baseLatency: ' + (ctx && ctx.baseLatency != null ? (ctx.baseLatency * 1000).toFixed(1) + 'ms' : '-') + '  outputLatency: ' + (ctx && ctx.outputLatency != null ? (ctx.outputLatency * 1000).toFixed(1) + 'ms' : '-'));
    righe.push('core: ' + (navigator.hardwareConcurrency || '-') + '  RAM: ' + (navigator.deviceMemory ? navigator.deviceMemory + 'GB' : 'n.d.'));
    righe.push('leggera: ' + !!window.PALCO_AUDIO_LEGGERO + '   debole: ' + !!window.PALCO_DEBOLE);
    righe.push('limitatore: ' + (S.limiter ? ('soglia ' + S.limiter.threshold.value.toFixed(1) + 'dB ratio ' + S.limiter.ratio.value.toFixed(0) + ' attack ' + (S.limiter.attack.value * 1000).toFixed(0) + 'ms') : 'assente'));
    righe.push('volume: ' + S.volume + '   voci in volo: ' + (S.player && S.player._voices ? S.player._voices.length : '-'));
    /* v95.36: stato audio vero di QUESTO dispositivo + grafo reale */
    try {
      const eqd = S.eq || {};
      righe.push('EQ: preset ' + (eqd.preset || 'piatto') + ' clean ' + (typeof eqd.clean === 'number' ? eqd.clean : '-') +
        ' low ' + (eqd.low || 0) + 'dB high ' + (eqd.high || 0) + 'dB mix ' + (S.mix || 'banda') +
        ' melodia ch' + ((S.player && S.player._chMelodia >= 0) ? S.player._chMelodia : '?') + ' ' + Math.round((S.melodia || 1.15) * 100) + '% tempo ' + Math.round((S.rate || 1) * 100) + '% tono ' + (S.keySemi > 0 ? '+' : '') + (S.keySemi || 0));
      righe.push('grafo: ' + (S._grafo || 'n.d.') + (S.ceilingGain ? ' · ceilingGain ' + S.ceilingGain.gain.value.toFixed(2) : ''));
    } catch (e) { /* noop */ }
    righe.push('UA: ' + (navigator.userAgent || '').slice(0, 110));
    const ov = document.createElement('div');
    ov.id = 'diag-overlay';
    ov.style.cssText = 'position:fixed;inset:0;z-index:999999;background:rgba(5,8,20,.97);color:#fff;display:flex;align-items:center;justify-content:center;padding:24px';
    ov.innerHTML = '<div style="max-width:900px;width:100%"><div style="font:700 15px system-ui;letter-spacing:3px;color:#7dd3fc">PALCO · DIAGNOSTICA AUDIO</div><pre id="diag-testo" style="white-space:pre-wrap;font:600 20px/1.55 system-ui;margin:14px 0">misuro per 3 secondi: lascia partire una canzone e ascolta i due bip…</pre><div style="color:#94a3b8;font:600 15px system-ui">tocca per chiudere</div></div>';
    document.body.appendChild(ov);
    ov.addEventListener('click', () => { try { ov.remove(); } catch (e) { /* noop */ } });
    setTimeout(() => { try { ov.remove(); } catch (e) { /* noop */ } }, 25000);
    try { beep(880); setTimeout(() => { try { beep(880); } catch (e) { /* noop */ } }, 400); } catch (e) { /* noop */ }
    /* misura SOTTO CARICO (3s): frame, voci del synth, riduzione del
       limitatore e deriva dell'orologio audio rispetto al tempo reale */
    let frames = 0, maxGap = 0, last = performance.now(), blocchi = 0;
    const t0 = last;
    const ct0 = ctx ? ctx.currentTime : 0;
    /* v95.33 — contesto-orologio di controllo a 48000 Hz: stessa finestra
       di misura, nessun nodo. Se lui resta indietro e il principale no,
       il sink del dispositivo va a 44100 e il principale deve restarci. */
    let ctxCtl = null, ctCtl0 = 0, tCtl0 = 0;
    try {
      const AC2 = window.AudioContext || window.webkitAudioContext;
      ctxCtl = window.PALCO_DEBOLE ? null : new AC2({ sampleRate: 48000 }); /* v95.35 */
      if (ctxCtl && ctxCtl.state === 'suspended') ctxCtl.resume();
      ctCtl0 = ctxCtl ? ctxCtl.currentTime : 0;
      tCtl0 = performance.now();   /* istante del controllo: prima si includeva il tempo di creazione */
    } catch (e) { ctxCtl = null; }
    let maxVoci = 0, maxVociOra = 0, minRed = 0, piccoPost = 0;   /* v95.36 */
    const _bufPicco = (S.vizAnalyser && S.vizAnalyser.getFloatTimeDomainData) ? new Float32Array(S.vizAnalyser.fftSize) : null;
    const campiona = () => {
      try {
        const sn = (S.player && S.player._voices) ? S.player : (S.synth || S.player);
        if (sn && sn._voices && sn._voices.length > maxVoci) maxVoci = sn._voices.length;
        if (sn && sn._voices && ctx) {
          const oraCt = ctx.currentTime;
          let cOra = 0;
          for (const wv of sn._voices) {
            const stv = (wv.startsAt != null) ? wv.startsAt : (wv.born || 0);
            const env = (wv.endsAt != null) ? wv.endsAt : Infinity;
            if (stv <= oraCt && env >= oraCt) cOra++;
          }
          if (cOra > maxVociOra) maxVociOra = cOra;
        }
        if (S.limiter && S.limiter.reduction != null && S.limiter.reduction < minRed) minRed = S.limiter.reduction;
        if (_bufPicco) {   /* v95.36: picco DOPO limiter/ceiling (analizzatore in serie all'uscita) */
          S.vizAnalyser.getFloatTimeDomainData(_bufPicco);
          for (let i = 0; i < _bufPicco.length; i++) { const a = Math.abs(_bufPicco[i]); if (a > piccoPost) piccoPost = a; }
        }
      } catch (e) { /* noop */ }
    };
    const ivCamp = setInterval(campiona, 150);
    const passo = now => {
      const gap = now - last; last = now;
      if (gap > maxGap) maxGap = gap;
      if (gap > 100) blocchi++;
      frames++;
      if (now - t0 < 3000) { requestAnimationFrame(passo); return; }
      clearInterval(ivCamp); campiona();
      const fps = Math.round(frames / ((now - t0) / 1000));
      const deriva = ctx ? Math.round((now - t0) - (ctx.currentTime - ct0) * 1000) : 0;
      righe.push('frame in 3s: ' + frames + ' (~' + fps + ' fps)  blocco massimo: ' + Math.round(maxGap) + 'ms  blocchi>100ms: ' + blocchi);
      righe.push('sotto carico: voci max ' + maxVoci + ' (che suonano ORA max ' + maxVociOra + ') · limitatore max ' + minRed.toFixed(1) + 'dB · orologio audio in ritardo di ' + deriva + 'ms');
      righe.push('picco post-limiter: ' + piccoPost.toFixed(3) + ' (' + (piccoPost > 0 ? (20 * Math.log10(piccoPost)).toFixed(1) : '-inf') + ' dBFS)');   /* v95.36 */
      try {
        if (ctxCtl && ctxCtl.state === 'running') {
          const derivaCtl = Math.round((now - tCtl0) - (ctxCtl.currentTime - ctCtl0) * 1000);
          righe.push('controllo a 48000Hz (secondo contesto): ritardo di ' + derivaCtl + 'ms');
        } else {
          righe.push('controllo a 48000Hz: non partito (' + (ctxCtl ? ctxCtl.state : 'n.d.') + ')');
        }
        if (ctxCtl) ctxCtl.close();
      } catch (e) { /* noop */ }
      if (!maxVoci) righe.push('Nessuna voce misurata: avvia una canzone e premi di nuovo Diagnostica mentre suona.');
      else if (deriva > 120 || maxGap > 120) righe.push('ATTENZIONE: con la musica il processore/audio si ferma (tremolio da carico).');
      else if (minRed < -3) righe.push('Il limitatore sta pompando parecchio: possibile tremolio di volume.');
      else righe.push('sotto carico tutto regolare nei numeri.');
      const el = document.getElementById('diag-testo');
      if (el) el.textContent = righe.join('\n');
    };
    requestAnimationFrame(passo);
  }

  function ensureCtx() {
    if (!S.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      /* v95.36: flag A/B ?sr=48000 (o ?sr=44100) per provare il contesto
         debole all'altro sampleRate senza ricompilare */
      let srForzato = 0;
      try { const q = new URLSearchParams(location.search).get('sr'); if (q === '48000' || q === '44100') srForzato = parseInt(q, 10); } catch (e) { /* noop */ }
      S.ctx = new AC(window.PALCO_DEBOLE ? { latencyHint: 'playback', sampleRate: srForzato || 44100 } : (window.PALCO_AUDIO_LEGGERO ? { latencyHint: 'playback', sampleRate: 48000 } : { latencyHint: 0.3 }));   // v95.33: in debole contesto a 44100 — su Chromecast l'orologio a 48000 restava indietro del ~7% anche con 25 voci (sospetto sink HAL a 44100 senza ricampionamento); la diagnostica misura insieme un contesto di controllo a 48000
      S.master = S.ctx.createGain();
      S.master.gain.value = S.volume;
      /* Guardia anti-clipping: NON è un compressore. Il limitatore di prima
         (threshold −2, knee 30, ratio 3, release 0,6 s) entrava in azione
         per il 70–85% del brano — con knee 30 comincia già a −17 dBFS — e
         «pompava» il suono: da altoparlanti piccoli (telefono) si sente
         come un disturbo. Qui la soglia è a −0,5 dBFS, con ginocchio
         strettissimo (1 dB) e rilascio corto (0,06 s): sotto −1 dBFS il
         segnale passa identico, sopra si abbassa quel tanto che basta a
         non superare lo zero. La dinamica del brano resta intatta. */
      const tel = eMobile();
      const leg = !!window.PALCO_AUDIO_LEGGERO;
      try {
        S.limiter = S.ctx.createDynamicsCompressor();
        /* sul telefono il diffusore è piccolo: si lascia più margine
           (soglia −3 dBFS) così i fortissimo non storpiano il cono */
        S.limiter.threshold.value = window.PALCO_DEBOLE ? -6 : (leg ? -2 : (tel ? -3 : -0.5));   /* v95.36 gentile in debole */
        S.limiter.knee.value = window.PALCO_DEBOLE ? 12 : (leg ? 18 : (tel ? 8 : 1));
        S.limiter.ratio.value = window.PALCO_DEBOLE ? 5 : (leg ? 2 : (tel ? 6 : 20));
        S.limiter.attack.value = window.PALCO_DEBOLE ? 0.003 : (leg ? 0.02 : 0.003);
        S.limiter.release.value = window.PALCO_DEBOLE ? 0.25 : (leg ? 0.35 : 0.12);   /* v95.23 TV dolce; v95.28 quasi trasparente anti-pompaggio */
        S.master.connect(S.limiter);   /* v95.35: limitatore anche in debole, anti-clipping */
      } catch (e) { S.limiter = null; }
      /* v95.35: in debole il limitatore RESTA (soglia -3dB sotto): toglierlo faceva clippare la somma delle voci */
      const masterOut = S.limiter || S.master;
      /* Niente saturazione in uscita: qualunque curva (anche morbida)
         applicata a un segnale già pieno colora e «sporca» il suono, e il
         limitatore a monte basta a evitare il clipping. Il nodo resta (senza
         curva = passaggio identico) per non rompere i riferimenti
         all'elemento. */
      /* v95.36 — CEILING VERO in debole: limiter -> gain fisso 0,7
         (-3 dB, cancella il makeup gain automatico del compressore)
         -> WaveShaper curvaSaturazione(0,85) (sotto 0,85 passa
         identico, sopra si avvicina a 1 senza superarlo MAI) ->
         analizzatore piccolo (picco post-limiter in diagnostica) ->
         uscita. oversample 2x: compromesso CPU/aliasing su device
         debole (4x costava troppo, none generava armoniche). */
      try {
        S.ceilingGain = S.ctx.createGain();
        S.ceilingGain.gain.value = window.PALCO_DEBOLE ? 0.7 : 1;
        S.clip = S.ctx.createWaveShaper();
        if (window.PALCO_DEBOLE) {
          S.clip.curve = curvaSaturazione(0.85);
          S.clip.oversample = '2x';
          masterOut.connect(S.ceilingGain);
          S.ceilingGain.connect(S.clip);
        } else {
          S.clip.curve = null;
          masterOut.connect(S.clip);
        }
      } catch (e) { S.clip = null; S.ceilingGain = null; }
      const masterFinal = S.clip || masterOut;   /* v95.36 */
      S._grafo = window.PALCO_DEBOLE
        ? 'master>limiter(-6/5)>gain0.7>shaper0.85>analyser>out'
        : 'master>limiter>shaper(null)>analyser>out';
      if (window.PALCO_DEBOLE) {
        S.vizAnalyser = S.ctx.createAnalyser();
        S.vizAnalyser.fftSize = 256;
        S.vizAnalyser.smoothingTimeConstant = 0.82;
        masterFinal.connect(S.vizAnalyser);
        S.vizAnalyser.connect(S.ctx.destination);
      } else {
        S.vizAnalyser = S.ctx.createAnalyser();
        S.vizAnalyser.fftSize = 256;
        S.vizAnalyser.smoothingTimeConstant = 0.82;
        masterFinal.connect(S.vizAnalyser);
        S.vizAnalyser.connect(S.ctx.destination);
      }
      // uscita per la registrazione video (audio del karaoke)
      S.masterFinal = masterFinal;
      try {
        S.recDest = S.ctx.createMediaStreamDestination();
        /* v95.32: in debole NON resta connesso a vuoto (tira il thread
           audio in continuo su WebView tv); si collega alla registrazione */
        if (!window.PALCO_DEBOLE) { masterFinal.connect(S.recDest); S._recConnessa = true; }
      } catch (e) { S.recDest = null; }
      S.player = new Player(S.ctx);
      S.player.out.connect(S.master);
      S.player.onend = onSongEnd;
    }
    if (S.ctx.state === 'suspended' || S.ctx.state === 'interrupted') S.ctx.resume();
    return S.ctx;
  }

  /* Conto alla rovescia e segnali: usiamo il campione di percussione del
     banco GM (niente oscillatori/sintetizzatori). Se il banco non è ancora
     caricato suoniamo il metronomo, altrimenti niente suono. */
  function beep(freq) {
    const ctx = ensureCtx();
    const midi = freq >= 900 ? 81 : 76;   // acuto sul "3", medio sul "2…1"
    const p = S.player && S.player.bell ? S.player : (S.synth && S.synth.bell ? S.synth : null);
    if (p && p.bell && S.sfReady) {
      p.bell(midi, ctx.currentTime + 0.02, 0.16, 0.5);
      return;
    }
    try {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sine'; o.frequency.value = freq;
      g.gain.setValueAtTime(0.14, ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.12);
      o.connect(g); g.connect(S.master);
      o.start(); o.stop(ctx.currentTime + 0.13);
    } catch (e) { /* noop */ }
  }

  /* ---------------- schermate ---------------- */
  function showScreen(name) {
    /* pagina dedicata al voto dell'amico: nessun'altra schermata */
    if (document.body.classList.contains('vota-mode')) {
      ['home', 'player', 'sync', 'catalog'].forEach(n => {
        const el = $('screen-' + n);
        if (el) el.classList.remove('active');
      });
      const v = $('screen-vota');
      if (v) v.classList.add('active');
      return;
    }
    $('screen-home').classList.toggle('active', name === 'home');
    $('screen-player').classList.toggle('active', name === 'player');
    $('screen-sync').classList.toggle('active', name === 'sync');
    $('screen-catalog').classList.toggle('active', name === 'catalog');
    const scrVota = $('screen-vota');
    if (scrVota && !document.body.classList.contains('vota-mode')) scrVota.classList.toggle('active', name === 'vota');
    const scrOnline = $('screen-online');
    if (scrOnline) scrOnline.classList.toggle('active', name === 'online');
    const scrRoom = $('screen-room');
    if (scrRoom) scrRoom.classList.toggle('active', name === 'room');
    const scrSetup = $('screen-setup');
    if (scrSetup) scrSetup.classList.toggle('active', name === 'setup');
    if (name === 'player') requestAnimationFrame(resizeViz);
    if (name !== 'sync') stopSyncPlayback();
    /* la camera resta accesa solo nel palco: niente luce spia altrove */
    if (name !== 'player' && S.live.cam.active) stopCamera();
    /* il palco è scuro a tutto schermo: il fondale della pagina non deve
       affacciarsi sotto il player */
    document.body.classList.toggle('player-mode', name === 'player');
    syncTabbar(name);
  }

  /* Schermo intero: resta SOLO il palco con il testo. Topbar, pannello,
     barra dei controlli e tabbar spariscono; un pulsante discreto (e il
     tasto Esc del browser) permette di uscire. */
  function syncFullscreen() {
    const on = !!document.fullscreenElement;
    document.body.classList.toggle('fs', on);
    const p = $('screen-player');
    if (p) p.classList.toggle('fs', on);
    if (on) syncTabbar('player');
  }

  /* la barra in basso segue la schermata aperta */
  function syncTabbar(name) {
    const map = { home: 'tab-home', sync: 'tab-lab', online: 'tab-gioca', room: 'tab-gioca', setup: 'tab-gioca' };
    const attivo = map[name] || '';
    document.querySelectorAll('#tabbar .tab').forEach(t => {
      if (t.id === 'tab-gioca' || t.id === 'tab-menu') return;
      t.classList.toggle('on', !!attivo && t.id === attivo);
    });
  }

  /* ---------------- file pending (home) ---------------- */
  function setPendingAudio(file) {
    S.pending.audio = file;
    S.pending.audioName = file.name;
    renderPending();
    tryStartPending();
  }
  function setPendingLyrics(file) {
    S.pending.lyrics = file;
    renderPending();
    tryStartPending();
  }
  function setPendingPitch(file) {
    S.pending.pitch = file;
    renderPending();
  }

  function renderPending() {
    const box = $('loaded-files');
    box.innerHTML = '';
    const mk = (label, ok, remove) => {
      const c = document.createElement('span');
      c.className = 'chip' + (ok ? '' : ' warn');
      c.innerHTML = `${ok ? '●' : '○'} ${escapeHtml(label)} <button title="Rimuovi" aria-label="Rimuovi">✕</button>`;
      c.querySelector('button').onclick = e => { e.stopPropagation(); remove(); renderPending(); };
      box.appendChild(c);
    };
    if (S.pending.audioName) mk(S.pending.audioName, true, () => { S.pending.audio = null; S.pending.audioName = ''; });
    if (S.pending.lyrics) mk(S.pending.lyrics.name, true, () => { S.pending.lyrics = null; });
    if (S.pending.pitch) mk('Track note · ' + S.pending.pitch.name, true, () => { S.pending.pitch = null; });
    if (!S.pending.audio && !S.pending.lyrics && !S.pending.pitch) {
      box.innerHTML = '<span class="chip missing">In attesa di file…</span>';
    }
  }

  async function tryStartPending() {
    if (!S.pending.audio || !S.pending.lyrics) return;
    const audio = S.pending.audio, lyricsFile = S.pending.lyrics, pitchFile = S.pending.pitch;
    const nomeAudio = S.pending.audioName;
    S.pending = { audio: null, lyrics: null, pitch: null, audioName: '' };
    renderPending();
    let lrcText;
    try {
      lrcText = await (window.Subs && Subs.leggiTesto ? Subs.leggiTesto(lyricsFile) : lyricsFile.text());
    } catch (e) { toast('Non riesco a leggere il file di testo: riprova con un .lrc valido.', 4600); return; }
    try { if (window.MIDI && MIDI.caricaDizionario) await MIDI.caricaDizionario(); } catch (e) { /* noop */ }
    const parsed = Subs.parse(lrcText, Subs.estensione(lyricsFile.name));
    if (!parsed.lines.length) { toast('Il file di testo non contiene righe valide (LRC/SRT/VTT).'); return; }
    let pitch = null;
    if (pitchFile) {
      try { pitch = parsePitchText(await (window.Subs && Subs.leggiTesto ? Subs.leggiTesto(pitchFile) : pitchFile.text())); } catch (e) { toast('Track note non valida.'); }
    }
    toast('Caricamento brano…');
    try {
    await startSong({
      title: parsed.meta.title || nomeAudio.replace(/\.[^.]+$/, ''),
      artist: parsed.meta.artist || '',
      audioFile: audio,
      lines: parsed.lines.map(normalizzaRiga),
      pitch,
      lrcText: Subs.toLrc(parsed, parsed.meta),
    });
    } catch (e) { toast('Brano non avviabile: il file audio potrebbe essere danneggiato o in un formato non supportato.', 5200); }
  }

  function parsePitchText(text) {
    const out = [];
    for (const raw of String(text).split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line.startsWith('#') || line.startsWith(';')) continue;
      const parts = line.split(/[\s,;]+/);
      if (parts.length < 3) continue;
      const s = parseFloat(parts[0]);
      const e = parseFloat(parts[1]);
      let midi = Pitch.noteNameToMidi(parts[2]);
      if (!isFinite(midi)) midi = parseFloat(parts[2]);
      if (!isFinite(s) || !isFinite(e) || !isFinite(midi)) continue;
      out.push({ s, e, midi });
    }
    out.sort((a, b) => a.s - b.s);
    return out.length ? out : null;
  }

  /* ---------------- avvio brano ---------------- */
  async function startSong(opts) {
    ensureCtx();
    const isMidi = !!opts.midi;
    let buffer = opts.buffer || null;
    if (!buffer && opts.audioFile) {
      try {
        const ab = await opts.audioFile.arrayBuffer();
        buffer = await S.ctx.decodeAudioData(ab);
      } catch (e) {
        toast('File audio non leggibile: prova con MP3, WAV, OGG, M4A o FLAC non danneggiato.', 5200);
        return;
      }
    }
    if (!buffer && !isMidi) { toast('Nessun audio disponibile.'); return; }

    ensurePlayerFor(isMidi);
    S.player.stop();
    S.playing = false;
    cancelAnimationFrame(S.raf);

    const duration = isMidi ? (opts.midi.duration || 0) : buffer.duration;
    /* L'audio (mp3/wav) è pronto subito. Il banco GM di un .kar invece pesa
       32 MB e la decodifica blocca: la lasciamo in background, così il palco
       e il conto rovescio partono già e la musica arriva quando è pronta
       (prima l'utente restava a guardare una schermata ferma). */
    /* v88: il primo caricamento del banco sonoro può durare (32 MB su rete lenta):
       senza feedback l'utente pensa che "non parte". Un overlay chiaro. */
    let ovCarico = null;
    if (isMidi && !(S.player && S.player.ready)) {
      ovCarico = document.createElement('div');
      ovCarico.style.cssText = 'position:fixed;inset:0;z-index:420;display:flex;flex-direction:column;' +
        'gap:12px;align-items:center;justify-content:center;background:rgba(11,16,32,.88);color:#fff;' +
        'font:700 19px system-ui;text-align:center;padding:24px';
      ovCarico.innerHTML = '<div style="font-size:40px">🎹</div><div>Preparo la musica…</div>' +
        '<div style="font:500 14px system-ui;opacity:.8">Prima volta: si carica il banco sonoro, un attimo di pazienza.</div>';
      document.body.appendChild(ovCarico);
    }
    let banco = Promise.resolve(true);
    if (isMidi) {
      const nomi = {
        'https://raw.githubusercontent.com/DigiCreAi/palco-karaoke/main/soundfont/GeneralUser-GS.sf2': 'GeneralUser GS (32 MB, solo la prima volta)',
        'soundfont/TimGM6mb.sf2': 'TimGM6mb (5,7 MB)',
      };
      const etichetta = nomi[S.sfUrl] || S.sfUrl;
      banco = (async () => {
        try {
          const giaPronto = S.player.ready && S.player._sfUrl === S.sfUrl;
          if (!giaPronto) toast('Carico il banco ' + etichetta + '…', 4000);
          await S.player.ensureReady(S.sfUrl, opts.midi);
          S.sfReady = true;
        } catch (e) {
          /* se il banco scelto non arriva (rete lenta, file mancante), ripiega
             sul leggero: meglio un suono meno ricco che il silenzio */
          const alternativo = S.sfUrl.indexOf('TimGM6mb') >= 0 ? 'https://raw.githubusercontent.com/DigiCreAi/palco-karaoke/main/soundfont/GeneralUser-GS.sf2' : 'soundfont/TimGM6mb.sf2';
          try {
            toast('Attenzione: ' + etichetta + ' non caricato, provo il banco di riserva…', 4200);
            await S.player.ensureReady(alternativo, opts.midi);
            S.sfUrl = alternativo;
            const sf = $('ctl-sf'); if (sf) sf.value = alternativo;
            S.sfReady = true;
          } catch (e2) {
            S.sfReady = false;
            toast('SoundFont GM non caricato: ' + (e && e.message ? e.message : e), 4200);
          }
        }
        try { S.player.load(opts.midi); } catch (e) { /* noop */ }
        /* v95.4 — melodia segnaposto: il mix "Senza melodia" è applicato dal
           player al caricamento (sf2._applyParsed); qui solo il feedback. */
        try {
          if (opts.midi && opts.midi.melodiaSegnaposto) {
            toast('Melodia non affidabile in questo file: suono base + testo (cambiabile da «Strumenti»).', 4600);
          }
        } catch (e) { /* noop */ }
        return S.sfReady;
      })();
      banco.then(() => { if (ovCarico) ovCarico.remove(); }).catch(() => { if (ovCarico) ovCarico.remove(); });
    } else {
      try { S.player.load(buffer); } catch (e) { /* noop */ }
    }

    S.song = {
      title: opts.title || 'Senza titolo',
      artist: opts.artist || '',
      buffer,
      bufferOriginal: buffer,
      midi: isMidi,
      /* il MIDI vero (serve per i nomi delle tracce: duetto per strofa) */
      parsed: isMidi ? opts.midi : null,
      duration,
      lines: opts.lines,
      // la guida melodica usa le note del brano (file .kar/track note);
      // senza note non c'è nulla da anticipare.
      // v95.4 — melodia segnaposto (trascrizione meccanica sbagliata): niente
      // guida né punteggio, seguirebbero note sbagliate
      pitch: (isMidi && opts.midi && opts.midi.melodiaSegnaposto) ? null
        : (opts.pitch || (isMidi && opts.midi && opts.midi.pitch ? opts.midi.pitch : null)),
      synth: !!opts.synth,
      reale: !!opts.reale,
      lrcText: opts.lrcText || LRC.build(opts.lines, { title: opts.title, artist: opts.artist }),
    };
    const vr = document.querySelector('#menu input[type="radio"][id^="voice-"]:checked');
    S.voiceMode = vr ? vr.id.replace('voice-', '') : 'orig';
    if (!['orig', 'karaoke', 'acap'].includes(S.voiceMode)) S.voiceMode = 'orig';
    S.voiceBuffers = {};
    try { const vr2 = document.querySelector('#voice-' + S.voiceMode); if (vr2) vr2.checked = true; } catch (e) { /* noop */ }
    /* v95.5 — le impostazioni del menu restano quelle dell'ultima configurazione */
    S.offsetMs = parseFloat($('ctl-offset') && $('ctl-offset').value) || 0;
    S.lyrScale = (parseFloat($('ctl-scale') && $('ctl-scale').value) || 100) / 100;
    S.rate = (parseFloat($('ctl-tempo') && $('ctl-tempo').value) || 100) / 100;
    S.keySemi = parseFloat($('ctl-key') && $('ctl-key').value) || 0;
    S.player.rate = S.rate; S.player.keySemi = S.keySemi;

    /* DJ-Fx: durante la canzone va in overlay (flusso 2 > 1) */
    if (window.DJFX) {
      window.DJFX.iniziaCanzone();
    } else if (window.EXTRA && window.EXTRA.PRES.on) {
      window.EXTRA.presShow(window.EXTRA._internals.presFrase('brano', opts.title || ''));
    }
    assegnaDuetti();
    buildLyricsDOM();
    resetScore();
    updateNowPlaying();
    updateProgressUI(0);
    updatePlayUI();
    showScreen('player');
    saveRecent();
    mostraIntro(S.song.title, S.song.artist);
    startCountdown(() => playFromBeginning(banco));
  }

  /* ---------------- titolo di apertura ----------------
     A inizio brano il titolo appare a piena pagina; quando parte la
     musica sfuma (fade out) e lascia la scena al testo della canzone. */
  function mostraIntro(titolo, artista) {
    const el = $('song-intro');
    if (!el) return;
    if ($('intro-title')) $('intro-title').textContent = titolo || '';
    if ($('intro-artist')) $('intro-artist').textContent = artista || '';
    el.classList.remove('hide');
    clearTimeout(S.introTimer);
  }
  function fadeIntro() {
    const el = $('song-intro');
    if (!el) return;
    clearTimeout(S.introTimer);
    el.classList.add('hide');
    S.introTimer = setTimeout(() => { el.classList.add('hide'); }, 1400);
  }
  function nascondiIntro() {
    const el = $('song-intro');
    if (el) el.classList.add('hide');
  }

  function playFromBeginning(banco) {
    ensureCtx();
    fadeIntro();
    const avvia = () => {
      S.loading = false;
      updatePlayUI();
      S.player.seek(0);
      S.player.play(0);
      seekVideo(0);
      S.playing = true;
      updatePlayUI();
      S.raf = requestAnimationFrame(loop);
    };
    /* il banco GM può essere ancora in decodifica: aspettiamolo senza
       lasciare il palco fermo. Se non arriva, meglio dirlo che partire con
       il testo senza musica. */
    if (banco && typeof banco.then === 'function') {
      S.loading = true;
      updatePlayUI();
      banco.then(pronto => {
        if (!pronto) {
          S.loading = false;
          updatePlayUI();
          toast('Audio non disponibile: il banco strumenti non è stato caricato.', 4600);
          return;
        }
        avvia();
      });
      return;
    }
    avvia();
  }

  function startCountdown(cb) {
    const el = $('countdown');
    const token = ++S.cdToken;
    el.classList.add('show');
    let n = 3;
    const tick = () => {
      if (token !== S.cdToken) return;          // countdown annullato
      if (n <= 0) { el.classList.remove('show'); cb(); return; }
      el.textContent = n;
      el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop');
      beep(n === 1 ? 990 : 660);
      n--;
      setTimeout(tick, 620);
    };
    tick();
  }

  function cancelCountdown() {
    S.cdToken++;
    $('countdown').classList.remove('show');
    nascondiIntro();
  }

  /* ---------------- trasporto ---------------- */
  function togglePlay() {
    if (!S.song) return;
    if ($('countdown').classList.contains('show')) return;
    ensureCtx();
    if (S.playing) {
      S.player.pause();
      pauseVideo();
      S.playing = false;
      cancelAnimationFrame(S.raf);
      updateViz(true);
    } else {
      S.player.play(S.player.currentTime());
      syncVideo();
      S.playing = true;
      S.raf = requestAnimationFrame(loop);
    }
    updatePlayUI();
  }

  function stopSong() {
    cancelCountdown();
    try { stopRec(); } catch (e) { /* noop */ }
    if (!S.song) return;
    S.player.stop();
    pauseVideo();
    S.playing = false;
    cancelAnimationFrame(S.raf);
    S.player.seek(0);
    seekVideo(0);
    updateProgressUI(0);
    updatePlayUI();
    updateViz(true);
    S.lyrIdx = -2;
    renderLyrics(-1);
  }

  function updatePlayUI() {
    const btn = $('btn-play');
    if (!btn) return;
    btn.disabled = !!S.loading;
    if (window.ICONE) window.ICONE.puro('btn-play', S.playing ? 'pause' : 'play');
    else btn.textContent = S.loading ? '…' : (S.playing ? '❚❚' : '▶');
    const caric = $('loading-sf');
    if (caric) caric.textContent = S.loading ? 'Carico il banco GM…' : '';
  }

  /* ---------------- player audio vs MIDI ---------------- */
  function ensurePlayerFor(isMidi) {
    if (isMidi && !(S.player instanceof SF2.Sf2Player)) {
      if (S.player) { S.player.stop(); try { S.player.out.disconnect(); } catch (e) { /* noop */ } }
      S.player = new SF2.Sf2Player(S.ctx);
      S.player.out.connect(S.master);
      S.player.onend = onSongEnd;
      S.player.onblocked = () => toast('Audio bloccato dal browser: tocca lo schermo e riproduci.', 3800);
      // riporta il mix degli strumenti scelto nel menù
      try {
        if (S.mix && S.player.setMix) S.player.setMix(S.mix, S.player._chMelodia, S.melodia);
      } catch (e) { /* noop */ }
      // riporta l'EQ scelto nel pannello Suono sul nuovo player
      try {
        const eqd = S.eq || (S.eq = {});
        const eq = eqd.preset || 'piatto';
        S.player.applyEq(eq);
        /* v42 — evidenzia il pulsante del preset attivo (prima nessuno era marcato) */
        try {
          document.querySelectorAll('#eq-presets .btn').forEach(b => b.classList.toggle('on', b.dataset.eq === eq));
          const st = document.getElementById('eq-stato'); if (st) st.textContent = 'Preset attivo: ' + eq;
        } catch (e) {}
        /* valori predefiniti «puliti»: nessun taglio (il banco GM e il file
           MIDI sono già bilanciati). Il pannello Suono può cambiarli. */
        const hp = (typeof eqd.hp === 'number') ? eqd.hp : 20;
        const lp = (typeof eqd.lp === 'number') ? eqd.lp : 20000;
        const hs = (typeof eqd.hs === 'number') ? eqd.hs : 0;
        S.player.cleanNoise(hp, lp, hs);
        /* v95.36: calore/chiarezza manuali riapplicati al nuovo player
           (prima si perdevano a ogni cambio player e all'avvio) */
        try {
          const tEq = S.ctx.currentTime;
          if (S.player.low && typeof eqd.low === 'number') S.player.low.gain.setTargetAtTime(eqd.low, tEq, 0.05);
          if (S.player.high && typeof eqd.high === 'number') S.player.high.gain.setTargetAtTime(eqd.high, tEq, 0.05);
        } catch (e) { /* noop */ }
        /* profilo telefono: taglio dei sub-bassi che il diffusore non regge */
        if (S.player.setMobileOut) S.player.setMobileOut(eMobile());
      } catch (e) { /* noop */ }
    } else if (!isMidi && !(S.player instanceof Player)) {
      if (S.player) { S.player.stop(); try { S.player.out.disconnect(); } catch (e) { /* noop */ } }
      S.player = new Player(S.ctx);
      S.player.out.connect(S.master);
      S.player.onend = onSongEnd;
    }
    S.sfReady = false;
  }

  async function caricaMidi(file) {
    /* v95.37 — validazione chiara prima di tutto: file vuoto o enorme
       deve dare un messaggio, non una schermata ferma. */
    if (!file || !file.size) { toast('File vuoto: scegli un file .kar o .mid valido.', 4200); return; }
    if (file.size > 20 * 1024 * 1024) { toast('File troppo grande per una base MIDI (max 20 MB): controlla di aver scelto il file giusto.', 5200); return; }
    /* se la TV è collegata, il brano parte LÀ (la app resta la regia) — v76 */
    try {
      if (window.TELECOM && TELECOM.deveInviare && TELECOM.deveInviare() && file && /\.(mid|midi|kar|mp3|wav|m4a|ogg|flac|aac|opus)$/i.test(file.name || '')) {
        TELECOM.inviaBrano(file);
        toast('📺 In riproduzione sulla TV: ' + (file.name || 'brano'), 3400);
        return;
      }
    } catch (e) { /* noop */ }
    ensureCtx();
    /* base audio + testo .lrc in attesa (home / TV): si riproduce l'audio (v95.5) */
    if (file && /\.(mp3|wav|m4a|ogg|flac|aac|opus)$/i.test(file.name || '')) {
      const lrcFile = S.pending && S.pending.lyrics;
      if (!lrcFile) { toast('Per le basi audio serve anche il testo .lrc (stesso nome).', 4600); return; }
      setPendingAudio(file);
      return;
    }
    toast('Lettura file MIDI…');
    let parsed;
    try {
      await MIDI.caricaDizionario();          // spaziatura migliore se il file è "fuso"
      parsed = MIDI.parse(await file.arrayBuffer());
    } catch (err) {
      toast('File MIDI non valido: ' + (err && err.message ? err.message : err), 4200);
      return;
    }
    // il testo KAR è già decodificato in righe con caratteri temporizzati;
    // se possibile prende i tempi dalle sillabe (chunk) del file, con lo
    // stesso limite di scorrimento del catalogo
    const rows = parsed.lyrics || [];
    const lines = rows.map((l, i) => {
      const text = (MIDI.unisciParole && MIDI.unisciParole(l.text)) || l.text;
      const next = i + 1 < rows.length ? rows[i + 1].t : l.t + 2.5;
      let chars = (l.chunks && nonSpazi(l.chunks.map(c => c.text).join('')) === nonSpazi(text))
        ? charsDaChunks(l.chunks, text, l.t, next) : null;
      if (!chars) chars = l.chars || null;
      return { time: l.t, text, chars };
    });
    const lrcText = LRC.build(lines, { title: parsed.title || undefined, artist: parsed.artist || undefined });
    const title = parsed.title || file.name.replace(/\.[^.]+$/, '');
    const artist = parsed.artist || '';
    if (!lines.length) {
      toast('MIDI senza testo sincronizzato: carica un .lrc o usa il Lab.', 4200);
    } else {
      toast('MIDI caricato: ' + lines.length + ' righe di testo', 3000);
    }
    await startSong({ title, artist, midi: parsed, lines, pitch: parsed.pitch, lrcText });
  }

  function updateNowPlaying() {
    $('now-title').textContent = S.song ? S.song.title : '—';
    $('now-artist').textContent = S.song
      ? (S.song.artist || '') + (S.song.synth
        ? (S.song.reale ? ' · base MIDI · banco GM (senza voce)' : ' · base MIDI · banco GM (senza voce)')
        : '')
      : '—';
    $('time-tot').textContent = fmtTime(S.song ? S.song.duration : 0);
  }

  /* ---------------- loop principale ---------------- */
  function loop(ts) {
    if (!S.playing) return;
    S.raf = requestAnimationFrame(loop);
    /* V40 — anti-scatti: prima TUTTO girava a 60 fps (testo, progresso,
       due canvas del visualizzatore, punteggio…) e su telefono/TV il
       programma si intasava: il brano «andava a scatti». Ora l'interfaccia
       lavora a 20 Hz (più che sufficienti a occhio) e il visualizzatore
       si ferma del tutto con la pagina nascosta. */
    const now = (ts != null) ? ts : performance.now();
    if (document.hidden) { return; }
    if (now - (S._lastUi || 0) >= (window.PALCO_DEBOLE ? 150 : 50)) {
      S._lastUi = now;
      const t = S.player.currentTime();
      /* fine brano: report della performance (una volta sola) */
      if (S.song && S.song.duration && t >= S.song.duration - 0.2 && !S._reportFatto) {
        S._reportFatto = true;
        if (window.REPORT) window.REPORT.finisci(S.score);
      }
      updateProgressUI(t);
      updateLyrics(t);
      updateVideoFrame();
      scoreTick(t);
      tickApplause();
      // la guida melodica segue il brano anche quando è attiva dal pannello
      if (window.EXTRA && window.EXTRA.guidaTick) window.EXTRA.guidaTick();
    }
    if (now - (S._lastViz || 0) >= (window.PALCO_DEBOLE ? 3000 : (window.PALCO_AUDIO_LEGGERO ? 800 : 100))) {
      S._lastViz = now;
      updateViz(false);
    }
  }

  /* aggiorna il livello video/CD+G a ogni frame */
  function updateVideoFrame() {
    const V = S.video;
    if (!V.file) return;
    if (V.kind === 'cdg') {
      const fx = $('video-fx');
      if (fx && !fx.hidden) drawVideoLayer(fx.getContext('2d'), fx.width, fx.height);
    } else if (V.kind === 'mp4') {
      syncVideo();
    }
  }

  /* ---------------- applausometro + faccia che canta ---------------- */
  function tickApplause() {
    const L = S.live;
    if (!L.applause) return;
    if (window.PALCO_DEBOLE && !(S.mic && S.mic.on)) return;   /* v95.30: niente scritture DOM inutili sui device deboli */
    let lvl = 0;
    if (S.mic && S.mic.on && S.mic.det) {
      const d = S.mic.det.read();
      if (d && typeof d.rms === 'number') lvl = Math.min(1, d.rms * 2.2);
    }
    L.apLvl += (lvl - L.apLvl) * 0.2;
    if (L.apLvl > L.apPeak) { L.apPeak = L.apLvl; L.apPeakT = performance.now(); }
    else if (performance.now() - L.apPeakT > 900) L.apPeak = Math.max(0, L.apPeak - 0.01);
    const fill = $('applause-fill'), peak = $('applause-peak'), val = $('applause-val');
    if (fill) fill.style.width = (L.apLvl * 100).toFixed(1) + '%';
    if (peak) peak.style.left = (L.apPeak * 100).toFixed(1) + '%';
    if (val) val.textContent = Math.round(L.apLvl * 100) + ' · picco ' + Math.round(L.apPeak * 100);
  }

  function updateProgressUI(t) {
    const dur = S.song ? S.song.duration : 1;
    const pct = Math.min(100, (t / dur) * 100);
    $('progress-fill').style.width = pct + '%';
    $('progress-knob').style.left = pct + '%';
    $('time-cur').textContent = fmtTime(t);
  }

  /* ---------------- testi ---------------- */
  function synthChars(line, nextTime) {
    // LRC senza timestamp avanzati: distribuisce i caratteri lungo la riga
    const start = line.time;
    const end = Math.max(nextTime || start + 2.5, start + 1);
    const text = line.text;
    const chars = [];
    [...text].forEach((ch, i) => chars.push({ t: start + (i / Math.max(1, text.length)) * (end - start), text: ch }));
    return chars;
  }

  /* ---------------- sync testo dai chunk KAR ----------------
     I .kar hanno le sillabe con il loro tick: se la riga dell'indice
     corrisponde a una riga del file, usiamo quei tempi invece di
     distribuire i caratteri a tempo uniforme. Limiterà la finestra di
     scorrimento (MAX): su una nota lunga il colore si completa e si ferma,
     invece di continuare fino alla riga successiva. */
  function normTxt(s) {
    return String(s || '').toLowerCase().replace(/[^a-z0-9']/g, '');
  }
  function nonSpazi(s) {
    return [...String(s || '')].filter(c => !/\s/.test(c)).length;
  }
  function charsDaChunks(chunks, testo, tRiga, tNext) {
    const gruppi = (chunks || []).filter(c => c && c.text && c.text.trim());
    if (!gruppi.length) return null;
    const MAX = 1.5, MIN = 0.2;
    const tempi = [];
    for (let i = 0; i < gruppi.length; i++) {
      const a = gruppi[i].t;
      const b = i + 1 < gruppi.length ? gruppi[i + 1].t : tNext;
      let span = b - a;
      if (!(span > 0)) span = MIN;
      if (span > MAX) span = MAX;
      if (span < MIN) span = MIN;
      const n = nonSpazi(gruppi[i].text);
      for (let k = 0; k < n; k++) tempi.push(a + (k / Math.max(1, n)) * span);
    }
    const ns = nonSpazi(testo);
    if (!ns) return null;
    /* Di norma i caratteri del testo sono esattamente quelli delle sillabe:
       si usano i tempi veri. Se il testo è stato riscritto (da rete) i
       conteggi possono differire: in quel caso i tempi si distribuiscono
       proporzionalmente, così le parole seguono comunque le note e non
       scorrere a velocità costante. */
    const esatto = (ns === tempi.length);
    const out = [];
    let g = 0, ultimo = tempi[0];
    for (const ch of testo) {
      if (/\s/.test(ch)) { out.push({ t: ultimo, text: ch }); continue; }
      const idx = esatto ? g : Math.round(g * (tempi.length - 1) / Math.max(1, ns - 1));
      const t = tempi[Math.max(0, Math.min(tempi.length - 1, idx))];
      out.push({ t, text: ch });
      ultimo = t;
      g++;
    }
    return out;
  }

  /* Normalizza il testo di una riga karaoke: unisce le parole spezzate
     male ("accan to" -> "accanto") e ridistribuisce gli spazi nei testi
     "fusi" ("Stocantandola..." -> "Sto cantando la..."). Se il testo
     cambia, i tempi per carattere vengono ridistribuiti. */
  function normalizzaRiga(l) {
    let text = l.text || '';
    try {
      if (window.MIDI) {
        if (MIDI.unisciParole) text = MIDI.unisciParole(text) || text;
        if (MIDI.riempiSpazi) text = MIDI.riempiSpazi(text) || text;
      }
    } catch (e) { /* noop */ }
    if (text === (l.text || '')) return l;
    const sc = (l.chars && l.chars.length) ? l.chars : null;
    const a = sc ? sc[0].t : (l.time || 0);
    const b = sc ? sc[sc.length - 1].t : (l.time || 0) + 2.5;
    const span = Math.max(0.3, b - a);
    const chars = [];
    [...text].forEach((ch, k) => chars.push({ t: a + (k / Math.max(1, text.length)) * span, text: ch }));
    return Object.assign({}, l, { text, chars });
  }

  function buildLyricsDOM() {
    S.lyrIdx = -2;
    ['lyr-prev', 'lyr-current', 'lyr-next'].forEach(id => { $(id).innerHTML = ''; $(id)._nodes = null; });
  }

  /* Costruisce i caratteri della riga. Le parole sono raggruppate in
     span .word (inline-flex, nowrap) così restano unite e gli spazi
     (.sp) hanno larghezza — niente più spazi mancanti. */
  function setSlot(id, line, nextTime) {
    const slot = $(id);
    slot.innerHTML = '';
    slot._nodes = null;
    if (!line) { slot.innerHTML = '<span class="ph">• • •</span>'; return; }
    const chars = (line.chars && line.chars.length) ? line.chars : synthChars(line, nextTime);
    /* v95.29 device debole: la riga si costruisce con UN innerHTML
       (prima: uno span DOM per carattere, con layout a ogni append —
       su WebView lente un blocco da centinaia di ms a ogni verso,
       misurato fino a 800ms: era il tremolio della musica) */
    if (window.PALCO_DEBOLE) {
      let html = '', wi = 0, inWord = false;
      const esc = c => c === '&' ? '&amp;' : c === '<' ? '&lt;' : c === '>' ? '&gt;' : c;
      const times = [];
      for (const c of chars) {
        for (const ch of c.text) {
          if (ch === ' ' || ch === '\u00A0') {
            if (inWord) { html += '</span>'; inWord = false; }
            html += '<span class="sp"></span>';
          } else {
            if (!inWord) { html += '<span class="word' + (wi % 2 ? ' alt' : '') + '">'; wi++; inWord = true; }
            html += '<span class="ch">' + esc(ch) + '</span>';
            times.push(c.t);
          }
        }
      }
      if (inWord) html += '</span>';
      slot.innerHTML = html;
      const els = slot.querySelectorAll('.ch');
      const nodes = [];
      for (let i = 0; i < els.length && i < times.length; i++) nodes.push({ el: els[i], t: times[i], _s: undefined, _n: undefined });
      slot._nodes = nodes;
      return;
    }
    const nodes = [];
    let word = null;
    let wi = 0;
    const closeWord = () => { if (word) { slot.appendChild(word); word = null; } };
    for (const c of chars) {
      for (const ch of c.text) {
        if (ch === ' ' || ch === '\u00A0') {
          closeWord();
          const sp = document.createElement('span');
          sp.className = 'sp';
          slot.appendChild(sp);
        } else {
          if (!word) {
            word = document.createElement('span');
            /* parole alterne: servono ai versi «insieme» (blu e rosa) */
            word.className = 'word' + ((wi % 2) ? ' alt' : '');
            wi++;
          }
          const s = document.createElement('span');
          s.className = 'ch';
          s.textContent = ch;
          word.appendChild(s);
          nodes.push({ el: s, t: c.t });
        }
      }
    }
    closeWord();
    slot._nodes = nodes;
  }

  function lineIndexAt(t) {
    const lines = S.song.lines;
    let lo = 0, hi = lines.length - 1, ans = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (lines[mid].time <= t) { ans = mid; lo = mid + 1; } else hi = mid - 1;
    }
    return ans;
  }

  function updateLyrics(t) {
    const raw = t - S.offsetMs / 1000;
    // "Scala tempo testo": corregge una deriva progressiva ancorando la prima riga
    const t0 = S.song.lines.length ? S.song.lines[0].time : 0;
    const et = t0 + (raw - t0) * S.lyrScale;
    const lines = S.song.lines;
    let idx = lineIndexAt(et);
    if (et < 0) idx = -1;
    // fine brano: resta l'ultima riga
    if (t >= S.song.duration - 0.05) idx = lines.length - 1;
    if (idx === S.lyrIdx) { fillCurrent(et); return; }
    S.lyrIdx = idx;
    renderLyrics(idx);
  }

  function renderLyrics(idx) {
    const lines = S.song.lines;
    const cur = idx >= 0 ? lines[idx] : null;
    const prev = idx > 0 ? lines[idx - 1] : null;
    const next = idx >= 0 && idx + 1 < lines.length ? lines[idx + 1] : null;
    setSlot('lyr-prev', prev, cur ? cur.time : 0);
    setSlot('lyr-current', cur, next ? next.time : null);
    setSlot('lyr-next', next, next ? (lines[idx + 2] ? lines[idx + 2].time : null) : null);
    if (cur) fillCurrent(-1e9); // reset fill
    const slot = $('lyr-current');
    if (!cur) slot.innerHTML = '<span class="ph">•</span>';
    slot.dataset.team = cur && cur.team ? cur.team : '';
    /* colori del duetto: A blu, B rosa; le righe «insieme» sono entrambi */
    const duetto = duettoAttivo();
    slot.classList.toggle('duetto-a', duetto && !!cur && cur.team === 'A');
    slot.classList.toggle('duetto-b', duetto && !!cur && cur.team === 'B');
    slot.classList.toggle('together', duetto && !!cur && rigaInsieme(idx, 0));
    /* la riga «insieme» è prima di tutto una riga bicolore: niente squadra */
    if (slot.classList.contains('together')) { slot.classList.remove('duetto-a', 'duetto-b'); }
    FIT.last = 0;                       // nuovo verso: si riparte dalla misura
    fitCurrentFont();
  }

  function duettoAttivo() {
    const c = $('ctl-duetto');
    return !!(c && c.checked);
  }

  /* «Insieme» automatico del ritornello (si può spegnere dal menù) */
  function insiemeAutomatico() {
    const c = $('ctl-insieme-auto');
    return !c || c.checked;
  }

  /* Segna la riga corrente come cantata insieme (duetto): le parole
     alternano blu e rosa. */
  function toggleInsieme() {
    const lines = S.song && S.song.lines;
    if (!lines || !duettoAttivo()) { toast('Prima attiva il duetto.', 2200); return; }
    const idx = Math.max(0, S.lyrIdx);
    if (!lines[idx]) return;
    const l = lines[idx];
    const attuale = !!(l.together && (insiemeAutomatico() || !l.auto));
    l.together = !attuale;
    l.auto = false;                 /* ora è una scelta manuale */
    const b = $('btn-insieme');
    if (b) {
      b.classList.toggle('on', !!l.together);
      b.textContent = l.together ? 'Insieme: sì' : 'Insieme: no';
    }
    renderLyrics(idx);
    toast(l.together ? 'Riga marcata come cantata insieme' : 'Riga di nuovo assegnata in alternanza', 2200);
  }

  function fillCurrent(et) {
    const slot = $('lyr-current');
    const nodes = slot._nodes;
    if (!nodes) return;
    let nowDone = false;
    for (const n of nodes) {
      const sung = n.t <= et;
      /* v95.16 — si toccano le classi solo quando cambiano davvero:
         prima ogni tick (20 Hz) riscriveva 100+ nodi e su TV sluggish
         il main thread restava saturo, con la musica a scatti */
      if (n._s !== sung) { n._s = sung; n.el.classList.toggle('sung', sung); }
      const isNow = !sung && !nowDone;
      if (isNow) nowDone = true;
      if (n._n !== isNow) { n._n = isNow; if (isNow) n.el.classList.add('now'); else n.el.classList.remove('now'); }
    }
  }

  /* ---------------- testo a tutto schermo ----------------
     Il verso corrente si ingrandisce fino a riempire il palco (larghezza e
     righe disponibili), con un tetto per non diventare gigantesco; poi si
     controlla che «riga corrente + precedente + successiva» stiano dentro lo
     spazio: se no, si riduce tutto in proporzione. Così le parole coprono lo
     schermo anche da telefono e la dimensione non «salta» da un verso
     all'altro più di tanto (si tiene il valore precedente come base). */
  const FIT = { base: 0, last: 0, raf: 0 };
  function fitCurrentFont() {
    if (window.PALCO_DEBOLE) return;   /* v95.26: niente misure di layout sui device deboli (bloccavano il thread) */
    const stage = $('lyrics-stage');
    const box = stage && stage.querySelector('.lyrics');
    const cur = $('lyr-current');
    if (!box || !cur) return;
    const slotP = $('lyr-prev'), slotN = $('lyr-next');
    /* tetto: su schermi piccoli il verso non supera ~30% dell'altezza;
       su schermi larghi può arrivare a ~1/4 della larghezza */
    const MAX = Math.min(Math.max(24, box.clientWidth * 0.26), box.clientHeight * 0.30, 260);
    const MIN = 16;
    /* larghezza delle parole: le sillabe (.ch) sono blocchi che non vanno mai
       a capo, quindi sommandole si ottiene la larghezza VERA della parola;
       misurare il .word non serve perché, se il testo va a capo dentro la
       parola, il browser lo spezza e la misura risulterebbe più corta. */
    const parolaMax = () => {
      const words = cur.querySelectorAll('.word');
      if (!words.length) return cur.scrollWidth;
      let wmax = 0;
      /* V41 — una sola misura per parola (prima: una per ogni sillaba,
         con getBoundingClientRect: centinaia di misure e blocchi del
         telefono a ogni cambio riga = il brano «andava a scatti») */
      for (const w of words) {
        const lw = w.offsetWidth;
        if (lw > wmax) wmax = lw;
      }
      return wmax;
    };
    const fitAt = (size, controllaLarghezza) => {
      cur.style.fontSize = size.toFixed(1) + 'px';
      cur.style.lineHeight = '1.04';
      const rr = cur.getBoundingClientRect();
      const nl = Math.max(1, Math.round(rr.height / Math.max(1, size * 1.04)));
      /* tutto dentro il palco: verso corrente + precedente + successivo */
      const br = box.getBoundingClientRect();
      let ok = rr.top >= br.top + 6 && rr.bottom <= br.bottom - 6;
      if (slotP) { const pr = slotP.getBoundingClientRect(); if (pr.height && pr.top < br.top + 4) ok = false; }
      if (slotN) { const nr = slotN.getBoundingClientRect(); if (nr.height && nr.bottom > br.bottom - 4) ok = false; }
      const cap = (box.clientHeight > box.clientWidth * 1.15) ? 4 : 3;   // in verticale una riga in più
      /* nessuna parola può uscire dal palco: lo spazio utile è la larghezza
         del verso stesso (il riquadro .lyrics ha un margine interno) */
      let largoOk = true;
      if (controllaLarghezza) {
        const avail = cur.clientWidth || (box.clientWidth - 39);
        largoOk = parolaMax() <= avail - 1;
      }
      return { ok: ok && nl <= cap && largoOk, nl, largoOk };
    };
    /* ricerca binaria: la dimensione più grande che sta in 3 righe dentro il palco */
    const cerca = controllaLarghezza => {
      let lo = MIN, hi = MAX, best = MIN;
      /* V41 — 4 iterazioni (prima 11); in modalita' leggera 3 (v95.16: meno layout sul palco TV) */
      const iterFit = window.PALCO_DEBOLE ? 1 : (window.PALCO_AUDIO_LEGGERO ? 2 : 4);
      for (let k = 0; k < iterFit; k++) {
        const mid = (lo + hi) / 2;
        if (fitAt(mid, controllaLarghezza && (!window.PALCO_AUDIO_LEGGERO || k === iterFit - 1)).ok) { best = mid; lo = mid; } else hi = mid;   /* v95.18: in TV il controllo larghezza (misure) solo all'ultima iterazione */
      }
      return best;
    };
    let size = cerca(true);
    /* se per far stare una parola intera il verso diventerebbe minuscolo
       (parole lunghissime attaccate, tipiche di qualche .kar), si accetta
       che quella parola vada a capo e si torna alla misura piena */
    if (size < MAX * 0.38) size = cerca(false);
    FIT.last = size;
    cur.style.fontSize = Math.max(MIN, size).toFixed(1) + 'px';
    cur.style.lineHeight = '1.04';
  }
  function fitCurrentFontSoon() {
    if (FIT.raf) cancelAnimationFrame(FIT.raf);
    FIT.raf = requestAnimationFrame(() => { FIT.raf = 0; try { fitCurrentFont(); } catch (e) { /* noop */ } });
  }

  /* ---------------- visualizzatore ---------------- */
  function resizeViz() {
    const c = $('viz');
    const stage = $('lyrics-stage');
    if (!c || !stage) return;
    const r = stage.getBoundingClientRect();
    const leggera = !!window.PALCO_AUDIO_LEGGERO;
    const dpr = leggera ? 1 : Math.min(2, window.devicePixelRatio || 1);
    const scala = window.PALCO_DEBOLE ? Math.min(1, 854 / Math.max(1, r.width)) : (leggera ? Math.min(1, 1280 / Math.max(1, r.width)) : 1);   /* v95.19 TV max 1280px; v95.24 device debole max 854px: un quarto dei pixel da disegnare */
    c.width = Math.max(1, Math.floor(r.width * dpr * scala));
    c.height = Math.max(1, Math.floor(r.height * dpr * scala));
    const rc = $('rec-canvas');
    if (rc) {
      const w = Math.max(320, Math.floor(r.width)), h = Math.max(240, Math.floor(r.height));
      if (rc.width !== w || rc.height !== h) { rc.width = w; rc.height = h; }
    }
    updateViz(true);
  }

  /* ---------------- palco live: visualizzatori, luci, faccia ---------------- */
  const FX_FILTER = {
    neon: 'saturate(1.8) contrast(1.15)',
    vhs: 'contrast(1.2) saturate(1.35) hue-rotate(-8deg)',
    bw: 'grayscale(1) contrast(1.15)',
    pop: 'saturate(2.4) contrast(1.05)',
    night: 'brightness(.92) saturate(1.35) hue-rotate(180deg)',
    retro: 'sepia(.55) saturate(1.5) contrast(1.05)',
    cinema: 'contrast(1.35) saturate(.85) brightness(.95)',
    rainbow: 'saturate(2.2) hue-rotate(15deg)',
    soft: 'blur(.6px) brightness(1.08) saturate(1.1)',
  };

  function vizData() {
    const an = S.vizAnalyser;
    if (!an) return null;
    const n = an.frequencyBinCount;
    if (!S.vizData || S.vizData.length !== n) S.vizData = new Uint8Array(n);
    an.getByteFrequencyData(S.vizData);
    return S.vizData;
  }

  /* v95.21 — sfondo del palco DIPINTO nel canvas.
     Prima il canvas del visualizzatore copriva tutto con lo stesso
     viola fisso: lo sfondo scelto da regia (data-sfondo) dietro non si
     vedeva mai, soprattutto in TV. Ora lo sfondo scelto viene disegnato
     qui, scuro e leggibile, su palco principale e registrazione. */
  function paintSfondoPalcoDisegna(g, w, h, sf) {
    const R = Math.max(w, h);
    let seed = 987654321;
    const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
    const base = g.createLinearGradient(0, 0, 0, h);
    const glow = (x, y, r, col, a) => {
      const rg = g.createRadialGradient(x, y, 0, x, y, r);
      rg.addColorStop(0, 'rgba(' + col + ',' + a + ')');
      rg.addColorStop(1, 'rgba(' + col + ',0)');
      g.fillStyle = rg; g.fillRect(x - r, y - r, r * 2, r * 2);
    };
    if (sf === 'neon') {
      base.addColorStop(0, '#0d0721'); base.addColorStop(1, '#05030d');
      g.fillStyle = base; g.fillRect(0, 0, w, h);
      glow(w * 0.10, -h * 0.06, R * 0.62, '255,45,149', 0.42);
      glow(w * 0.96, h * 0.04, R * 0.58, '0,229,255', 0.34);
      glow(w * 0.5, h * 1.12, R * 0.7, '139,0,255', 0.5);
      const ly = h * 0.88;
      const lg = g.createLinearGradient(0, 0, w, 0);
      lg.addColorStop(0, 'rgba(255,45,149,0)'); lg.addColorStop(0.25, 'rgba(255,45,149,.85)');
      lg.addColorStop(0.55, 'rgba(139,0,255,.85)'); lg.addColorStop(0.8, 'rgba(0,229,255,.85)');
      lg.addColorStop(1, 'rgba(0,229,255,0)');
      g.fillStyle = lg; g.fillRect(0, ly, w, Math.max(2, h * 0.004));
      g.globalAlpha = 0.35; g.fillRect(0, h * 0.80, w, Math.max(1, h * 0.002)); g.globalAlpha = 1;
    } else if (sf === 'sipario') {
      base.addColorStop(0, '#1c040a'); base.addColorStop(1, '#07020a');
      g.fillStyle = base; g.fillRect(0, 0, w, h);
      const step = Math.max(26, w / 22);
      for (let x = 0; x < w; x += step) {
        const lg2 = g.createLinearGradient(x, 0, x + step, 0);
        lg2.addColorStop(0, 'rgba(255,70,70,.20)');
        lg2.addColorStop(0.5, 'rgba(120,10,24,.28)');
        lg2.addColorStop(1, 'rgba(0,0,0,.34)');
        g.fillStyle = lg2; g.fillRect(x, 0, step, h);
      }
      glow(w * 0.5, h * 1.15, R * 0.75, '200,30,40', 0.35);
      const vg = g.createLinearGradient(0, 0, 0, h * 0.3);
      vg.addColorStop(0, 'rgba(0,0,0,.55)'); vg.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = vg; g.fillRect(0, 0, w, h * 0.3);
    } else if (sf === 'fari') {
      base.addColorStop(0, '#060a18'); base.addColorStop(1, '#03040a');
      g.fillStyle = base; g.fillRect(0, 0, w, h);
      const beam = (x0, x1, xm0, xm1, col) => {
        const bg2 = g.createLinearGradient(0, 0, 0, h);
        bg2.addColorStop(0, 'rgba(' + col + ',.20)'); bg2.addColorStop(1, 'rgba(' + col + ',0)');
        g.fillStyle = bg2; g.beginPath();
        g.moveTo(x0, 0); g.lineTo(x1, 0); g.lineTo(xm1, h); g.lineTo(xm0, h);
        g.closePath(); g.fill();
      };
      /* fasci: disegnati animati da paintSfondoPalco (v95.23) */
      glow(w * 0.5, -h * 0.1, R * 0.55, '120,180,255', 0.18);
    } else if (sf === 'disco') {
      base.addColorStop(0, '#0a0620'); base.addColorStop(1, '#04030c');
      g.fillStyle = base; g.fillRect(0, 0, w, h);
      glow(w * 0.5, -h * 0.12, R * 0.6, '0,229,255', 0.30);
      glow(w * 0.5, h * 1.15, R * 0.65, '255,45,149', 0.32);
      const cols = ['255,255,255', '0,229,255', '255,45,149', '255,209,102'];
      for (let i = 0; i < 90; i++) {
        g.globalAlpha = 0.25 + rnd() * 0.55;
        g.fillStyle = cols[(rnd() * cols.length) | 0];
        g.beginPath(); g.arc(rnd() * w, rnd() * h * 0.85, 1 + rnd() * 2.6, 0, Math.PI * 2); g.fill();
      }
      g.globalAlpha = 1;
    } else if (sf === 'notte') {
      base.addColorStop(0, '#04061a'); base.addColorStop(1, '#05070f');
      g.fillStyle = base; g.fillRect(0, 0, w, h);
      glow(w * 0.5, -h * 0.15, R * 0.6, '79,142,247', 0.30);
      for (let i = 0; i < 130; i++) {
        g.globalAlpha = 0.3 + rnd() * 0.6;
        g.fillStyle = '#ffffff';
        g.beginPath(); g.arc(rnd() * w, rnd() * h * 0.75, 0.7 + rnd() * 1.7, 0, Math.PI * 2); g.fill();
      }
      g.globalAlpha = 1;
    } else { /* classico */
      base.addColorStop(0, '#0b1026'); base.addColorStop(1, '#05050f');
      g.fillStyle = base; g.fillRect(0, 0, w, h);
      glow(w / 2, h * 1.12, R * 0.85, '91,33,182', 0.55);
      glow(w * 0.88, h * 1.05, R * 0.5, '36,91,255', 0.35);
    }
  }

  /* v95.22 — lo sfondo viene PRERENDERIZZATO una sola volta su un canvas
     nascosto (per ogni sfondo/dimensione) e poi copiato con drawImage:
     prima veniva ricalcolato a ogni disegno (decine di gradienti) e su
     TV/Chromecast rubava il thread allo scheduler → musica e voce a
     singhiozzo. Ora costa quasi zero a ogni frame. */
  let _sfCache = null;
  function paintSfondoPalco(g, w, h, sf) {
    const key = sf + '|' + w + 'x' + h;
    if (!(_sfCache && _sfCache.key === key && _sfCache.cvs)) {
      const off = document.createElement('canvas');
      off.width = w; off.height = h;
      paintSfondoPalcoDisegna(off.getContext('2d'), w, h, sf);
      _sfCache = { key: key, cvs: off };
    }
    g.drawImage(_sfCache.cvs, 0, 0);
    /* v95.23 — fari ANIMATI anche durante il brano (prima si muovevano
       solo dietro il presentatore, poi restavano fermi).webkit Solo due
       poligoni con gradiente: costo minimo a ogni disegno. */
    if (sf === 'fari') {
      const t = performance.now() / 1000;
      const sway = Math.sin(t * 0.6) * w * 0.09;
      const pulse = 0.75 + 0.25 * Math.sin(t * 1.4);
      const beamA = (x0, x1, xm0, xm1, col) => {
        const bg2 = g.createLinearGradient(0, 0, 0, h);
        bg2.addColorStop(0, 'rgba(' + col + ',' + (0.26 * pulse) + ')');
        bg2.addColorStop(1, 'rgba(' + col + ',0)');
        g.fillStyle = bg2; g.beginPath();
        g.moveTo(x0, 0); g.lineTo(x1, 0); g.lineTo(xm1 + sway, h); g.lineTo(xm0 + sway, h);
        g.closePath(); g.fill();
      };
      beamA(w * 0.06, w * 0.20, w * 0.08, w * 0.48, '255,255,255');
      beamA(w * 0.80, w * 0.94, w * 0.52, w * 0.92, '160,220,255');
    }
  }

  function drawStage(c, mode, fx, withText, clear, withVideo) {
    const g = c.getContext('2d');
    const w = c.width, h = c.height;
    if ('filter' in g) { try { g.filter = 'none'; } catch (e) {} }
    g.clearRect(0, 0, w, h);
    if (withVideo && S.video.file) drawVideoLayer(g, w, h);
    /* sfondo scelto dipinto nel canvas (v95.21): prima qui c'era un
       viola fisso che copriva lo sfondo scelto e in TV non cambiava mai.
       Con un video sotto (registrazione) resta il velo leggero. */
    if (withVideo && S.video.file) {
      const bg = g.createRadialGradient(w / 2, h * 1.15, 40, w / 2, h * 1.15, Math.max(w, h));
      bg.addColorStop(0, 'rgba(91,33,182,.10)');
      bg.addColorStop(0.55, 'rgba(20,12,45,.16)');
      bg.addColorStop(1, 'rgba(6,6,18,.42)');
      g.fillStyle = bg; g.fillRect(0, 0, w, h);
    } else {
      paintSfondoPalco(g, w, h, document.documentElement.getAttribute('data-sfondo') || 'classico');
    }

    const playing = S.playing && !clear;
    const data = playing ? vizData() : null;
    if ('filter' in g) { try { g.filter = window.PALCO_DEBOLE ? 'none' : (FX_FILTER[fx] || 'none'); } catch (e) {} }   /* v95.31: niente filtri 2D in debole */

    // luci di palco: seguono i bassi (v95.22: con uno sfondo scelto sono
    // attenuate — prima le luci predefinite passavano davanti e coprivano
    // lo sfondo, che sembrava ridisegnarsi «classico»)
    const sfNow = document.documentElement.getAttribute('data-sfondo') || 'classico';
    if (data) {
      const dim = window.PALCO_AUDIO_LEGGERO ? (sfNow === 'classico' ? 0.5 : 0) : (sfNow === 'classico' ? 1 : 0.35);
      let bass = 0; for (let i = 0; i < 12; i++) bass += data[i] || 0; bass /= 12 * 255;
      const cols = ['255,61,138', '34,211,238', '180,91,224', '255,209,102'];
      for (let i = 0; i < 4; i++) {
        const x = w * (0.18 + 0.22 * i), y = h * (0.25 + 0.12 * ((i % 2)));
        const r = (0.12 + 0.30 * bass) * h * (1 + i * 0.25);
        const rg = g.createRadialGradient(x, y, 0, x, y, r);
        rg.addColorStop(0, `rgba(${cols[i]},${(0.22 + 0.28 * bass) * dim})`);
        rg.addColorStop(1, `rgba(${cols[i]},0)`);
        g.fillStyle = rg; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
      }
    }

    if (data && mode === 'bars') {
      const bars = window.PALCO_DEBOLE ? 20 : (window.PALCO_AUDIO_LEGGERO ? 40 : 56), step = Math.max(1, Math.floor(data.length * 0.72 / bars));
      const bw = w / bars;
      const grad = g.createLinearGradient(0, h, 0, 0);
      const pal = { neon: ['#ff2d95', '#8b00ff', '#00e5ff'], sipario: ['#ff5a3c', '#c22e3c', '#ffb35c'], fari: ['#38bdf8', '#bae6fd', '#ffffff'], notte: ['#245bff', '#66c8ff', '#ffffff'], disco: ['#ffd166', '#ff2d95', '#00e5ff'] }[sfNow] || ['#ff3d8a', '#b45be0', '#22d3ee'];
      grad.addColorStop(0, pal[0]); grad.addColorStop(0.6, pal[1]); grad.addColorStop(1, pal[2]);
      g.fillStyle = grad;
      for (let i = 0; i < bars; i++) {
        let v = 0;
        for (let j = 0; j < step; j++) v = Math.max(v, data[i * step + j] || 0);
        const bh = Math.max(2, (v / 255) * h * (sfNow === 'classico' ? 0.92 : 0.34));
        g.globalAlpha = (sfNow === 'classico' ? 0.30 : 0.12) + (sfNow === 'classico' ? 0.25 : 0.16) * (v / 255);
        g.fillRect(i * bw + bw * 0.22, h - bh, bw * 0.56, bh);
      }
      g.globalAlpha = 1;
    } else if (data && mode === 'circle') {
      const cx = w / 2, cy = h / 2, base = Math.min(w, h) * 0.16;
      const bars = 72, step = Math.max(1, Math.floor(data.length * 0.7 / bars));
      g.lineCap = 'round';
      for (let i = 0; i < bars; i++) {
        let v = 0;
        for (let j = 0; j < step; j++) v = Math.max(v, data[i * step + j] || 0);
        const a = (i / bars) * Math.PI * 2 - Math.PI / 2;
        const len = base * (0.15 + 1.5 * (v / 255));
        g.strokeStyle = `hsla(${(i / bars) * 300 + 320}, 90%, 62%, ${0.35 + 0.55 * (v / 255)})`;
        g.lineWidth = Math.max(2, (Math.PI * 2 * base) / bars * 0.32);
        g.beginPath();
        g.moveTo(cx + Math.cos(a) * base, cy + Math.sin(a) * base);
        g.lineTo(cx + Math.cos(a) * (base + len), cy + Math.sin(a) * (base + len));
        g.stroke();
      }
      g.fillStyle = 'rgba(255,255,255,.06)';
      g.beginPath(); g.arc(cx, cy, base * 0.85, 0, Math.PI * 2); g.fill();
    } else if (data && mode === 'wave') {
      const an = S.vizAnalyser;
      if (!S.waveData || S.waveData.length !== an.fftSize) S.waveData = new Float32Array(an.fftSize);
      an.getFloatTimeDomainData(S.waveData);
      g.lineWidth = Math.max(2, h * 0.012);
      g.strokeStyle = '#22d3ee';
      g.shadowColor = 'rgba(34,211,238,.8)'; g.shadowBlur = 14;
      g.beginPath();
      const n = S.waveData.length;
      for (let i = 0; i < n; i++) {
        const x = (i / (n - 1)) * w;
        const y = h / 2 + S.waveData[i] * h * 0.42;
        i ? g.lineTo(x, y) : g.moveTo(x, y);
      }
      g.stroke();
      g.shadowBlur = 0;
      g.strokeStyle = 'rgba(255,61,138,.55)'; g.lineWidth = 1;
      g.beginPath(); g.moveTo(0, h / 2); g.lineTo(w, h / 2); g.stroke();
    }

    // effetti live
    if (fx === 'vhs') {
      g.fillStyle = 'rgba(0,0,0,.16)';
      for (let y = 0; y < h; y += 4) g.fillRect(0, y, w, 2);
      g.fillStyle = 'rgba(255,255,255,.05)'; g.fillRect(0, (h * 0.12) % h, w, 6);
    } else if (fx === 'night') {
      const vg = g.createRadialGradient(w / 2, h / 2, h * 0.2, w / 2, h / 2, h * 0.85);
      vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,.6)');
      g.fillStyle = vg; g.fillRect(0, 0, w, h);
    } else if (fx === 'neon') {
      g.fillStyle = 'rgba(255,61,138,.05)'; g.fillRect(0, 0, w, h);
    }

    // testo karaoke sul video registrato
    if (withText && S.song && S.song.lines && S.song.lines.length) {
      drawLyricsOnCanvas(g, w, h);
    }
    if ('filter' in g) { try { g.filter = 'none'; } catch (e) {} }
  }

  function drawLyricsOnCanvas(g, w, h) {
    const lines = S.song.lines;
    const idx = Math.max(0, Math.min(lines.length - 1, S.lyrIdx));
    const slots = [
      { l: idx > 0 ? lines[idx - 1] : null, size: h * 0.035, col: 'rgba(244,244,251,.45)', y: h * 0.68 },
      { l: lines[idx], size: h * 0.055, col: '#ffffff', y: h * 0.78 },
      { l: idx + 1 < lines.length ? lines[idx + 1] : null, size: h * 0.038, col: 'rgba(244,244,251,.5)', y: h * 0.88 },
    ];
    g.save();
    g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const s of slots) {
      if (!s.l) continue;
      g.font = `800 ${Math.round(s.size)}px system-ui, sans-serif`;
      g.shadowColor = 'rgba(0,0,0,.6)'; g.shadowBlur = 10;
      g.fillStyle = s.col;
      g.fillText(String(s.l.text || '').slice(0, 90), w / 2, s.y);
    }
    g.restore();
  }

  function updateViz(clear) {
    /* v95.31: in modalita' debole il palco si disegna SOLO su richiesta
       (partenza, cambio sfondo, resize): niente ridisegni periodici —
       erano il blocco da ~800ms che faceva tremolare l'audio. */
    if (window.PALCO_DEBOLE && !clear) return;
    const c = $('viz');
    if (!c || !c.width) return;
    const mode = S.live.mode || 'bars';
    const fx = S.live.fx || 'none';
    drawStage(c, mode, fx, false, clear);
    const rc = $('rec-canvas');
    if (rc && rc.width && S.live.rec) drawStage(rc, mode, fx, true, clear, true);   /* v95.18: niente canvas di registrazione se non sta registrando */
  }

  /* ---------------- punteggio ---------------- */
  function resetScore() {
    S.score = {
      score: 0, hitTime: 0, sungTime: 0, combo: 0, maxCombo: 0,
      lastTick: 0, perNote: [],
    };
    if (S.song && S.song.pitch) S.score.perNote = S.song.pitch.map(() => ({ hit: 0, tot: 0 }));
    S.score.scoreA = 0; S.score.scoreB = 0; S.score.timeA = 0; S.score.timeB = 0;
    /* report performance: ricomincia da capo */
    S._reportFatto = false;
    if (window.REPORT) window.REPORT.inizia();
    /* presentatore: presenta cantante e canzone */
    if (window.PRESENTATORE) {
      const nome = (S.song && (S.song.persona || S.song.artist)) || '';
      const titolo = (S.song && S.song.title) || '';
      window.PRESENTATORE.presenta({ nome, titolo });
    }
    setCents(null);
    $('pw-target').textContent = '—';
    $('pw-yours').textContent = '—';
    $('pw-score').textContent = '0';
    $('pw-combo').textContent = '0';
    $('pw-acc').textContent = '—';
    const fb = $('sing-feedback');
    fb.textContent = ''; fb.className = 'sing-feedback';
  }

  /* squadra del verso corrente (duetto): è quella assegnata a inizio brano
     da assegnaDuetti() (le strofe si alternano, i ritornelli sono «insieme»).
     Prima si usava l'indice della riga: una strofa veniva spezzata a metà
     tra le due voci. */
  /* riga cantata insieme (ritornello in duetto): la cantano entrambi */
  function rigaInsieme(idx, t) {
    const lines = S.song && S.song.lines;
    if (!lines || idx < 0 || !lines[idx]) return false;
    const l = lines[idx];
    return !!(l.together && (insiemeAutomatico() || !l.auto));
  }

  function duettoTeamAt(t) {
    const S2 = S;
    if (!S2.song || !S2.song.lines || !$('ctl-duetto').checked) return null;
    let idx = lineIndexAt(t - S2.offsetMs / 1000);
    if (idx < 0) return null;
    const l = S2.song.lines[idx];
    if (l && l.team) return l.team;
    return idx % 2 === 0 ? 'A' : 'B';
  }

  function noteAt(t) {
    const p = S.song && S.song.pitch;
    if (!p || !p.length) return null;
    let lo = 0, hi = p.length - 1, ans = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (p[mid].s <= t) { ans = mid; lo = mid + 1; } else hi = mid - 1;
    }
    if (ans < 0) return null;
    const n = p[ans];
    return (t >= n.s && t < n.e) ? n : null;
  }

  function scoreTick(t) {
    const sc = S.score;
    if (!sc) return;
    const fb = $('sing-feedback');
    if (!S.mic.on || !$('ctl-score').checked) {
      fb.className = 'sing-feedback';
      return;
    }
    const now = performance.now();
    if (now - sc.lastTick < 50) return;
    const dt = sc.lastTick ? (now - sc.lastTick) / 1000 : 0.05;
    sc.lastTick = now;

    const det = S.mic.det.read();
    const note = noteAt(t);
    let diff = null;
    if (det && det.freq && note) {
      diff = (Pitch.freqToMidi(det.freq) - note.midi) * 100;
      sc.sungTime += dt;
      const idx = S.song.pitch.indexOf(note);
      const ad = Math.abs(diff);
      if (ad <= 55) {
        sc.hitTime += dt;
        sc.combo++;
        sc.maxCombo = Math.max(sc.maxCombo, sc.combo);
        const pts = Math.round(10 + 20 * (1 - ad / 55));
        sc.score += pts;
        const team = duettoTeamAt(t);
        if (team) {
          const idxRiga = lineIndexAt(t - S.offsetMs / 1000);
          if (rigaInsieme(idxRiga, t)) {
            /* ritornello cantato insieme: i punti vanno a entrambi */
            ['A', 'B'].forEach(sq => {
              sc['score' + sq] = (sc['score' + sq] || 0) + pts;
              sc['time' + sq] = (sc['time' + sq] || 0) + dt;
            });
          } else {
            sc['score' + team] = (sc['score' + team] || 0) + pts;
            sc['time' + team] = (sc['time' + team] || 0) + dt;
          }
        }
        if (sc.perNote[idx]) { sc.perNote[idx].hit += dt; sc.perNote[idx].tot += dt; }
      } else {
        sc.combo = 0;
        if (sc.perNote[idx]) sc.perNote[idx].tot += dt;
      }
    } else if (!det || !det.freq) {
      sc.combo = 0;
    }

    $('pw-target').textContent = note ? Pitch.midiToName(note.midi) : '—';
    $('pw-yours').textContent = det && det.freq ? Pitch.midiToName(Pitch.freqToMidi(det.freq)) : '—';
    $('pw-score').textContent = sc.score;
    $('pw-combo').textContent = sc.combo;
    $('pw-acc').textContent = sc.sungTime > 0.25 ? Math.round(100 * sc.hitTime / sc.sungTime) + '%' : '—';
    setCents(diff);

    if (diff == null) fb.className = 'sing-feedback';
    else if (Math.abs(diff) <= 25) { fb.textContent = 'Perfetto!'; fb.className = 'sing-feedback show good'; }
    else if (Math.abs(diff) <= 55) { fb.textContent = 'Bene'; fb.className = 'sing-feedback show ok'; }
    else { fb.textContent = 'Cerca il tono'; fb.className = 'sing-feedback show bad'; }
  }

  function setCents(diff) {
    const el = $('cents-needle');
    if (diff == null) { el.style.left = '50%'; el.style.opacity = 0.35; return; }
    el.style.opacity = 1;
    el.style.left = (50 + Math.max(-100, Math.min(100, diff)) * 0.5) + '%';
  }

  function onSongEnd() {
    if (S.sync && S.sync.tapMode) { finishTap(); return; }
    if (!S.song) return;
    pauseVideo();
    S.playing = false;
    cancelAnimationFrame(S.raf);
    updatePlayUI();
    updateViz(true);
    const sc = S.score;
    if (S.mic.on && sc && S.song && S.song.pitch && sc.sungTime > 0.3) {
      const acc = sc.hitTime / sc.sungTime;
      const stars = acc >= 0.9 ? 3 : acc >= 0.7 ? 2 : acc >= 0.45 ? 1 : 0;
      let centered = 0;
      sc.perNote.forEach(p => { if (p.tot > 0.12 && p.hit / p.tot > 0.5) centered++; });
      showResults({
        acc, stars, centered,
        total: sc.notesTotal || S.song.pitch.length,
        score: sc.score, combo: sc.maxCombo,
      });
      /* se c'è una stanza online aperta, i punti del brano entrano nella
         sfida: alla squadra in cui sei schierato o a te, se è tutti contro
         tutti. In 1 contro 1 vale lo stesso, per il tuo canto. */
      try {
        if (window.ONLINE && window.ONLINE.stato && window.ONLINE.stato.stanza && window.ONLINE.inviaMioPunteggio) {
          window.ONLINE.inviaMioPunteggio(sc.score);
        }
      } catch (e) { /* noop */ }
    } else {
      if (window.DJFX) window.DJFX.fineCanzone();
      if ((window.EXTRA && window.EXTRA.PRES.on) || (window.PRESENTATORE && window.PRESENTATORE.acceso)) {
        window.EXTRA.presShow(window.EXTRA._internals.presFrase('fine', ''), 'fine');
      }
      toast('Fine del brano — grazie per aver cantato! ', 3200);
    }
  }

  /* ---------------- duetto a squadre ----------------
     Le righe si assegnano in sequenza al cantante A o B; i punti sono
     contati per chi canta quella riga. Se non c'è microfono/pitch il
     risultato resta vuoto e si mostra solo il riparto dei versi. */
  /* Firma melodica di un intervallo di righe: la sequenza delle note del
     canto (canale della melodia) fra l'inizio della prima riga e l'inizio
     della riga dopo l'ultima, ridotta a «intervalli» in semitoni. Serve a
     riconoscere il ritornello anche quando il testo cambia (nel karaoke
     capita spesso: stesso giro musicale, parole diverse). */
  function firmaMelodia(lines, da, a) {
    const p = S.song && S.song.pitch;
    if (!p || !p.length || da < 0 || a < da) return '';
    const t0 = lines[da].time;
    const t1 = (a + 1 < lines.length) ? lines[a + 1].time : (t0 + 12);
    if (!(t1 > t0)) return '';
    let lo = 0, hi = p.length - 1, k = 0;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (p[m].s < t0) { k = m + 1; lo = m + 1; } else hi = m - 1; }
    const note = [];
    for (let i = k; i < p.length && p[i].s < t1; i++) note.push(p[i].midi);
    if (note.length < 4) return '';
    /* intervalli fra note vicine: indipendenti dalla tonalità e dal tempo */
    const out = [];
    for (let i = 1; i < note.length; i++) {
      const d = note[i] - note[i - 1];
      if (d !== 0) out.push((d > 0 ? '+' : '-') + Math.abs(d));
    }
    return out.join(',');
  }

  function assegnaDuetti() {
    const lines = S.song && S.song.lines;
    if (!lines || !lines.length) return;
    /* «Insieme» automatico: quando una strofa si ripete (ritornello), in
       duetto la cantano entrambi. Si riconosce in DUE modi:
       1) il testo si ripete (righe identiche, normalizzate);
       2) la MELODIA si ripete (stesso giro di note, anche con parole
          diverse: è il caso più comune nei karaoke).
       Il tasto «Insieme» resta l'override manuale. */
    /* normalizzazione: minuscole, via gli accenti (oblò = oblo, pò = po',
       così le ripetizioni scritte in modo diverso si riconoscono) */
    const norm = s => String(s || '').toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]/g, '');
    const n = lines.length;
    const seq = lines.map(l => norm(l.text));
    const auto = new Array(n).fill(false);
    /* 1) singole righe che si ripetono (es. ritornello di una riga sola) */
    const visteSingole = {};
    seq.forEach((k, i) => {
      if (k.length < 12) return;
      if (visteSingole[k] != null) { auto[i] = true; auto[visteSingole[k]] = true; }
      else visteSingole[k] = i;
    });
    /* 1b) ritornelli di più righe (stesso testo) */
    for (let len = 4; len >= 2; len--) {
      const viste = new Map();
      for (let i = 0; i + len <= n; i++) {
        let tot = 0;
        for (let k = i; k < i + len; k++) tot += seq[k].length;
        if (tot < 16) continue;
        const chiave = seq.slice(i, i + len).join('\u0001');
        if (viste.has(chiave)) {
          for (let k = i; k < i + len; k++) auto[k] = true;
          const j = viste.get(chiave);
          for (let k = j; k < j + len; k++) auto[k] = true;
        } else viste.set(chiave, i);
      }
    }
    /* 2) ritornelli riconosciuti dalla melodia: blocchi di righe con la
       stessa firma (almeno 2 righe, almeno 8 note, e separati fra loro) */
    try {
      const firme = new Map();
      for (let len = 4; len >= 2; len--) {
        for (let i = 0; i + len <= n; i++) {
          const f = firmaMelodia(lines, i, i + len - 1);
          if (!f || f.split(',').length < 8) continue;
          if (firme.has(f)) {
            const occ = firme.get(f);
            const j = occ[occ.length - 1];
            if (i >= j + len || i + len <= j) {        // occorrenze distinte
              occ.push(i);
              if (occ.length >= 2) {
                for (const o of occ) for (let k = o; k < o + len; k++) auto[k] = true;
              }
            }
          } else firme.set(f, [i]);
        }
      }
    } catch (e) { /* la melodia è un di più: se manca si va avanti col testo */ }
    /* blocchi di righe non ripetute = strofe */
    const blocchi = [];
    let cur = null;
    for (let i = 0; i < n; i++) {
      if (auto[i]) { if (cur) { blocchi.push(cur); cur = null; } }
      else { if (!cur) cur = []; cur.push(i); }
    }
    if (cur) blocchi.push(cur);
    /* una strofa ha almeno 3 righe: i blocchi più corti sono parte del
       ritornello (versetti, «oh oh», ponti) */
    blocchi.forEach(b => { if (b.length < 3) b.forEach(i => { auto[i] = true; }); });
    lines.forEach((l, i) => { l.auto = auto[i]; if (l.together == null) l.together = l.auto; });
    let team = 'A', strofe = 0;
    for (const b of blocchi) {
      if (b.length < 3) continue;
      if (strofe > 0) team = (team === 'A') ? 'B' : 'A';
      strofe++;
      b.forEach(i => { lines[i].team = team; });
    }
    lines.forEach(l => { if (l.team == null) l.team = ''; });
    if (strofe === 0) lines.forEach(l => { if (!l.auto) l.team = ''; });
    /* Se il file dichiara due voci (es. tracce «CANTO» e «CANTO 2»), le
       strofe vanno in ordine: prima voce A, poi B, poi di nuovo A. */
    if (strofe >= 2 && S.song && S.song.parsed && S.song.parsed.trackNames && S.song.parsed.trackNames.length) {
      const nomi = S.song.parsed.trackNames.map(x => String(x || '').toLowerCase());
      const cantanti = nomi.filter(x => /canto|voce|vocal|singer|lead|duet|male|female|masch|femmin|tenor|bariton|bass|sopran/i.test(x));
      if (cantanti.length >= 2) {
        const primi = lines.filter(l => !l.auto);
        const meta = Math.ceil(primi.length / 2);
        primi.forEach((l, i) => { l.team = (i < meta) ? 'A' : 'B'; });
      }
    }
    const b = $('duetto-badge');
    if (b && $('ctl-duetto') && $('ctl-duetto').checked) {
      b.hidden = false;
      /* i nomi veri dei cantanti, se il conduttore li ha impostati */
      const ca = (S.cantanti && S.cantanti.a) || 'A';
      const cb = (S.cantanti && S.cantanti.b) || 'B';
      const ea = b.querySelector('.duetto-a');
      const eb = b.querySelector('.duetto-b');
      if (ea) ea.textContent = ca;
      if (eb) eb.textContent = cb;
    }
  }

  function showResults(r) {
    $('res-stars').innerHTML =
      '★'.repeat(r.stars) + `<span class="off">${'★'.repeat(3 - r.stars)}</span>`;
    $('res-acc').textContent = Math.round(r.acc * 100) + '%';
    $('res-score').textContent = r.score;
    $('res-combo').textContent = r.combo + '×';
    $('res-notes').textContent = `${r.centered} / ${r.total}`;
    const duetto = $('ctl-duetto') && $('ctl-duetto').checked;
    const grid = $('res-duetto-grid');
    if (grid) grid.hidden = !duetto;
    if (duetto) {
      const a = sc.scoreA || 0, b = sc.scoreB || 0;
      $('res-a').textContent = a;
      $('res-b').textContent = b;
      $('res-winner').textContent = a === b ? 'Pareggio' : (a > b ? 'Cantante A' : 'Cantante B');
    }
    // condivisione video e prossimo brano in coda
    const btnShare = $('btn-share-video');
    if (btnShare) btnShare.hidden = false;
    const btnNext = $('btn-next-song');
    if (btnNext) {
      const coda = window.EXTRA && window.EXTRA.SERATA ? window.EXTRA.SERATA.coda : [];
      btnNext.hidden = !coda.length;
      btnNext.textContent = coda.length ? 'Prossimo della coda (' + coda.length + ')' : 'Prossimo';
    }
    // presentatore: ringrazia alla fine
    if (window.DJFX) window.DJFX.fineCanzone();
    if ((window.EXTRA && window.EXTRA.PRES.on) || (window.PRESENTATORE && window.PRESENTATORE.acceso))
      window.EXTRA.presShow(window.EXTRA._internals.presFrase('fine', ''), 'fine');
    $('modal-results').classList.add('show');
  }

  /* ---------------- microfono ---------------- */
  function updateMicButtons() {
    const label = S.mic.on ? 'Microfono attivo ✕' : 'Microfono';
    const set = (id) => { const b = $(id); if (!b) return;
      const sp = b.querySelector('.lbl'); if (sp) sp.textContent = label; else b.textContent = label; };
    set('btn-mic'); set('btn-mic-home');
  }

  async function toggleMic() {
    if (S.mic.on) { stopMic(); return; }
    try {
      ensureCtx();
      const det = new Pitch.Detector(S.ctx);
      // con le cuffie niente filtri del browser (qualità migliore); con gli
      // altoparlanti servono anti-eco/anti-fruscio ed esclusivamente così
      const src = await det.start({
        echoCancellation: !S.cuffie,
        noiseSuppression: !S.cuffie,
        autoGainControl: !S.cuffie,
        deviceId: S.micDevice || ''
      });
      S.mic.det = det;
      S.mic.on = true;
      // catena pulita: highpass 85 Hz -> noise gate -> compressore -> volume
      // -> monitor. Il gate taglia il rumore di fondo quando non canti.
      const chain = (window.MicFX && new MicFX.Chain(S.ctx, src, S.master)) || null;
      S.mic.chain = chain;
      if (chain) {
        chain.setThreshold(S.gate.threshold);
        chain.setMicVolume(S.micVol);
        chain.setMonitor(S.micMonitor);
        chain.applyPreset(S.fx.preset);
      }
      updateMicButtons();
      toast('Microfono attivo — punteggio live e rumore di fondo tagliato', 3200);
    } catch (e) {
      toast('Microfono non disponibile: ' + (e && e.message ? e.message : e), 3500);
    }
  }

  function stopMic() {
    if (S.mic.chain) { try { S.mic.chain.dispose(); } catch (e) { /* noop */ } }
    if (S.mic.det) S.mic.det.stop();
    S.mic = { det: null, on: false, monitor: null, echo: null, chain: null };
    updateMicButtons();
  }

  /* ---------------- riduzione voce (mid/side) ---------------- */
  function midBuffer(src) {
    const n = src.length, sr = src.sampleRate;
    const out = S.ctx.createBuffer(2, n, sr);
    const L = src.getChannelData(0), R = src.numberOfChannels > 1 ? src.getChannelData(1) : L;
    const oL = out.getChannelData(0), oR = out.getChannelData(1);
    for (let i = 0; i < n; i++) { const m = (L[i] + R[i]) * 0.5; oL[i] = m; oR[i] = m; }
    return out;
  }

  function sideBuffer(src) {
    const n = src.length, sr = src.sampleRate;
    const out = S.ctx.createBuffer(2, n, sr);
    const L = src.getChannelData(0), R = src.getChannelData(1);
    const oL = out.getChannelData(0), oR = out.getChannelData(1);
    for (let i = 0; i < n; i++) { const s = (L[i] - R[i]) * 0.5; oL[i] = s; oR[i] = -s; }
    return out;
  }

  function getVoiceBuffer(mode) {
    const s = S.song;
    if (!s) return null;
    if (mode === 'orig') return s.bufferOriginal;
    if (S.voiceBuffers[mode]) return S.voiceBuffers[mode];
    const src = s.bufferOriginal;
    if (!src) { toast('Non applicabile ai file MIDI.'); return null; }
    if (mode === 'acap') {
      S.voiceBuffers[mode] = src.numberOfChannels > 1 ? midBuffer(src) : src;
    } else if (mode === 'karaoke') {
      if (src.numberOfChannels < 2) {
        toast('Brano mono: la voce non può essere rimossa (serve stereo).');
        return null;
      }
      S.voiceBuffers[mode] = sideBuffer(src);
    }
    return S.voiceBuffers[mode] || null;
  }

  function setVoiceMode(mode) {
    const s = S.song;
    if (!s || mode === S.voiceMode) return;
    const buf = getVoiceBuffer(mode);
    if (!buf) { $('voice-orig').checked = true; return; }
    const t = S.player.currentTime();
    const wasPlaying = S.playing;
    cancelAnimationFrame(S.raf);
    S.player.load(buf);
    s.buffer = buf;
    S.voiceMode = mode;
    S.player.seek(t);
    if (wasPlaying) { S.player.play(t); S.raf = requestAnimationFrame(loop); }
    updateNowPlaying();
    toast(mode === 'karaoke' ? 'Versione karaoke: voce ridotta'
        : mode === 'acap' ? 'Acappella: solo voce' : 'Audio originale');
  }

  /* ---------------- auto-karaoke lab ---------------- */
  function stopSyncPlayback() {
    const s = S.sync;
    if (!s) return;
    if (s.playing || s.tapMode) {
      cancelAnimationFrame(s.raf);
      s.raf = 0;
      s.playing = false;
      s.tapMode = false;
      if (S.player) S.player.stop();
      $('sync-tap-panel').hidden = true;
    }
  }

  function openSync() {
    ensureCtx();
    showScreen('sync');
  }

  async function syncPickAudio(file) {
    ensureCtx();
    toast('Decodifica brano…');
    const ab = await file.arrayBuffer();
    const buf = await S.ctx.decodeAudioData(ab);
    const s = S.sync;
    s.buffer = buf;
    s.name = file.name.replace(/\.[^.]+$/, '');
    // euristica "Artista - Titolo.mp3"
    let artista = '', titolo = s.name;
    if (s.name.includes(' - ')) {
      const parts = s.name.split(' - ');
      artista = parts.shift().trim();
      titolo = parts.join(' - ').trim();
    }
    $('sync-artist').value = artista;
    $('sync-title').value = titolo;
    s.analysis = null; s.result = null; s.lrcText = ''; s.taps = [];
    $('sync-audio-name').textContent = file.name;
    $('sync-audio-name').classList.remove('missing');
    $('sync-lrc').textContent = 'Il testo .lrc generato apparirà qui.';
    $('sync-result').innerHTML = '';
    $('sync-use').disabled = true;
    $('sync-download').disabled = true;
    runAnalysis();
  }

  function runAnalysis() {
    const s = S.sync;
    if (!s.buffer) return Promise.resolve(null);
    $('sync-analysis').textContent = 'Analisi in corso…';
    return new Promise(res => setTimeout(() => {
      try {
        s.analysis = Sync.analyze(s.buffer);
        const { segments, onsets, duration } = s.analysis;
        $('sync-analysis').innerHTML =
          `Durata <b>${fmtTime(duration)}</b> · <b>${segments.length}</b> segmenti vocali · <b>${onsets.length}</b> onsets rilevati`;
        res(s.analysis);
      } catch (e) {
        $('sync-analysis').textContent = 'Errore analisi: ' + (e.message || e);
        res(null);
      }
    }, 40));
  }

  async function syncAuto() {
    const s = S.sync;
    if (!s.buffer) { toast('Carica prima un brano audio.'); return; }
    const lines = $('sync-lyrics').value.split(/\r?\n/);
    if (!lines.some(l => l.trim())) { toast('Incolla prima il testo della canzone.'); return; }
    if (!s.analysis) await runAnalysis();
    if (!s.analysis) return;
    s.lines = lines;
    s.result = Sync.align(lines, s.analysis);
    showSyncResult();
    const q = s.result.quality === 'alta' ? ' · sincronia ottima'
      : s.result.quality === 'media' ? ' · sincronia buona'
      : ' · sincronia approssimativa: valuta il tap guidato';
    toast(`${s.result.length} righe allineate automaticamente` + q, 4200);
  }

  function startTap() {
    const s = S.sync;
    if (!s.buffer) { toast('Carica prima un brano audio.'); return; }
    const lines = $('sync-lyrics').value.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    if (!lines.length) { toast('Incolla prima il testo della canzone.'); return; }
    s.lines = lines;
    s.taps = [];
    s.tapMode = true;
    S.player.load(s.buffer);
    S.player.play(0);
    s.playing = true;
    $('sync-tap-panel').hidden = false;
    $('sync-tap-status').innerHTML =
      `Premi <b>TAP</b> all'inizio della riga:<br><b>1/${lines.length} — ${escapeHtml(lines[0])}</b>`;
  }

  function tapNow() {
    const s = S.sync;
    if (!s.tapMode) return;
    s.taps.push(S.player.currentTime());
    const n = s.taps.length;
    if (n >= s.lines.length) { finishTap(); return; }
    $('sync-tap-status').innerHTML =
      `Tap ${n} a <b>${fmtTime(s.taps[n - 1])}</b> · prossima: <b>${n + 1}/${s.lines.length} — ${escapeHtml(s.lines[n])}</b>`;
  }

  function undoTap() {
    const s = S.sync;
    if (!s.tapMode || !s.taps.length) return;
    s.taps.pop();
    $('sync-tap-status').innerHTML =
      `↩ Tap annullato · prossima riga <b>${s.taps.length + 1}/${s.lines.length}</b>`;
  }

  function finishTap() {
    const s = S.sync;
    if (!s.tapMode) return;
    s.tapMode = false;
    cancelAnimationFrame(s.raf); s.raf = 0;
    s.playing = false;
    if (S.player) S.player.stop();
    $('sync-tap-panel').hidden = true;
    if (!s.taps.length) { toast('Nessun tap registrato.'); return; }
    if (s.taps.length < s.lines.length) {
      toast(`Solo ${s.taps.length} tap su ${s.lines.length} righe: la coda è stata distribuita.`, 3500);
    }
    if (s.taps.length > s.lines.length) toast('Tap in eccesso ignorati.', 2500);
    s.result = Sync.fromTaps(s.lines, s.taps, s.buffer.duration);
    showSyncResult();
  }

  function showSyncResult() {
    const s = S.sync;
    if (!s.result) return;
    const lrc = LRC.build(s.result, { title: s.name || 'Karaoke', artist: 'Auto-Karaoke Lab' });
    s.lrcText = lrc;
    const q = s.result.quality === 'alta' ? 'ottima'
      : s.result.quality === 'media' ? 'buona'
      : 'approssimativa — prova il tap guidato';
    $('sync-result').innerHTML =
      `<b>${s.result.length}</b> righe allineate parola per parola · sincronia ${q}`;
    $('sync-lrc').textContent = lrc;
    $('sync-use').disabled = false;
    $('sync-download').disabled = false;
    $('sync-download-kar').disabled = false;
  }

  async function useSyncResult() {
    const s = S.sync;
    if (!s.result) return;
    clearVideo();
    await startSong({
      title: $('sync-title').value.trim() || s.name || 'Karaoke',
      artist: $('sync-artist').value.trim() || 'Auto-Karaoke Lab',
      buffer: s.buffer,
      lines: s.result,
      pitch: null,
      lrcText: s.lrcText,
    });
  }

  function downloadSyncLrc() {
    const s = S.sync;
    if (!s.lrcText) return;
    const blob = new Blob([s.lrcText], { type: 'text/plain;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = (s.name || 'karaoke').replace(/[^\w\dàèéìòù -]+/gi, '_') + '.lrc';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  /* ---------------- export .kar (MIDI karaoke) ---------------- */
  function exportKarBytes(title, artist, lines, pitch) {
    return MIDI.buildKar({
      title: title || 'Karaoke',
      artist: artist || '',
      language: 'Italian',
      lines: lines || [],
      pitch: pitch || null,
      bpm: 120,
    });
  }

  function scaricaBlob(data, nome, tipo) {
    const t = tipo || '';
    const ext = t.indexOf('image/png') >= 0 ? 'png'
      : t.indexOf('image/jpeg') >= 0 ? 'jpg'
      : t.indexOf('video/mp4') >= 0 ? 'mp4'
      : t.indexOf('video/webm') >= 0 ? 'webm'
      : t.indexOf('audio/midi') >= 0 ? 'kar'
      : t.indexOf('application/octet-stream') >= 0 ? 'kar'
      : t.indexOf('text/') >= 0 ? 'txt' : 'bin';
    const blob = new Blob([data], { type: tipo });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = nome.replace(/[^\w\dàèéìòù -]+/gi, '_') + '.' + ext;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  function exportKar() {
    if (!S.song) return;
    scaricaBlob(exportKarBytes(S.song.title, S.song.artist, S.song.lines, S.song.pitch),
      S.song.title || 'karaoke', 'audio/midi');
    toast('File .kar esportato');
  }

  function exportKarLab() {
    const s = S.sync;
    if (!s.result) return;
    scaricaBlob(exportKarBytes($('sync-title').value.trim() || s.name, $('sync-artist').value.trim(), s.result, null),
      $('sync-title').value.trim() || s.name || 'karaoke', 'audio/midi');
    toast('File .kar esportato ');
  }

  /* ---------------- download testo da internet ---------------- */
  function pulisciTesto(t) {
    return String(t).split(/\r?\n/)
      .map(l => l.trim())
      .filter(l => l.length)
      .filter(l => !/^\[.*\]$/.test(l))                       // [Ritornello], [Strofa]…
      .filter(l => !/^(parole|testo|lyrics|traduzione)\s+(di|by)\b/i.test(l))
      .filter(l => !/you might also like/i.test(l))
      .join('\n');
  }

  /* Il testo da rete porta spesso righe di servizio (titolo - artista,
     "Written by…", "Lyrics by…", "Traduzione di…"): vanno tolte, altrimenti
     l'allineamento le confonde con il testo della canzone. */
  function pulisciTestoWeb(t, title, artist) {
    const nt = MIDI.normAllineamento ? MIDI.normAllineamento(title) : '';
    const na = MIDI.normAllineamento ? MIDI.normAllineamento(artist) : '';
    return String(t).split(/\r?\n/)
      .map(l => l.trim())
      .filter(l => l.length > 1)
      .filter(l => !/^\[.*\]$/.test(l))
      .filter(l => !/^(written|lyrics|testo|parole|traduzione|by|artist|album|prod|credit|logo|www\.|https?:)/i.test(l))
      .filter(l => !/you might also like|escuchalas|suicide|genius|lyricfind/i.test(l))
      .filter(l => {
        if (!nt || l.length > 64) return true;
        const nl = MIDI.normAllineamento ? MIDI.normAllineamento(l) : l.toLowerCase();
        if (nl.length < 3) return true;
        const titolo = nl.includes(nt) && nt.length >= 4;
        const artista = na && na.length >= 4 && nl.includes(na);
        /* "Titolo - Artista" / "Titolo - Artista (prod…)" è una riga di testa */
        return !(titolo && (artista || /[-–—:]/.test(l)));
      })
      .join('\n');
  }

  /* Testo della canzone da rete, con cache locale: la prima volta scatta
     (rete), poi resta disponibile anche offline. */
  async function caricaTestoWeb(artist, title, slug) {
    const key = 'palco-testo:' + (slug || ((artist || '') + '|' + (title || '')));
    try {
      const gia = localStorage.getItem(key);
      if (gia != null) return gia ? gia : null;               // "" = già provato, assente
    } catch (e) { /* noop */ }
    let testo = null;
    try {
      /* il testo da rete non deve mai fare attendere il brano: 7 secondi
         e poi si va avanti con il testo del file */
      const pulito = await Promise.race([
        fetchLyrics(artist, title),
        new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 8000)),
      ]);
      testo = pulisciTestoWeb(pulito, title, artist) || null;
      if (testo && testo.split('\n').length < 3) testo = null;
    } catch (e) { testo = null; }
    try { localStorage.setItem(key, testo || ''); } catch (e) { /* noop */ }
    return testo;
  }

  async function fetchJson(url) {
    const r = await fetch(url, { mode: 'cors', cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  }

  /* Scarica il testo (lyrics.ovh + proxy di riserva). Ritorna il testo pulito. */
  async function fetchLyrics(artist, title) {
    const urlLyrics = (a, t) => 'https://api.lyrics.ovh/v1/' + encodeURIComponent(a) + '/' + encodeURIComponent(t);
    const tentativi = [];
    if (artist) tentativi.push(() => fetchJson(urlLyrics(artist, title)));
    // senza artista: prova a indovinare con l'endpoint "suggest"
    if (!artist) {
      tentativi.push(async () => {
        const j = await fetchJson('https://api.lyrics.ovh/suggest/' + encodeURIComponent(title));
        const hit = j && j.data && j.data.find(x => x.title && x.artist && x.artist.name);
        if (!hit) throw new Error('nessun suggerimento');
        return fetchJson(urlLyrics(hit.artist.name, hit.title));
      });
    }
    // proxy di riserva (se la diretta dovesse essere bloccata)
    tentativi.push(() => fetchJson('https://api.allorigins.win/raw?url=' + encodeURIComponent(urlLyrics(artist || title, title))));
    tentativi.push(() => fetchJson('https://api.codetabs.com/v1/proxy?quest=' + encodeURIComponent(urlLyrics(artist || title, title))));

    let lastErr = null;
    for (const t of tentativi) {
      try {
        const j = await t();
        if (j && typeof j.lyrics === 'string' && j.lyrics.trim()) {
          const pulito = pulisciTesto(j.lyrics);
          if (pulito) return pulito;
        }
      } catch (e) { lastErr = e; }
    }
    throw lastErr || new Error('testo non trovato');
  }

  async function scaricaTesto() {
    const artist = $('sync-artist').value.trim();
    const title = $('sync-title').value.trim();
    if (!title) { toast('Inserisci almeno il titolo della canzone.'); return; }
    const btn = $('sync-fetch');
    btn.disabled = true;
    const label = btn.textContent;
    btn.textContent = 'Ricerca in corso…';
    try {
      const pulito = await fetchLyrics(artist, title);
      $('sync-lyrics').value = pulito;
      btn.disabled = false;
      btn.textContent = label;
      toast('Testo scaricato: ' + pulito.split('\n').length + ' righe', 3200);
      if (S.sync.buffer && S.sync.analysis) await syncAuto();
    } catch (e) {
      btn.disabled = false;
      btn.textContent = label;
      toast('Testo non trovato in rete: controlla artista/titolo o incolla il testo.', 4200);
    }
  }

  /* ---------------- catalogo 1.000 brani ---------------- */
  const CATALOG_SOURCES = [
    'data/catalogo.json',
  ];

  async function loadCatalog() {
    const c = S.catalog;
    if (c.loaded) return c.items;
    $('catalog-status').textContent = 'Caricamento catalogo…';
    let lastErr = null;
    for (const url of CATALOG_SOURCES) {
      try {
        const r = await fetch(url, { cache: 'no-store' });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const items = await r.json();
        if (!Array.isArray(items)) throw new Error('catalogo non valido');
        /* le voci "mie" (cartelle collegate) non devono mai sparire (v77) */
        const preesistenti = (c.items || []).filter(x => x && x.mie);
        c.items = items.concat(preesistenti.filter(x => !items.some(y => y.slug === x.slug)));
        // catalogo extra (basi MIDI varie: religiose, bambini, natalizie…)
        try {
          const r2 = await fetch('data/catalogo-extra.json', { cache: 'no-store' });
          if (r2.ok) {
            const extra = await r2.json();
            if (Array.isArray(extra) && extra.length) c.items = c.items.concat(extra);
          }
        } catch (e) { /* extra assente */ }
        // titoli recuperati da Google Drive (catalogo ITA): solo quelli nuovi,
        // quelli già presenti vengono accoppiati alla base tramite lo slug
        try {
          const r3 = await fetch('data/catalogo-drive.json', { cache: 'no-store' });
          if (r3.ok) {
            const dr = await r3.json();
            if (Array.isArray(dr) && dr.length) {
              const have = new Set(c.items.map(x => x.slug));
              c.items = c.items.concat(dr.filter(x => x && x.slug && !x.m && !have.has(x.slug)));
            }
          }
        } catch (e) { /* drive assente */ }
        c.loaded = true;
        if (!c.items.length) {
          const st = $('catalog-status');
          if (st) st.textContent = 'Nessun brano: collega le tue basi (.mid .kar).';
        }
        const ita = c.items.filter(x => x.l === 'ita').length;
        const extra = c.items.filter(x => x.l === 'extra').length;
        const mieN = c.items.filter(x => x.mie).length;
        $('catalog-count').textContent = `${c.items.length} brani · ${ita} italiani + ${c.items.length - ita - extra - mieN} internazionali + ${extra} extra` + (mieN ? ` + ${mieN} tue basi` : '');
        await loadBasi();
        const nBasi = (c.basi || []).length;
        $('catalog-status').textContent = `Catalogo pronto: ${c.items.length} brani · ${nBasi} basi MIDI verificate.`;
        return c.items;
      } catch (e) { lastErr = e; }
    }
    $('catalog-status').textContent = 'Catalogo non disponibile (' + (lastErr && lastErr.message ? lastErr.message : lastErr) + ').';
    return [];
  }

  /* ---------------- modale «Chi sale sul palco?» ---------------- */
  const CANTA = { song: null, mode: 'solo' };

  function segnaChip(id, nome) {
    document.querySelectorAll('#' + id + ' .chip-btn').forEach(b => {
      b.classList.toggle('on', b.dataset.nome === nome);
    });
  }

  /* evidenzia il filtro rapido che corrisponde alle scelte del catalogo */
  function segnaFiltri() {
    const c = S.catalog;
    let attivo = 'tutti';
    if (!c.showAll) attivo = 'base';
    else if (c.lang !== 'all') attivo = c.lang;
    document.querySelectorAll('#catalog-filters .chip-btn').forEach(b => {
      b.classList.toggle('on', b.dataset.f === attivo);
    });
  }

  /* Apre la scelta del cantante prima di far partire il brano. */
  function apriCanta(song) {
    if (!song) return;
    CANTA.song = song;
    CANTA.mode = 'solo';
    $('canta-title').textContent = song.t || song.title || '';
    $('canta-artist').textContent = song.a || song.artist || '';
    const haBase = !!(S.catalog.basiSet && S.catalog.basiSet.has(song.slug));
    $('btn-canta-start').style.display = haBase ? '' : 'none';
    $('btn-canta-coda').style.display = haBase ? '' : 'none';
    $('canta-hint').textContent = haBase
      ? 'In duetto le righe si alternano tra i due cantanti, con punteggi separati.'
      : 'Questo brano non ha una base MIDI verificata: cantalo caricando il tuo file .kar.';
    document.querySelectorAll('#canta-mode .seg-btn').forEach(b => {
      b.classList.toggle('on', b.dataset.mode === 'solo');
    });
    $('canta-b-field').hidden = true;
    if (!$('canta-a-nome').value) $('canta-a-nome').value = 'Digi';
    if (!$('canta-b-nome').value) $('canta-b-nome').value = 'Kira';
    segnaChip('canta-a-chips', $('canta-a-nome').value.trim());
    segnaChip('canta-b-chips', $('canta-b-nome').value.trim());
    $('modal-canta').classList.add('show');
  }

  function avviaConScelta() {
    const s = CANTA.song;
    if (!s) return;
    const duetto = CANTA.mode === 'duetto';
    const a = ($('canta-a-nome').value || '').trim() || 'Cantante A';
    const b = ($('canta-b-nome').value || '').trim() || 'Cantante B';
    S.cantanti = { a, b, duetto };
    $('modal-canta').classList.remove('show');
    const d = $('ctl-duetto');
    if (d) {
      d.checked = duetto;
      d.dispatchEvent(new Event('change'));
    }
    if (window.EXTRA && window.EXTRA.setCantanti) {
      try { window.EXTRA.setCantanti(a, b); } catch (e) { /* noop */ }
    }
    const badge = $('duetto-badge');
    if (badge) {
      const ea = badge.querySelector('.duetto-a');
      const eb = badge.querySelector('.duetto-b');
      if (ea) ea.textContent = a;
      if (eb) eb.textContent = b;
    }
    avviaDalCatalogo(s);
  }

  function openCatalog() {
    showScreen('catalog');
    aggiornaCartelleCatalogo();
    renderCatalog();
    if (!S.catalog.loaded) loadCatalog().then(() => { aggiornaCartelleCatalogo(); renderCatalog(); });
    else loadBasi().then(() => { aggiornaCartelleCatalogo(); renderCatalog(); });
  }

  function catalogFiltered() {
    const c = S.catalog;
    const q = c.q.trim().toLowerCase();
    return c.items.filter(x => {
      if (!c.showAll && !(c.basiSet && c.basiSet.has(x.slug))) return false;   // di default solo brani con base
      if (c.lang !== 'all' && x.l !== c.lang) return false;   // 'extra' filtra le voci extra
      /* filtro cartelle: mostra la struttura come sul PC (v77) */
      if (c.cartella && c.cartella !== 'all') {
        const p = x.percorso || x.a || '';
        if (p !== c.cartella && !p.startsWith(c.cartella + '/')) return false;
      }
      if (!q) return true;
      return (x.t + ' ' + x.a + ' ' + (x.percorso || '')).toLowerCase().includes(q);
    });
  }

  /* popola il selettore delle cartelle (albero dei percorsi) */
  function aggiornaCartelleCatalogo() {
    const sel = $('catalog-cartelle');
    if (!sel) return;
    const c = S.catalog;
    const insieme = new Set();
    (c.items || []).forEach(x => {
      const p = x.percorso;
      if (!p) return;
      const parti = p.split('/');
      insieme.add(parti[0]);
      if (parti.length > 1) insieme.add(parti[0] + '/' + parti[1]);
    });
    const elenco = [...insieme].sort((a, b) => a.localeCompare(b));
    sel.innerHTML = '<option value="all">📁 Tutte le cartelle</option>' +
      elenco.map(p => '<option value="' + p.replace(/"/g, '&quot;') + '">' + (p.includes('/') ? '— ' : '📁 ') + p.replace(/</g, '&lt;') + '</option>').join('');
    sel.style.display = elenco.length ? '' : 'none';
    sel.value = c.cartella && elenco.includes(c.cartella) ? c.cartella : 'all';
    const sv = $('catalog-svuota');
    if (sv) sv.style.display = (c.items || []).some(x => x.mie) ? '' : 'none';
  }

  function renderCatalog() {
    const ul = $('catalog-list');
    const c = S.catalog;
    ul.innerHTML = '';
    if (!c.loaded) { ul.innerHTML = '<li class="cat-empty">Caricamento…</li>'; return; }
    const items = catalogFiltered();
    const tot = $('catalog-trovati');
    if (tot) tot.textContent = items.length.toLocaleString('it-IT') + (items.length === 1 ? ' brano' : ' brani');
    if (!items.length) { ul.innerHTML = '<li class="cat-empty">Nessun brano trovato.</li>'; return; }
    const max = 300;
    items.slice(0, max).forEach(x => {
      const li = document.createElement('li');
      li.className = 'cat-item';
      const ico = x.l === 'ita' ? 'ITA' : (x.l === 'extra' ? 'Extra' : 'Int');
      const reale = c.basiSet && c.basiSet.has(x.slug);
      li.innerHTML = `
        <span class="cat-ico">${ico}</span>
        <span class="cat-body">
          <span class="cat-title"><span class="cat-txt">${escapeHtml(x.t)}</span></span>
          <span class="cat-artist">${escapeHtml(x.a)}</span>
        </span>${reale ? '<span class="cat-badge">base MIDI</span>' : ''}
        <span class="cat-meta">${x.y || ''}${x.g ? ' · ' + escapeHtml(x.g) : ''}</span>
        <button class="btn small">${reale ? 'Cantala' : 'Info'}</button>`;
      li.querySelector('button').onclick = () => { if (reale) apriCanta(x); else avviaDalCatalogo(x); };
      // il bottone ＋ aggiunge il brano alla coda della serata
      const plus = document.createElement('button');
      plus.className = 'btn small ghost coda-add';
      plus.type = 'button';
      plus.textContent = '＋';
      plus.title = 'Aggiungi alla coda della serata';
      plus.onclick = (e) => {
        e.stopPropagation();
        if (window.EXTRA) window.EXTRA.addToCoda({ id: x.slug || (x.t + '|' + x.a), title: x.t, artist: x.a, slug: x.slug, url: reale ? (x.file || '') : '' });
      };
      li.appendChild(plus);
      /* le basi caricate dall'utente si possono cancellare (v82) */
      if (x.mie) {
        const del = document.createElement('button');
        del.className = 'btn small ghost';
        del.type = 'button';
        del.innerHTML = (window.ICONE ? window.ICONE.svg('cestino') : '✕');
        del.title = 'Cancella questa base';
        del.onclick = (e) => {
          e.stopPropagation();
          if (confirm('Cancellare la base «' + x.t + '»?')) rimuoviBasiMie(x.slug);
        };
        li.appendChild(del);
      }
      ul.appendChild(li);
    });
    if (items.length > max) {
      const li = document.createElement('li');
      li.className = 'cat-empty';
      li.textContent = `… altri ${items.length - max} brani: raffina la ricerca.`;
      ul.appendChild(li);
    }
  }

  /* ===== Le tue basi: collega file .mid/.kar propri (restano in locale, v67) ===== */
  const IDB = { db: null, async apri() {
      if (this.db) return this.db;
      this.db = await new Promise(res => {
        const q = indexedDB.open('palco-basi-mie', 1);
        q.onupgradeneeded = () => q.result.createObjectStore('basi', { keyPath: 'slug' });
        q.onsuccess = () => res(q.result);
        q.onerror = () => res(null);
      });
      return this.db;
  }, async metti(slug, nome, blob, cartella, percorso, extra) {
      const db = await this.apri(); if (!db) return;
      const tx = db.transaction('basi', 'readwrite');
      tx.objectStore('basi').put(Object.assign({ slug, nome, blob, cartella: cartella || 'Le tue basi', percorso: percorso || '', ts: Date.now() }, extra || {}));
  }, async togli(slug) {
      const db = await this.apri(); if (!db) return;
      const tx = db.transaction('basi', 'readwrite');
      tx.objectStore('basi').delete(slug);
  }, async svuota() {
      const db = await this.apri(); if (!db) return;
      const tx = db.transaction('basi', 'readwrite');
      tx.objectStore('basi').clear();
  }, async tutti() {
      const db = await this.apri(); if (!db) return [];
      return await new Promise(res => {
        const q = db.transaction('basi').objectStore('basi').getAll();
        q.onsuccess = () => res(q.result || []);
        q.onerror = () => res([]);
      });
  } };

  function nomeInTitolo(nome) {
    return nome.replace(/\.(mid|kar)$/i, '').replace(/[-_]+/g, ' ')
      .replace(/\s+/g, ' ').trim()
      .replace(/\b\w/g, m => m.toUpperCase());
  }

  /* cancella una base caricata (v82) */
  function rimuoviBasiMie(slug) {
    const c = S.catalog;
    c.basi = (c.basi || []).filter(b => b.slug !== slug);
    c.items = (c.items || []).filter(x => !(x.mie && x.slug === slug));
    try { if (c.basiSet) c.basiSet.delete(slug); } catch (e) { /* noop */ }
    try { IDB.togli(slug); } catch (e) { /* noop */ }
    toast('🗑 Base cancellata', 2000);
    aggiornaCartelleCatalogo();
    renderCatalog();
  }
  /* svuota tutte le basi caricate (v82) */
  function svuotaBasiMie() {
    const c = S.catalog;
    const quante = (c.items || []).filter(x => x.mie).length;
    if (!quante) { toast('Non ci sono basi caricate.', 2200); return; }
    if (!confirm('Cancellare TUTTE le ' + quante + ' basi caricate?')) return;
    c.basi = [];
    c.items = (c.items || []).filter(x => !x.mie);
    try { if (c.basiSet) c.basiSet = new Set(); } catch (e) { /* noop */ }
    try { IDB.svuota(); } catch (e) { /* noop */ }
    toast('🗑 Tutte le basi caricate sono state cancellate', 2800);
    aggiornaCartelleCatalogo();
    renderCatalog();
  }

  async function aggiungiBasiMie(files, cartellaRichiesta) {
    const c = S.catalog;
    if (!c.basi) c.basi = [];
    if (!c.items) c.items = [];
    let n = 0;
    const lista = Array.from(files || []);
    /* indice dei .lrc selezionati insieme (base audio: serve il testo) */
    const lrcByBase = new Map();
    for (const f of lista) {
      if (/\.lrc$/i.test(f.name)) {
        lrcByBase.set(f.name.replace(/\.lrc$/i, '').toLowerCase(), f);
      }
    }
    for (const f of lista) {
      if (!/\.(mid|kar|mp3|wav|m4a|ogg|flac|aac|opus)$/i.test(f.name)) continue;
      const audio = !/\.(mid|kar)$/i.test(f.name);
      const slug = f.name.toLowerCase().replace(/\.(mid|kar|mp3|wav|m4a|ogg|flac|aac|opus)$/i, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      if (c.basi.some(b => b.slug === slug)) { toast('«' + f.name + '» è già tra le tue basi.', 3000); continue; }
      /* base audio: il testo .lrc omonimo viaggia con la base (v95.5) */
      let lrc = '';
      if (audio) {
        const lrcFile = lrcByBase.get(slug) || lrcByBase.get(f.name.replace(/\.[^.]+$/, '').toLowerCase());
        if (!lrcFile) {
          toast('«' + f.name + '»: manca il testo .lrc con lo stesso nome — aggiungili insieme.', 5200);
          continue;
        }
        try { lrc = await lrcFile.text(); } catch (e) { lrc = ''; }
        if (!lrc.trim()) { toast('«' + lrcFile.name + '» è vuoto.', 3600); continue; }
      }
      /* cartella: da campo, da percorso della cartella selezionata, oppure default */
      let cartella = cartellaRichiesta || '';
      const percorso = (f.webkitRelativePath && f.webkitRelativePath.includes('/'))
        ? f.webkitRelativePath.replace(/\/[^/]+$/, '') : '';
      if (!cartella && percorso) cartella = percorso.split('/')[0];
      if (!cartella) cartella = 'Le tue basi';
      const ext = (f.name.match(/\.(mid|kar|mp3|wav|m4a|ogg|flac|aac|opus)$/i) || ['.mid'])[0].toLowerCase();
      const voce = { slug, t: nomeInTitolo(f.name), a: cartella, cartella, percorso, file: URL.createObjectURL(f), ext, audio, lrc };
      c.basi.push(voce);
      if (!c.items.some(x => x.slug === slug)) c.items.push({ slug, t: voce.t, a: cartella, percorso, l: 'mie', mie: true });
      /* v95.11 — NON impostare c.loaded: con basi proprie il catalogo remoto
         (Drive) deve caricarsi comunque alla prima apertura. */
      IDB.metti(slug, f.name, f, cartella, percorso, audio ? { lrc, audio: true } : null);
      n++;
    }
    if (!n) return 0;
    try {
      c.basiSet = new Set(c.basi.map(b => b.slug));
      c.basiBySlug = new Map(c.basi.map(b => [b.slug, b]));
      if (window.homeBasi) window.homeBasi((c.items || []).filter(x => x && x.mie).length);
    } catch (e) { /* noop */ }
    toast(n === 1 ? 'Base aggiunta tra le tue basi ✓' : n + ' basi aggiunte tra le tue basi ✓', 3400);
    const st = $('catalog-status');
    if (st) st.textContent = 'Le tue basi: ' + c.items.length + ' brani.';
    return n;
  }

  async function ripristinaBasiMie() {
    try {
      const rec = await IDB.tutti();
      if (!rec.length) return;
      const c = S.catalog;
      if (!c.basi) c.basi = [];
      if (!c.items) c.items = [];
      for (const r of rec) {
        if (c.basi.some(b => b.slug === r.slug)) continue;
        const cartella = r.cartella || 'Le tue basi';
        const percorso = r.percorso || '';
        const ext = (r.nome.match(/\.(mid|kar|mp3|wav|m4a|ogg|flac|aac|opus)$/i) || ['.mid'])[0].toLowerCase();
        const audio = !!r.audio || !/\.(mid|kar)$/i.test(r.nome || '');
        const voce = { slug: r.slug, t: nomeInTitolo(r.nome), a: cartella, cartella, percorso, file: URL.createObjectURL(r.blob), ext, audio, lrc: r.lrc || '' };
        c.basi.push(voce);
        if (!c.items.some(x => x.slug === r.slug)) c.items.push({ slug: r.slug, t: voce.t, a: cartella, percorso, l: 'mie', mie: true });
      }
      c.basiSet = new Set(c.basi.map(b => b.slug));
      c.basiBySlug = new Map(c.basi.map(b => [b.slug, b]));
      /* v95.11 — niente c.loaded: ripristinare le tue basi non deve impedire
         il caricamento del catalogo Drive (883 invisibili con basi proprie). */
      if (window.homeBasi) window.homeBasi((c.items || []).filter(x => x && x.mie).length);
    } catch (e) { /* IndexedDB non disponibile: la sessione resta utilizzabile */ }
  }

  /* Basi MIDI verificate (file .kar/.mid senza voce, con musica e testo sincronizzato).
     L'indice data/basi-reali.json contiene i metadati e il testo già verificato;
     il file vero si trova in basi/<slug>.<estensione>. */
  async function loadBasi() {
    const c = S.catalog;
    /* v95.11 — le basi proprie possono esistere PRIMA degli indici remoti:
       la guardia è sul caricamento remoto (basiCaricate) e i remoti si
       fondono con le proprie (slug già presente = resta la tua base). */
    if (c.basiCaricate) return c.basi || [];
    if (!c.basi) c.basi = [];
    const giaPresenti = new Set(c.basi.map(b => b && b.slug));
    for (const url of ['data/basi-reali.json', 'data/basi-extra.json', 'data/basi-drive.json']) {
      try {
        const r = await fetch(url, { cache: 'no-store' });
        if (r.ok) {
          const j = await r.json();
          const remote = (j.basi || []).filter(b => b && b.slug && b.file && !giaPresenti.has(b.slug));
          remote.forEach(b => giaPresenti.add(b.slug));
          c.basi = c.basi.concat(remote);
        }
      } catch (e) { /* indice assente: il catalogo resta utilizzabile */ }
    }
    c.basiCaricate = true;
    c.basiSet = new Set(c.basi.map(b => b.slug));
    c.basiBySlug = new Map(c.basi.map(b => [b.slug, b]));
    /* home minimal: il catalogo/serata riappaiono solo con basi proprie (v66) */
    try { if (window.homeBasi) window.homeBasi((c.items || []).filter(x => x && x.mie).length); } catch (e) { /* noop */ }
    return c.basi;
  }

  async function avviaDalCatalogo(song) {
    const c = S.catalog;
    /* v88: se il catalogo sta caricando NON rinunciare — aspetta (prima: return silenzioso = non partiva nulla) */
    for (let i = 0; i < 24 && c.busy; i++) await new Promise(r => setTimeout(r, 250));
    if (c.busy) { toast('Il catalogo sta caricando: riprova tra un attimo.', 3000); return; }
    clearVideo();
    ensureCtx();                       // sblocca l'audio subito, nel gesto del click
    await loadBasi();
    const b = (c.basi || []).find(x => x.slug === song.slug);
    if (!b) {
      toast('Nessuna base MIDI verificata per "' + song.t + '". Apri un file .kar per cantarlo.', 5200);
      return;
    }
    /* TV collegata: la base parte sulla TV, la app resta la regia (v76) */
    try {
      if (window.TELECOM && TELECOM.deveInviare && TELECOM.deveInviare()) {
        const resp = await fetch(b.file, { cache: 'no-store' });
        /* base audio: il testo .lrc viaggia col brano (v95.5) */
        if (b.audio && b.lrc) {
          S.pending = S.pending || {};
          S.pending.lyrics = new File([b.lrc], (b.slug || 'testo') + '.lrc', { type: 'text/plain' });
        }
        TELECOM.inviaBrano(new File([await resp.blob()], (b.slug || 'brano') + (b.ext || '.mid')));
        toast('📺 In riproduzione sulla TV: ' + (song.t || b.slug), 3400);
        return;
      }
    } catch (e) { /* fallback: riproduzione locale */ }
    /* base audio (mp3/wav + .lrc convertito): si riproduce l'audio reale (v95.5) */
    if (b.audio) {
      c.busy = song.slug;
      toast(' Carico la base di "' + song.t + '"…');
      mostraIntro(song.t, b.a || song.a || '');
      try {
        const r = await fetch(b.file, { cache: 'no-store' });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const buffer = await S.ctx.decodeAudioData(await r.arrayBuffer());
        try { if (window.MIDI && MIDI.caricaDizionario) await MIDI.caricaDizionario(); } catch (e) { /* noop */ }
        const parsedLrc = (typeof Subs !== 'undefined') ? Subs.parse(b.lrc || '', 'lrc') : null;
        const lines = (parsedLrc && parsedLrc.lines ? parsedLrc.lines : []).map(normalizzaRiga);
        if (lines.length < 1) throw new Error('testo .lrc assente o non valido');
        c.busy = null;
        await startSong({
          title: song.t || b.t, artist: song.a || b.a || '',
          buffer, lines, pitch: null,
          lrcText: (parsedLrc && typeof Subs !== 'undefined' && Subs.toLrc) ? Subs.toLrc(parsedLrc, parsedLrc.meta || {}) : (b.lrc || ''),
        });
      } catch (e) {
        c.busy = null;
        toast('Base non leggibile: ' + (e.message || e), 4200);
      }
      return;
    }
    c.busy = song.slug;
    toast(' Carico la base MIDI di "' + song.t + '"…');
    mostraIntro(song.t, song.a);           // titolo a piena pagina subito
    /* il testo giusto da rete parte in parallelo: arriva con la base */
    const testoWebP = caricaTestoWeb(song.a, song.t, song.slug);
    let parsed;
    try {
      await MIDI.caricaDizionario();
      const r = await fetch(b.file, { cache: 'no-store' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const buf = await r.arrayBuffer();
      parsed = MIDI.parse(buf);
    } catch (e) {
      c.busy = null;
      toast('Base non leggibile: ' + (e.message || e), 4200);
      return;
    }
    // Il testo verificato dall'indice sostituisce quello del file (già spaziato),
    // ma i tempi dei caratteri vengono presi dai chunk KAR originali: così le
    // parole si colorano seguendo le note (e si fermano sulle note lunghe)
    // invece di scorrere a tempo uniforme per tutta la riga.
    /* I tempi giusti sono quelli del file: è la stessa base che produce
       l'audio, quindi le sue righe sono sincronizzate per costruzione. I
       tempi dell'indice derivano a volte da un'altra versione del brano e
       possono sfasare le parole di molti secondi. */
    const righeOriginali = parsed.lyrics || [];
    /* v95.2 — testo danneggiato nel file (???? al posto delle parole, capita in
       alcuni .kar di vecchie edizioni): si usa l'indice come per i file senza testo */
    const righeDanneggiate = righeOriginali.filter(l => l.text && l.text.replace(/\s/g, '').length > 0 &&
      (l.text.match(/\?/g) || []).length >= l.text.replace(/\s/g, '').length * 0.5).length;
    const testoUsabile = righeOriginali.length >= 3 && righeDanneggiate < righeOriginali.length * 0.6;
    let lines;
    if (testoUsabile) {
      lines = righeOriginali.map(l => normalizzaRiga({ time: l.t, text: l.text, chars: l.chars || null }));
    } else {
      /* il file non contiene il testo: ricadiamo sull'indice */
      const indice = (b.testo || []).filter(r => r.x).map(r => ({
        t: r.t, x: MIDI.unisciParole ? MIDI.unisciParole(r.x) : r.x,
      }));
      lines = indice.map((r, i) => {
        const next = i + 1 < indice.length ? indice[i + 1].t : r.t + 2.5;
        const span = Math.max(0.3, next - r.t);
        return {
          time: r.t, text: r.x,
          chars: [...r.x].map((ch, k) => ({ t: r.t + (k / Math.max(1, r.x.length)) * span, text: ch })),
        };
      });
      if (b.durata && Math.abs(parsed.duration - b.durata) > 10) parsed.duration = b.durata;
    }
    /* testo da rete allineato ai tempi del file: parole giuste + ritmo giusto */
    try {
      const testoWeb = await testoWebP;
      if (testoWeb) {
        const allineato = MIDI.allineaLyrics(righeOriginali, testoWeb);
        if (allineato && allineato.length >= 3) {
          lines = allineato.map(l => ({ time: l.time, text: l.text, chars: l.chars || null }));
          toast('Testo sincronizzato da rete', 2600);
        }
      }
    } catch (e) { /* il testo del file resta valido */ }
    /* v95 — nessun testo da file né da indice: avviso chiaro sul palco
       (prima lo schermo restava vuoto e sembrava un errore) */
    if (!lines || !lines.length) {
      lines = [{ time: 0, text: '\u266a Solo musica \u2014 questo file non contiene il testo', chars: null }];
      setTimeout(() => toast('Questo file MIDI contiene solo la musica: il testo non è incluso nel file.', 5200), 700);
    }
    const lrcText = LRC.build(lines, { title: song.t, artist: song.a });
    c.busy = null;
    await startSong({
      title: song.t, artist: song.a, midi: parsed, synth: true, reale: true,
      lines, pitch: parsed.pitch, lrcText,
    });
    toast('Base MIDI (senza voce) · ' + parsed.notes.length + ' note', 3600);
  }

  /* -------- serata: avvia un brano dalla coda (dati dell'indice basi) -------- */
  async function avviaDaCoda(song) {
    const c = S.catalog;
    await loadBasi();
    let slug = song.slug;
    /* v88: senza slug (vecchie voci in coda) cerco per titolo+artista */
    let b = slug && ((c.basiBySlug && c.basiBySlug.get(slug)) || (c.basi || []).find(x => x.slug === slug));
    if (!b) {
      const chiave = ((song.title || '') + ' ' + (song.artist || '')).trim().toLowerCase();
      b = (c.basi || []).find(x => chiave && ((x.t + ' ' + (x.a || '')).trim().toLowerCase() === chiave || (x.t || '').toLowerCase() === (song.title || '').toLowerCase()));
      if (b) slug = b.slug;
    }
    if (!b || !slug) {
      toast('Base MIDI non trovata per «' + (song.title || 'questo brano') + '»: carica la base o scegli un brano con la label "base MIDI".', 4600);
      return;
    }
    await avviaDalCatalogo({ slug, t: song.title || b.t, a: song.artist || b.a || '', y: song.anno || 0 });
  }

  /* v88: precarica il banco sonoro in background: la prima canzone parte subito */
  setTimeout(() => {
    try {
      if (!S.ctx) return;
      ensurePlayerFor(true);
      if (S.player && S.player.ensureReady) S.player.ensureReady(S.sfUrl).catch(() => {});
    } catch (e) { /* noop */ }
  }, 2500);

  /* ---------------- libreria recente ---------------- */
  function loadRecent() {
    try { return JSON.parse(localStorage.getItem(LS_KEY)) || []; } catch (e) { return []; }
  }

  function saveRecent() {
    if (!S.song) return;
    const item = {
      title: S.song.title, artist: S.song.artist,
      lines: S.song.lines, pitch: S.song.pitch, lrcText: S.song.lrcText,
      date: Date.now(),
    };
    try {
      const list = loadRecent().filter(x => x.title !== item.title);
      list.unshift(item);
      localStorage.setItem(LS_KEY, JSON.stringify(list.slice(0, 12)));
    } catch (e) { /* storage pieno o non disponibile */ }
    buildRecent();
  }

  function buildRecent() {
    const list = loadRecent();
    const ul = $('recent-list');
    ul.innerHTML = '';
    if (!list.length) {
      ul.innerHTML = '<li class="empty">Nessuna canzone recente — carica audio + .lrc o prova la demo.</li>';
      return;
    }
    list.forEach(it => {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.className = 'recent-item';
      btn.innerHTML = `<b>${escapeHtml(it.title)}</b><span>${escapeHtml(it.artist || '')} · ${new Date(it.date).toLocaleDateString('it-IT')}</span>`;
      btn.onclick = () => openRecent(it);
      li.appendChild(btn);
      ul.appendChild(li);
    });
  }

  async function openRecent(it) {
    toast('Seleziona di nuovo il file audio della canzone…');
    S.pendingRecent = it;
    $('file-audio').click();
  }

  /* ---------------- demo ---------------- */
  async function startDemo() {
    if (S.demoBusy) return;
    clearVideo();
    S.demoBusy = true;
    $('demo-status').textContent = ' Generazione della demo (sintesi audio)…';
    try {
      const d = await Demo.load();
      $('demo-status').textContent = ' Demo pronta';
      await startSong({
        title: d.title, artist: d.artist, buffer: d.buffer,
        lines: d.lines, pitch: d.pitch, lrcText: d.lrcText,
      });
    } catch (e) {
      $('demo-status').textContent = 'Errore: ' + (e && e.message ? e.message : e);
    }
    S.demoBusy = false;
  }

  /* ---------------- binding ---------------- */
  /* ---------------- palco live: controlli ---------------- */
  /* v95.27 — i comandi di regia alla TV viaggiano su ENTRAMBI i ponti:
     telecomando (codice) e Chromecast (PALCO_CAST). Prima dal telefono
     in cast mancava il ponte telecomando e la diagnostica (come gli
     altri comandi) non arrivava mai alla TV. */
  function inviaRegiaTV(c) {
    let ok = false;
    try { if (window.TELECOM && TELECOM.deveInviare && TELECOM.deveInviare()) { TELECOM.inviaCmd(c); ok = true; } } catch (e) { /* noop */ }
    try { if (window.PALCO_CAST && PALCO_CAST.connesso) { PALCO_CAST.invia({ tipo: 'regia', c: c }); ok = true; } } catch (e) { /* noop */ }
    return ok;
  }

  /* ===== v95.36 — REGOLAZIONI AUDIO REGIA -> TV =====
     Prima volume/EQ/clean/low/high/mix/tempo/key da telefono erano
     MORTI verso la TV: nessun comando li portava. Ora viaggia uno
     stato assoluto JSON 'audio:{...}' (throttle 100 ms dagli slider),
     incluso anche nella fotografia regia che accompagna il brano.
     Microfono/FX voce restano locali al telefono (la voce non passa
     dalla TV). */
  function statoAudioRegia() {
    const eqd = S.eq || {};
    return {
      volume: (typeof S.volume === 'number') ? S.volume : 0.9,
      preset: eqd.preset || 'piatto',
      clean: (typeof eqd.clean === 'number') ? eqd.clean : 1,
      low: (typeof eqd.low === 'number') ? eqd.low : 0,
      high: (typeof eqd.high === 'number') ? eqd.high : 0,
      mix: S.mix || 'banda', melodia: (typeof S.melodia === 'number') ? S.melodia : 1.15,
      tempo: S.rate || 1,
      key: S.keySemi || 0,
    };
  }
  let _audioTimer = 0;
  function inviaAudioTV() {
    if (window.__palcoAudioRemoto) return;   /* anti-eco: non rinviare ciò che arriva dalla regia */
    clearTimeout(_audioTimer);
    _audioTimer = setTimeout(() => {
      try { inviaRegiaTV('audio:' + JSON.stringify(statoAudioRegia())); } catch (e) { /* noop */ }
    }, 100);
  }
  function applicaAudioRemoto(st) {
    if (!st || typeof st !== 'object') return;
    const num = (v, d, lo, hi) => (typeof v === 'number' && isFinite(v)) ? Math.max(lo, Math.min(hi, v)) : d;
    window.__palcoAudioRemoto = true;
    try {
      if (!S.eq) S.eq = {};
      S.volume = num(st.volume, S.volume, 0, 1.5);
      if (S.master) { try { S.master.gain.setTargetAtTime(S.volume, S.ctx.currentTime, 0.03); } catch (e) { S.master.gain.value = S.volume; } }
      if (typeof st.preset === 'string') S.eq.preset = st.preset;
      S.eq.clean = Math.round(num(st.clean, (typeof S.eq.clean === 'number' ? S.eq.clean : 1), 0, 3));
      const HP = [22, 34, 46, 58], LP = [14000, 13000, 12000, 11000], HS = [0, -2, -4, -6];
      S.eq.hp = HP[S.eq.clean]; S.eq.lp = LP[S.eq.clean]; S.eq.hs = HS[S.eq.clean];
      /* v95.38: in debole EQ estrema (-12/-11) scavava la melodia: tetto ±6 in TV */
      const eqLim = window.PALCO_DEBOLE ? 6 : 12;
      S.eq.low = num(st.low, S.eq.low || 0, -eqLim, eqLim);
      S.eq.high = num(st.high, S.eq.high || 0, -eqLim, eqLim);
      S.melodia = num(st.melodia, (typeof S.melodia === 'number' ? S.melodia : 1.15), 0, 1.5);
      if (typeof st.mix === 'string') S.mix = st.mix;
      S.rate = num(st.tempo, S.rate || 1, 0.5, 1.5);
      S.keySemi = Math.round(num(st.key, S.keySemi || 0, -12, 12));
      const p = S.player;
      if (p) {
        try { if (p.applyEq) p.applyEq(S.eq.preset); } catch (e) { /* noop */ }
        try { if (p.cleanNoise) p.cleanNoise(S.eq.hp, S.eq.lp, S.eq.hs); } catch (e) { /* noop */ }
        try {
          const tEq = S.ctx ? S.ctx.currentTime : 0;
          if (p.low) p.low.gain.setTargetAtTime(S.eq.low, tEq, 0.05);
          if (p.high) p.high.gain.setTargetAtTime(S.eq.high, tEq, 0.05);
        } catch (e) { /* noop */ }
        try { if (p.setMix) p.setMix(S.mix, p._chMelodia, S.melodia); } catch (e) { /* noop */ }
        try { if (p.setRate) p.setRate(S.rate); } catch (e) { /* noop */ }
        try { if (p.setKey) p.setKey(S.keySemi); } catch (e) { /* noop */ }
      }
      /* allinea i controlli a schermo SENZA eventi (niente eco) e
         soprattutto gli slider tempo/key che startSong rilegge */
      const setVal = (id, v) => { const el = $(id); if (el) el.value = v; };
      setVal('ctl-volume', Math.round(S.volume * 100));
      setVal('ctl-tempo', Math.round(S.rate * 100));
      setVal('ctl-key', S.keySemi);
      setVal('ctl-low', S.eq.low);
      setVal('ctl-high', S.eq.high);
      setVal('ctl-mix', S.mix);
      setVal('ctl-melodia', Math.round((S.melodia || 1.15) * 100));
      { const vm = document.getElementById('val-melodia'); if (vm) vm.textContent = Math.round((S.melodia || 1.15) * 100) + '%'; }
      try {
        document.querySelectorAll('#eq-presets .btn').forEach(b => b.classList.toggle('on', b.dataset.eq === S.eq.preset));
        document.querySelectorAll('#clean-presets .btn').forEach(b => b.classList.toggle('on', b.dataset.clean === String(S.eq.clean)));
        const stEq = document.getElementById('eq-stato'); if (stEq) stEq.textContent = 'Preset attivo: ' + S.eq.preset;
      } catch (e) { /* noop */ }
    } catch (e) { /* noop */ }
    window.__palcoAudioRemoto = false;
  }

  function setLiveMode(m, daRemoto) {
    if (['bars', 'circle', 'wave', 'lights'].indexOf(m) < 0) return;
    S.live.mode = m;
    updateViz(true);
    /* v95.25 — il visualizzatore va comandato ANCHE alla TV (prima
       restava solo sul telefono e la TV ridisegnava sempre le barre) */
    try { if (!daRemoto) inviaRegiaTV('viz:' + m); } catch (e) { /* noop */ }
    if (!daRemoto) toast('Visualizzatore: ' + (m === 'bars' ? 'spettro a barre' : m === 'circle' ? 'spettro circolare' : m === 'wave' ? 'onde' : 'luci da palco'), 1800);
  }

  function setLiveFx(fx, daRemoto) {
    if (['none', 'neon', 'vhs', 'bw', 'pop', 'night', 'retro', 'cinema', 'rainbow', 'soft'].indexOf(fx) < 0) return;
    S.live.fx = fx;
    const v = $('viz');
    /* v95.31: su device deboli MAI filtri CSS sul canvas (render software
       nella WebView = blocchi da ~800ms a ogni ridisegno) */
    if (v) v.className = (fx === 'none' || window.PALCO_DEBOLE) ? '' : 'fx-' + fx;
    updateViz(true);
    try { if (!daRemoto) inviaRegiaTV('fx:' + fx); } catch (e) { /* noop */ }
    if (!daRemoto) toast('Effetto video: ' + fx, 1800);
  }

  function toggleApplause(on) {
    S.live.applause = on;
    const a = $('applause');
    if (a) a.hidden = !on;
    if (!on) { S.live.apLvl = 0; S.live.apPeak = 0; }
    else if (!S.mic.on) toast('Attiva il microfono per misurare gli applausi.', 3000);
  }

  /* ---------------- camera sul cantante ----------------
     Le foto e i video devono ricordare la serata: riprendono chi canta.
     La camera (frontale) si attiva con la telecamera; senza camera si riprende il palco. */
  function updateCamButton() {
    const on = !!(S.live.cam && S.live.cam.active);
    const b = $('btn-camera');
    if (b) {
      b.classList.toggle('on', on);
      b.title = on ? 'Camera attiva: foto e video riprendono chi canta (tocca per fermare)'
                   : 'Camera sul cantante: foto e video riprendono chi canta';
      if (window.ICONE) window.ICONE.misto('btn-camera', 'video', on ? 'Camera ON' : 'Camera');
      else b.textContent = on ? 'Camera ON' : 'Camera';
    }
    const pv = $('cam-preview');
    if (pv) pv.hidden = !on;
  }

  async function toggleCamera() {
    if (S.live.cam.active) { stopCamera(); return; }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      toast('Camera non supportata da questo browser.', 3600); return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: true,
      });
      S.live.cam.stream = stream;
      S.live.cam.active = true;
      const pv = $('cam-preview');
      if (pv) {
        pv.srcObject = stream;
        try { await pv.play(); } catch (e) { /* noop */ }
      }
      updateCamButton();
      toast(' Camera attiva: foto e video riprendono chi canta', 3200);
    } catch (e) {
      S.live.cam.stream = null; S.live.cam.active = false;
      toast('Camera non disponibile: ' + (e && e.message ? e.message : e), 3800);
    }
  }

  function stopCamera() {
    const c = S.live.cam;
    if (c && c.stream) c.stream.getTracks().forEach(t => { try { t.stop(); } catch (e) { /* noop */ } });
    S.live.cam.stream = null;
    S.live.cam.active = false;
    const pv = $('cam-preview');
    if (pv) { try { pv.srcObject = null; } catch (e) { /* noop */ } pv.hidden = true; }
    updateCamButton();
  }

  /* sovrapposizione con il titolo: rende la foto un "ricordo" */
  function _titoloSuCanvas(g, w, h) {
    const tit = (S.song ? S.song.title : 'PALCO') || 'PALCO';
    const art = (S.song ? S.song.artist : '') || '';
    const pad = Math.max(18, Math.round(w * 0.028));
    g.save();
    g.textBaseline = 'alphabetic';
    // banda leggibile in basso
    const bh = Math.round(h * 0.16);
    const grad = g.createLinearGradient(0, h - bh, 0, h);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, 'rgba(0,0,0,.72)');
    g.fillStyle = grad;
    g.fillRect(0, h - bh, w, bh);
    g.fillStyle = '#ffffff';
    g.font = '700 ' + Math.round(w * 0.045) + 'px system-ui, sans-serif';
    g.fillText(tit, pad, h - pad - (art ? Math.round(w * 0.028) : 0));
    if (art) {
      g.fillStyle = 'rgba(255,255,255,.82)';
      g.font = '600 ' + Math.round(w * 0.03) + 'px system-ui, sans-serif';
      g.fillText(art, pad, h - pad);
    }
    g.restore();
  }

  async function scattaFoto() {
    /* SEMPRE la foto del cantante: se la camera è spenta la apro (v84) */
    if (!S.live.cam.active) {
      toast('📷 Apro la fotocamera per la tua foto…', 2200);
      await toggleCamera();
      await new Promise(r => setTimeout(r, 900));
    }
    const nome = (S.song ? S.song.title : 'palco').replace(/[^\w\dàèéìòù -]+/gi, '_');
    /* con la camera attiva la foto è il cantante */
    const pv = $('cam-preview');
    if (S.live.cam.active && pv && pv.videoWidth) {
      const w = pv.videoWidth, h = pv.videoHeight;
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const g = c.getContext('2d');
      try { g.drawImage(pv, 0, 0, w, h); } catch (e) { /* noop */ }
      _titoloSuCanvas(g, w, h);
      try {
        c.toBlob(b => {
          if (!b) { toast('Foto non generata.', 2600); return; }
          scaricaBlob(b, nome + '-serata', 'image/png');
          toast(' Foto del cantante salvata', 2400);
        }, 'image/png');
      } catch (e) { toast('Foto non disponibile: ' + e.message, 3000); }
      return;
    }
    /* senza camera: la foto è la scena del palco */
    const rc = $('rec-canvas');
    if (!rc || !rc.width) { toast('Palco non pronto.'); return; }
    updateViz(false);
    try {
      rc.toBlob(b => {
        if (!b) { toast('Foto non generata.'); return; }
        scaricaBlob(b, nome + '-palco', 'image/png');
        toast('Foto del palco salvata (attiva la camera per ritrare il cantante)', 3000);
      }, 'image/png');
    } catch (e) { toast('Foto non disponibile: ' + e.message, 3000); }
  }

  /* aggiorna entrambi i pulsanti registrazione (pannello + alto) */
  function aggRecBtn() {
    const on = !!S.live.rec;
    const a = $('btn-rec'), b = $('btn-rec2');
    if (window.ICONE) {
      window.ICONE.misto('btn-rec', on ? 'stop' : 'rec', on ? 'Ferma' : 'Registra video');
      window.ICONE.misto('btn-rec2', on ? 'stop' : 'rec', on ? 'Ferma' : 'Registra');
    } else {
      if (a) a.textContent = on ? '■ Ferma' : '● Registra video';
      if (b) b.textContent = on ? '■ Ferma' : '● Registra';
    }
    if (b) b.classList.toggle('on', on);
  }

  async function toggleRec() {
    if (S.live.rec) { stopRec(); return; }
    /* SEMPRE il video del cantante: se la camera è spenta la apro (v84) */
    if (!S.live.cam.active) {
      toast('🎥 Apro la fotocamera per il tuo video…', 2200);
      await toggleCamera();
      await new Promise(r => setTimeout(r, 900));
    }
    const rc = $('rec-canvas');
    if (!rc || !rc.width) { toast('Palco non pronto.'); return; }
    if (!window.MediaRecorder) { toast('Registrazione video non supportata da questo browser.', 3600); return; }
    let mime = '';
    for (const m of ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4']) {
      try { if (MediaRecorder.isTypeSupported(m)) { mime = m; break; } } catch (e) {}
    }
    /* video: con la camera attiva riprende il cantante, altrimenti il palco */
    const tracks = [];
    let descr = 'audio + scena del palco';
    if (S.live.cam.active && S.live.cam.stream) {
      tracks.push(...S.live.cam.stream.getVideoTracks());
      if (S.mic && S.mic.on && S.mic.det && S.mic.det.stream) {
        tracks.push(...S.mic.det.stream.getAudioTracks());
      } else {
        tracks.push(...S.live.cam.stream.getAudioTracks());
      }
      descr = 'voce + audio del brano';
    } else {
      let vs;
      try { vs = rc.captureStream(30); } catch (e) { toast('Cattura del palco non supportata: ' + e.message, 3600); return; }
      tracks.push(...vs.getVideoTracks());
      try { if (S.recDest && S.masterFinal && !S._recConnessa) { S.masterFinal.connect(S.recDest); S._recConnessa = true; } } catch (e) {}
      if (S.recDest && S.recDest.stream) tracks.push(...S.recDest.stream.getAudioTracks());
      if (S.mic && S.mic.on && S.mic.det && S.mic.det.stream) tracks.push(...S.mic.det.stream.getAudioTracks());
    }
    if (!tracks.some(t => t.kind === 'video')) { toast('Nessun flusso video disponibile.', 3200); return; }
    let rec;
    try {
      rec = new MediaRecorder(new MediaStream(tracks), mime ? { mimeType: mime, videoBitsPerSecond: 2500000 } : undefined);
    } catch (e) { toast('Registratore non avviabile: ' + e.message, 3600); return; }
    const chunks = [];
    rec.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
    rec.onstop = () => {
      const type = rec.mimeType || mime || 'video/webm';
      const ext = type.includes('mp4') ? 'mp4' : 'webm';
      const blob = new Blob(chunks, { type });
      const nome = (S.song ? S.song.title : 'palco').replace(/[^\w\dàèéìòù -]+/gi, '_');
      S.lastVideo = { blob, nome, type };
      const btnShare = $('btn-share-video');
      if (btnShare) btnShare.hidden = false;
      const sh = $('sh-share');
      if (sh) sh.hidden = false;
      scaricaBlob(blob, nome + '-live', type);
      toast('Video salvato (' + Math.round(blob.size / 1048576) + ' MB)', 3600);
    };
    rec.onerror = e => toast('Errore registrazione: ' + (e.error && e.error.message || e.message || 'sconosciuto'), 3600);
    S.live.rec = { rec, chunks, start: Date.now(), timer: null };
    try { rec.start(500); } catch (e) { S.live.rec = null; toast('Registrazione non avviata: ' + e.message, 3600); return; }
    $('rec-hud').hidden = false;
    aggRecBtn();
    S.live.rec.timer = setInterval(() => {
      const el = $('rec-time');
      if (el) el.textContent = fmtTime((Date.now() - S.live.rec.start) / 1000);
    }, 500);
    toast('Registrazione avviata: ' + descr + (S.live.cam.active ? ' (riprende il cantante)' : ''), 3000);
  }

  function stopRec() {
    const r = S.live.rec;
    if (!r) return;
    if (r.timer) clearInterval(r.timer);
    try { if (r.rec.state !== 'inactive') r.rec.stop(); } catch (e) {}
    $('rec-hud').hidden = true;
    aggRecBtn();
    S.live.rec = null;
  }

  /* il vecchio pannello laterale è stato sostituito dal menù (nav.js) */
  function panelVisibile() { return false; }
  function chiudiPanel() {}
  function apriPanel() { const n = window.PALCO_NAV; if (n && n.apriMenu) n.apriMenu(); }

  /* aggiornamento manuale della PWA: chiede al service worker di
     controllare il server e, se c'è una versione nuova, la attiva */
  async function aggiornaApp() {
    toast(' Controllo la versione dell’app…');
    if (!('serviceWorker' in navigator)) { location.reload(); return; }
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      if (!reg) { location.reload(); return; }
      await reg.update();
      if (reg.waiting) {
        reg.waiting.postMessage({ type: 'SKIP_WAITING' });
        toast('Nuova versione installata', 2200);
        setTimeout(() => location.reload(), 700);
        return;
      }
      /* niente versione in attesa: può essere che il service worker vecchio
         serva ancora i file dalla cache. Svuotiamo tutto e ricarichiamo. */
      try {
        const keys = await caches.keys();
        await Promise.all(keys.map(k => caches.delete(k)));
      } catch (e) { /* noop */ }
      try { await reg.unregister(); } catch (e) { /* noop */ }
      toast('Cache svuotata: ricarico', 1800);
      setTimeout(() => location.reload(), 600);
    } catch (e) { location.reload(); }
  }

  /* ---------- temi ---------- */
  const TEMI = {
    system:    { n: 'Sistema',     css: 'linear-gradient(120deg,#EEF3FA 0 50%,#050811 50% 100%)', meta: '#EEF3FA' },
    light:     { n: 'Chiaro',      css: 'linear-gradient(120deg,#EEF3FA,#245BFF)', meta: '#EEF3FA' },
    dark:      { n: 'Scuro',       css: 'linear-gradient(120deg,#050811,#245BFF)', meta: '#050811' },
    femminile: { n: 'Femminile',   css: 'linear-gradient(120deg,#F8EEF7,#C2257A)', meta: '#F8EEF7' },
    scifi:     { n: 'Sci-Fi',      css: 'linear-gradient(120deg,#030712,#22D3EE)', meta: '#030712' },
    anni80:    { n: 'Anni 80-90',  css: 'linear-gradient(120deg,#FF2D95,#8B00FF 55%,#00E5FF)', meta: '#22004E' },
    natale:    { n: 'Natale',      css: 'linear-gradient(120deg,#0B2B1E,#E23B3B)', meta: '#0B2B1E' },
    capodanno: { n: 'Capodanno',   css: 'linear-gradient(120deg,#0B1026,#FFC400)', meta: '#0B1026' },
  };
  const mqTemaSistema = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  function temaSistema() { return mqTemaSistema && mqTemaSistema.matches ? 'dark' : 'light'; }
  function temaCorrente() {
    /* data-theme contiene sempre il tema RISOLTO (light/dark/speciale);
       data-theme-pref conserva la scelta, inclusa Sistema. */
    const pref = document.documentElement.getAttribute('data-theme-pref');
    if (pref === 'system') return 'system';
    const t = document.documentElement.getAttribute('data-theme') || 'light';
    return TEMI[t] && t !== 'system' ? t : 'light';
  }
  function temaRisolto() {
    const t = document.documentElement.getAttribute('data-theme') || 'light';
    return TEMI[t] && t !== 'system' ? t : 'light';
  }
  function applicaTema(nome, silenzioso) {
    const risolto = nome === 'system' ? temaSistema() : nome;
    document.documentElement.setAttribute('data-theme', risolto);
    document.documentElement.setAttribute('data-theme-pref', nome);
    try { localStorage.setItem('palco-theme', nome); } catch (e) {}
    aggiornaIconaTema();
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', TEMI[risolto].meta);
    segnaTemaAttivo();
    if (!silenzioso) toast('Tema: ' + TEMI[nome].n, 1400);
  }
  function setTema(nome) {
    if (!TEMI[nome]) nome = 'light';
    /* Free: tema base e Sistema. Gli altri temi sono Pro. */
    if (!['light','system'].includes(nome) && window.PALCO_LICENZA && !window.PALCO_LICENZA.stato().pro) {
      window.PALCO_LICENZA.richiediPro('Tema ' + nome);
      return;
    }
    applicaTema(nome, false);
  }
  if (mqTemaSistema) {
    const seguiSistema = () => {
      if (document.documentElement.getAttribute('data-theme-pref') === 'system') applicaTema('system', true);
    };
    if (mqTemaSistema.addEventListener) mqTemaSistema.addEventListener('change', seguiSistema);
    else if (mqTemaSistema.addListener) mqTemaSistema.addListener(seguiSistema);
  }
  /* ---------------- sfondo del palco (v95.5) ---------------- */
  function impostaSfondo(v, daRemoto) {
    const valori = ['classico', 'notte', 'neon', 'sipario', 'fari', 'disco'];
    const v2 = valori.includes(v) ? v : 'classico';
    try {
      if (v2 === 'classico') document.documentElement.removeAttribute('data-sfondo');
      else document.documentElement.setAttribute('data-sfondo', v2);
    } catch (e) { /* noop */ }
    try { localStorage.setItem('palco-set-ctl-sfondo', v2); } catch (e) { /* noop */ }
    const sel = $('ctl-sfondo');
    if (sel && sel.value !== v2) sel.value = v2;
    try { updateViz(true); } catch (e) { /* noop */ }   /* v95.21: ridisegna subito il palco col nuovo sfondo */
    /* la TV collegata segue lo sfondo scelto dalla regia (v95.5) */
    try {
      if (!daRemoto) inviaRegiaTV('sfondo:' + v2);
    } catch (e) { /* noop */ }
  }

  function toggleTheme() {
    setTema(temaRisolto() === 'dark' ? 'light' : 'dark');
  }
  function aggiornaIconaTema() {
    const t = temaCorrente();
    const r = temaRisolto();
    const dark = r === 'dark' || r === 'scifi' || r === 'anni80' || r === 'natale' || r === 'capodanno';
    document.querySelectorAll('#btn-theme, #btn-theme2').forEach(b => {
      if (!b) return;
      b.innerHTML = (window.ICONE && ICONE.svg) ? ICONE.svg(dark ? 'sole' : 'luna') : (dark ? '☀' : '☾');
      b.title = 'Tema: ' + TEMI[t].n + ' · tocca per chiaro/scuro';
      b.setAttribute('aria-label', b.title);
    });
  }
  function apriTemi() {
    const grid = $('temi-grid');
    if (!grid) return;
    if (!grid.dataset.pronto) {
      grid.innerHTML = '';
      Object.keys(TEMI).forEach(nome => {
        const b = document.createElement('button');
        b.className = 'tema-btn';
        b.dataset.tema = nome;
        b.innerHTML = '<span class="tema-anteprima" style="background:' + TEMI[nome].css + '"></span>' +
                      '<span class="tema-nome">' + TEMI[nome].n + '</span>';
        b.addEventListener('click', () => setTema(nome));
        grid.appendChild(b);
      });
      grid.dataset.pronto = '1';
    }
    segnaTemaAttivo();
    $('modal-temi').classList.add('show');
  }
  function segnaTemaAttivo() {
    const t = temaCorrente();
    document.querySelectorAll('#temi-grid .tema-btn').forEach(b => b.classList.toggle('on', b.dataset.tema === t));
  }

  /* ---------- carattere del palco (v34) ----------
     L'utente sceglie il font del verso corrente: l'impostazione si salva in
     locale e vale subito. Le famiglie sono incluse nell'app (OFL 1.1).
     Dopo il cambio si rimisura il testo (fitCurrentFont) perché le lettere
     piene occupano più spazio. */
  const FONT_PALCO = {
    system:  { n: 'Predefinito',   fam: '' },
    baloo:   { n: 'Baloo 2',       fam: 'Palco Baloo 2' },
    fredoka: { n: 'Fredoka',       fam: 'Palco Fredoka' },
    bungee:  { n: 'Bungee',        fam: 'Palco Bungee' },
    titan:   { n: 'Titan One',     fam: 'Palco Titan One' },
    archivo: { n: 'Archivo Black', fam: 'Palco Archivo Black' },
    lilita:  { n: 'Lilita One',    fam: 'Palco Lilita One' },
  };
  function fontPalcoCorrente() {
    const f = document.documentElement.getAttribute('data-stagefont');
    return FONT_PALCO[f] ? f : 'system';
  }
  function setFontPalco(nome, silenzio) {
    if (!FONT_PALCO[nome]) nome = 'system';
    if (nome === 'system') document.documentElement.removeAttribute('data-stagefont');
    else document.documentElement.setAttribute('data-stagefont', nome);
    try { localStorage.setItem('palco-stagefont', nome); } catch (e) {}
    segnaFontAttivo();
    const fam = FONT_PALCO[nome].fam;
    if (fam && document.fonts && document.fonts.load) {
      try {
        document.fonts.load('900 48px "' + fam + '"', 'E guardo il mondo da un oblò').then(() => {
          FIT.last = 0;
          fitCurrentFontSoon();
        }).catch(() => { FIT.last = 0; fitCurrentFontSoon(); });
      } catch (e) { FIT.last = 0; fitCurrentFontSoon(); }
    } else { FIT.last = 0; fitCurrentFontSoon(); }
    if (!silenzio) toast('Carattere del palco: ' + FONT_PALCO[nome].n, 1500);
  }
  function segnaFontAttivo() {
    const f = fontPalcoCorrente();
    document.querySelectorAll('#font-grid .font-btn').forEach(b => {
      const on = b.dataset.font === f;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }
  function apriFont() {
    const grid = $('font-grid');
    if (grid && !grid.dataset.pronto) {
      grid.innerHTML = '';
      Object.keys(FONT_PALCO).forEach(nome => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'font-btn';
        b.dataset.font = nome;
        b.innerHTML = '<span class="fb-box"><span class="fb-camp">Perché no?</span></span>' +
                      '<span class="fb-nome">' + FONT_PALCO[nome].n + '</span>';
        b.addEventListener('click', () => setFontPalco(nome));
        grid.appendChild(b);
      });
      grid.dataset.pronto = '1';
    }
    segnaFontAttivo();
    const m = $('modal-font');
    if (m) m.classList.add('show');
  }
  function chiudiFont() {
    const m = $('modal-font');
    if (m) m.classList.remove('show');
  }
  /* il font scelto sopravvive al ricaricamento: si riapplica all'avvio */
  function ripristinaFontPalco() {
    let f = 'system';
    try { f = localStorage.getItem('palco-stagefont') || 'system'; } catch (e) {}
    if (!FONT_PALCO[f]) f = 'system';
    if (f === 'system') document.documentElement.removeAttribute('data-stagefont');
    else document.documentElement.setAttribute('data-stagefont', f);
    segnaFontAttivo();
    if (f !== 'system' && document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => { FIT.last = 0; fitCurrentFontSoon(); }).catch(() => {});
    }
  }

  function bind() {
    /* home */
    $('btn-pick-audio').onclick = () => $('file-audio').click();
    $('btn-pick-lyrics').onclick = () => $('file-lyrics').click();
    $('btn-pick-pitch').onclick = () => $('file-pitch').click();
    $('btn-demo').onclick = startDemo;

    $('file-audio').addEventListener('change', async e => {
      const f = e.target.files[0];
      e.target.value = '';
      if (!f) return;
      const ext = (f.name.split('.').pop() || '').toLowerCase();
      if (['kar', 'mid', 'midi'].includes(ext)) { caricaMidi(f); return; }
      if (!['mp3', 'wav', 'ogg', 'oga', 'm4a', 'flac', 'aac', 'opus', 'webm'].includes(ext)) {
        toast('Formato non supportato: carica una base .kar/.mid oppure audio MP3/WAV/OGG/M4A/FLAC con testo .lrc.', 5600);
        return;
      }
      if (!f.size) { toast('File vuoto: scegli un file valido.', 4200); return; }
      if (S.pendingRecent) {
        const it = S.pendingRecent;
        S.pendingRecent = null;
        clearVideo();
        toast('Caricamento brano…');
        await startSong({
          title: it.title, artist: it.artist, audioFile: f,
          lines: it.lines, pitch: it.pitch, lrcText: it.lrcText,
        });
      } else setPendingAudio(f);
    });
    $('file-lyrics').addEventListener('change', e => {
      const f = e.target.files[0]; e.target.value = '';
      if (f) setPendingLyrics(f);
    });
    $('file-pitch').addEventListener('change', e => {
      const f = e.target.files[0]; e.target.value = '';
      if (f) setPendingPitch(f);
    });
    $('file-video').addEventListener('change', e => {
      const f = e.target.files[0]; e.target.value = '';
      if (f) setVideoFile(f);
    });
    $('btn-open-video').onclick = () => $('file-video').click();
    $('btn-clear-video').onclick = () => { clearVideo(); toast('Video / CD+G rimosso.', 1800); };
    $('ctl-video-mute').addEventListener('change', e => {
      const v = vidEl();
      if (v) v.muted = e.target.checked;
      S.video.audioFromVideo = !e.target.checked;
      toast(e.target.checked ? ' Audio del video disattivato: resta la base del brano' : ' Audio del video attivo', 2200);
    });
    $('ctl-video-op').addEventListener('input', e => {
      S.video.op = (+e.target.value) / 100;
      $('val-video-op').textContent = e.target.value + '%';
      if (S.video.kind === 'cdg') {
        const fx = $('video-fx');
        if (fx && !fx.hidden) drawVideoLayer(fx.getContext('2d'), fx.width, fx.height);
      }
    });

    const dz = $('dropzone');
    ['dragenter', 'dragover'].forEach(ev => dz.addEventListener(ev, e => {
      e.preventDefault(); dz.classList.add('over');
    }));
    ['dragleave', 'drop'].forEach(ev => dz.addEventListener(ev, e => {
      e.preventDefault(); dz.classList.remove('over');
    }));
        dz.addEventListener('drop', async e => {
      const files = Array.from(e.dataTransfer.files || []);
      let videoFile = null;
      for (const f of files) {
        const ext = (f.name.split('.').pop() || '').toLowerCase();
        if (['kar', 'mid', 'midi'].includes(ext)) { caricaMidi(f); continue; }
        if (['cdg', 'bin', 'mp4', 'webm', 'mkv', 'avi', 'ogv', 'm4v', 'mov'].includes(ext) || f.type.startsWith('video/')) {
          videoFile = f; continue;
        }
        if (f.type.startsWith('audio/') || ['mp3', 'wav', 'ogg', 'oga', 'm4a', 'flac', 'aac', 'opus'].includes(ext)) {
          setPendingAudio(f);
        } else if (['lrc', 'srt', 'vtt'].includes(ext)) {
          setPendingLyrics(f);
        } else if (['txt', 'json', 'pitch', 'notes', 'csv', 'text'].includes(ext)) {
          // euristica: se il contenuto sembra un testo sincronizzato, è un testo
          const text = await (window.Subs && Subs.leggiTesto ? Subs.leggiTesto(f) : f.text());
          if (/\[\d{1,3}:\d{2}/.test(text) || /-->/.test(text) || /WEBVTT/i.test(text)) setPendingLyrics(f);
          else setPendingPitch(f);
        }
      }
      if (!files.length) toast('Nessun file ricevuto: trascina una base .kar/.mid o audio + testo .lrc.', 4600);
      // video/CD+G associato dopo l'avvio del brano (MP3+G: il .mp3 è l'audio)
      if (videoFile) setTimeout(() => setVideoFile(videoFile), 400);
    });

    /* player */
    $('btn-back').onclick = () => {
      stopSong();
      chiudiPanel();
      showScreen('home');
      buildRecent();
    };
    $('btn-play').onclick = togglePlay;
    $('btn-stop').onclick = stopSong;
    $('btn-rew').onclick = () => {
      if (!S.song) return;
      S.player.seek(0);
      if (S.playing) S.player.play(0);
      updateProgressUI(0);
    };
    $('btn-full').onclick = () => {
      if (document.fullscreenElement) document.exitFullscreen();
      else document.documentElement.requestFullscreen().catch(() => toast('Schermo intero non disponibile.'));
    };
    $('btn-fs-exit').onclick = () => { if (document.fullscreenElement) document.exitFullscreen(); document.body.classList.remove('fs'); };   // v83 — 'fs' anche solo CSS (TV)
    document.addEventListener('fullscreenchange', syncFullscreen);
    $('btn-insieme').onclick = toggleInsieme;

    $('btn-download-kar').onclick = exportKar;
    /* palco live */
    $('ctl-viz').onchange = e => setLiveMode(e.target.value);
    $('ctl-fx').onchange = e => setLiveFx(e.target.value);
    $('ctl-applause').onchange = e => toggleApplause(e.target.checked);
    /* applausi accesi di default (si misurano appena il microfono è attivo) */
    if ($('ctl-applause').checked) {
      S.live.applause = true;
      const ap = $('applause');
      if (ap) ap.hidden = false;
    }
    $('btn-photo').onclick = scattaFoto;
    $('btn-rec').onclick = toggleRec;
    /* pulsanti rapidi: solo se esistono */
    const bCam = $('btn-camera'); if (bCam) bCam.onclick = toggleCamera;

    $('btn-download-lrc').onclick = () => {
      if (!S.song) return;
      const blob = new Blob([S.song.lrcText], { type: 'text/plain;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = (S.song.title || 'testo').replace(/[^\w\dàèéìòù -]+/gi, '_') + '.lrc';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    };

    /* progress / seek */
    const prog = $('progress');
    const seekFromEvent = e => {
      const r = prog.getBoundingClientRect();
      const x = Math.min(Math.max(e.clientX - r.left, 0), r.width);
      return (x / r.width) * (S.song ? S.song.duration : 0);
    };
    prog.addEventListener('pointerdown', e => {
      if (!S.song) return;
      S.seeking = true;
      prog.setPointerCapture(e.pointerId);
      S.player.seek(seekFromEvent(e));
      seekVideo(S.player.currentTime());
      updateProgressUI(S.player.currentTime());
    });
    prog.addEventListener('pointermove', e => {
      if (!S.seeking || !S.song) return;
      S.player.seek(seekFromEvent(e));
      seekVideo(S.player.currentTime());
      updateProgressUI(S.player.currentTime());
    });
    prog.addEventListener('pointerup', () => { S.seeking = false; });
    prog.addEventListener('pointercancel', () => { S.seeking = false; });

    /* slider */
    $('ctl-volume').addEventListener('input', e => {
      S.volume = e.target.value / 100;
      if (S.master) S.master.gain.value = S.volume;
      $('val-volume').textContent = e.target.value + '%';
      inviaAudioTV();   /* v95.36 */
    });
    let tempoTimer = 0, keyTimer = 0;
    $('ctl-tempo').addEventListener('input', e => {
      $('val-tempo').textContent = e.target.value + '%';
      clearTimeout(tempoTimer);
      tempoTimer = setTimeout(() => { S.rate = e.target.value / 100; S.player && S.player.setRate(S.rate); inviaAudioTV(); }, 60);   /* v95.36 */
    });
    $('ctl-key').addEventListener('input', e => {
      $('val-key').textContent = (e.target.value > 0 ? '+' : '') + e.target.value;
      clearTimeout(keyTimer);
      keyTimer = setTimeout(() => { S.keySemi = parseInt(e.target.value, 10); S.player && S.player.setKey(S.keySemi); inviaAudioTV(); }, 60);   /* v95.36 */
    });
    $('ctl-offset').addEventListener('input', e => {
      S.offsetMs = parseInt(e.target.value, 10);
      $('val-offset').textContent = S.offsetMs + ' ms';
    });
    $('ctl-scale').addEventListener('input', e => {
      S.lyrScale = parseInt(e.target.value, 10) / 100;
      $('val-scale').textContent = e.target.value + '%';
    });
    $('ctl-echo').addEventListener('change', e => {
      const c = S.mic.chain;
      if (!c) return;
      if (e.target.checked) c.setFx(c.fx.reverb, 0.35, c.fx.ring, c.fx.ringHz);
      else c.applyPreset(S.fx.preset);
    });
    const micMonitor = on => {
      S.micMonitor = !!on;
      if (S.mic.chain) S.mic.chain.setMonitor(S.micMonitor);
      const a = $('ctl-monitor'), b = $('ctl-monitor-mic');
      if (a) a.checked = !!on;
      if (b) b.checked = !!on;
      toast(S.micMonitor ? 'Monitor attivo: highpass, noise gate e compressore' : 'Monitor microfono spento', 2400);
    };
    const cm = $('ctl-monitor');
    if (cm) cm.addEventListener('change', () => micMonitor(cm.checked));
    const cm2 = $('ctl-monitor-mic');
    if (cm2) cm2.addEventListener('change', () => micMonitor(cm2.checked));

    /* microfono */
    const bm = $('btn-mic'); if (bm) bm.onclick = toggleMic;
    const bmh = $('btn-mic-home'); if (bmh) bmh.onclick = toggleMic;

    /* tema chiaro/scuro */
    const themeBtns = [$('btn-theme'), $('btn-theme2')].filter(Boolean);
    themeBtns.forEach(b => b.onclick = toggleTheme);
    /* v95.5 — le impostazioni del menu restano all'ultima configurazione usata */
    persistiMenu();
    const sfSel = $('ctl-sfondo');
    if (sfSel) sfSel.addEventListener('change', () => impostaSfondo(sfSel.value));
    /* v95.24 — modalita' device debole: salvata qui e comandata alla TV */
    const chkDeb = $('ctl-debole');
    if (chkDeb) {
      try { chkDeb.checked = !!(window.PALCO_DEBOLE || localStorage.getItem('palco-debole') === '1'); } catch (e) { /* noop */ }
      chkDeb.addEventListener('change', () => {
        const on = chkDeb.checked;
        try { localStorage.setItem('palco-debole', on ? '1' : '0'); } catch (e) { /* noop */ }
        window.PALCO_DEBOLE = on;
        if (on) window.PALCO_AUDIO_LEGGERO = true;
        try { inviaRegiaTV('debole:' + (on ? '1' : '0')); } catch (e) { /* noop */ }
        try { aggiornaLimiter(); } catch (e) { /* noop */ }
        toast(on ? 'Modalità device debole attiva (vale anche per la TV)' : 'Modalità device debole spenta', 2600);
        try { updateViz(true); } catch (e) { /* noop */ }
      });
    }
    ripristinaMenu();
    try {
      const sf0 = localStorage.getItem('palco-set-ctl-sfondo');
      if (sf0) impostaSfondo(sf0);
    } catch (e) { /* noop */ }
    /* v95.26 — diagnostica audio: la TV mostra i numeri (foto) e fa sentire un bip */
    const btnDiag = $('btn-diag');
    if (btnDiag) btnDiag.onclick = () => {
      let ok = false;
      try { ok = inviaRegiaTV('diag'); } catch (e) { /* noop */ }
      if (ok) { toast('Diagnostica avviata sulla TV', 2200); return; }
      toast('TV non collegata: apro la diagnostica su QUESTO telefono', 3000);
      diagnosticaAudio();
    };
    const bt = $('btn-temi');
    const bf = $('mn-font');
    if (bf) bf.onclick = apriFont;   /* il menù lo chiude nav.js, come per «Temi» */
    const bfc = $('btn-font-chiudi');
    if (bfc) bfc.onclick = chiudiFont;
    const mf = $('modal-font');
    if (mf) mf.addEventListener('click', e => { if (e.target === mf) chiudiFont(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') chiudiFont(); });
    if (bt) bt.onclick = apriTemi;
    const btc = $('btn-temi-chiudi');
    if (btc) btc.onclick = () => $('modal-temi').classList.remove('show');
    const mt = $('modal-temi');
    if (mt) mt.addEventListener('click', e => { if (e.target === mt) mt.classList.remove('show'); });
    aggiornaIconaTema();

    /* banco strumenti (la scelta resta salvata) */
    let sfSalvato = null;
    try { sfSalvato = localStorage.getItem('palco-sf'); } catch (e) {}
    if (sfSalvato && /^((soundfont\/)?[\w.-]+|https:\/\/raw\.githubusercontent\.com\/[\w.\/-]+)\.sf2$/.test(sfSalvato) && !window.PALCO_AUDIO_LEGGERO && !/[?&](tv|TV)=1/.test(location.search) && !/TV|SmartTV|Android TV|CrKey|Bravia|Viera|Tizen|webOS|NetCast|HbbTV/i.test(navigator.userAgent || '')) S.sfUrl = sfSalvato;   /* v95.19: in TV il banco leggero vince sulla scelta salvata */
    const sf = $('ctl-sf');
    if (sf) sf.value = S.sfUrl;
    if (sf) sf.addEventListener('change', e => {
      S.sfUrl = e.target.value;
      try { localStorage.setItem('palco-sf', S.sfUrl); } catch (err) {}
      const nome = e.target.value.indexOf('GeneralUser') >= 0 ? 'GeneralUser GS' : 'TimGM6mb';
      toast(' Banco strumenti: ' + nome + ' — vale dal prossimo brano', 2600);
    });

    /* mix degli strumenti: si applica subito, anche a un brano in corso */
    const MIX_NOMI = {
      banda: 'Banda · melodia chiara',
      bandaPiena: 'Banda piena (vecchio mix)',
      leggero: 'Leggero',
      senzaBatt: 'Senza batteria',
      soloMelodia: 'Solo melodia',
      senzaMelodia: 'Senza melodia',
    };
    const applicaMix = (nome) => {
      const p = S.player;
      S.mix = nome;
      if (!p || !p.setMix) return;
      try { p.setMix(nome, p._chMelodia, S.melodia); } catch (e) { /* noop */ }
      try { localStorage.setItem('palco-mix', nome); } catch (e) {}
      inviaAudioTV();   /* v95.36 */
      toast('Strumenti: ' + (MIX_NOMI[nome] || nome), 2000);
    };
    let mixSalvato = null;
    try { mixSalvato = localStorage.getItem('palco-mix'); } catch (e) {}
    const mx = $('ctl-mix');
    if (mx && mixSalvato && MIX_NOMI[mixSalvato]) { mx.value = mixSalvato; S.mix = mixSalvato; }
    if (mx) mx.addEventListener('change', e => applicaMix(e.target.value));
    /* v95.38 controllo Melodia separato, vivo anche verso TV */
    const cmel = $('ctl-melodia');
    let melSalvata = null;
    try { melSalvata = parseFloat(localStorage.getItem('palco-melodia')); } catch (e) {}
    if (isFinite(melSalvata)) S.melodia = Math.max(0, Math.min(1.5, melSalvata));
    if (cmel) {
      cmel.value = Math.round((S.melodia || 1.15) * 100);
      const vm0 = $('val-melodia'); if (vm0) vm0.textContent = cmel.value + '%';
      cmel.addEventListener('input', () => {
        S.melodia = Math.max(0, Math.min(1.5, (parseInt(cmel.value, 10) || 0) / 100));
        const vm = $('val-melodia'); if (vm) vm.textContent = cmel.value + '%';
        try { localStorage.setItem('palco-melodia', String(S.melodia)); } catch (e) {}
        const pp = S.player;
        if (pp && pp.setMix) { try { pp.setMix(S.mix, pp._chMelodia, S.melodia); } catch (e) {} }
        inviaAudioTV();
      });
    }

    /* aggiornamento PWA: il tasto vive nel menù (nav.js) */
    const btnUpd = $('btn-update-app');
    if (btnUpd) btnUpd.onclick = aggiornaApp;

    /* riduzione voce */
    ['orig', 'karaoke', 'acap'].forEach(m => {
      $('voice-' + m).addEventListener('change', e => { if (e.target.checked) setVoiceMode(m); });
    });

    /* auto-karaoke lab */
    $('btn-open-sync').onclick = openSync;
    $('btn-sync-back').onclick = () => { stopSyncPlayback(); showScreen('home'); };
    $('sync-pick-audio').onclick = () => $('file-sync-audio').click();
    $('file-sync-audio').addEventListener('change', e => {
      const f = e.target.files[0]; e.target.value = '';
      if (f) syncPickAudio(f);
    });
    $('sync-auto').onclick = syncAuto;
    $('sync-fetch').onclick = scaricaTesto;
    $('sync-tap-start').onclick = startTap;
    $('sync-tap-btn').onclick = tapNow;
    $('sync-tap-undo').onclick = undoTap;
    $('sync-tap-end').onclick = finishTap;
    $('sync-use').onclick = useSyncResult;
    $('sync-download').onclick = downloadSyncLrc;
    $('sync-download-kar').onclick = exportKarLab;

    /* catalogo */
    $('btn-open-catalog').onclick = openCatalog;
    try { $('btn-tv').onclick = () => window.TELECOM && TELECOM.apriSheet(); } catch (e) { /* noop */ }
    try {
      const sc = $('catalog-cartelle');
      if (sc) sc.addEventListener('change', () => {
        S.catalog.cartella = sc.value;
        renderCatalog();
      });
      const sv = $('catalog-svuota');
      if (sv) sv.onclick = svuotaBasiMie;
      const sm = $('menu-svuota-catalogo');
      if (sm) sm.onclick = () => { svuotaBasiMie(); document.getElementById('menu').hidden = true; };
    } catch (e) { /* noop */ }
    /* le tue basi: collega file .mid/.kar propri (restano in locale) */
    try {
      const ib = $('input-basi-mie');
      const ic = $('input-cartella-mie');
      const campoCartella = () => (($('nome-cartella') || {}).value || '').trim();
      $('btn-collega-basi').onclick = () => ib && ib.click();
      $('btn-collega-cartella').onclick = () => ic && ic.click();
      if (ib) ib.onchange = async () => {
        const files = [...(ib.files || [])];
        ib.value = '';
        if (!files.length) { toast('Nessun file ricevuto. Riprova e conferma la scelta della cartella.', 4200); return; }
        toast('⏳ Caricamento di ' + files.length + ' file…', 2600);
        const agg = await aggiungiBasiMie(files, campoCartella());
        toast('✅ ' + (agg || 0) + ' basi caricate. Nel catalogo: il selettore 📁 Cartelle.', 4200);
        renderCatalog();
      };
      if (ic) ic.onchange = async () => {
        const files = [...(ic.files || [])];
        ic.value = '';
        if (!files.length) { toast('Nessun file ricevuto. Riprova.', 3200); return; }
        const agg2 = await aggiungiBasiMie(files, '');
        toast('✅ ' + (agg2 || 0) + ' basi caricate.', 3200);
        renderCatalog();
      };
      ripristinaBasiMie();
    } catch (e) { /* noop */ }
    $('btn-catalog-back').onclick = () => showScreen('home');
    $('btn-catalog-refresh').onclick = async () => {
      S.catalog.loaded = false;
      S.catalog.basiCaricate = false;
      await loadCatalog();
      renderCatalog();
    };
    $('catalog-search').addEventListener('input', e => { S.catalog.q = e.target.value; renderCatalog(); });
    ['all', 'ita', 'int', 'extra'].forEach(l => {
      $('lang-' + l).addEventListener('change', e => { if (e.target.checked) { S.catalog.lang = l; segnaFiltri(); renderCatalog(); } });
    });
    $('ctl-all').addEventListener('change', e => { S.catalog.showAll = e.target.checked; segnaFiltri(); renderCatalog(); });

    /* filtri rapidi sopra la lista */
    document.querySelectorAll('#catalog-filters .chip-btn').forEach(b => {
      b.addEventListener('click', () => {
        const f = b.dataset.f;
        if (f === 'tutti') { S.catalog.showAll = false; S.catalog.lang = 'all'; }
        else if (f === 'base') { S.catalog.showAll = false; S.catalog.lang = 'all'; }
        else if (f === 'info') { S.catalog.showAll = true; S.catalog.lang = 'all'; }
        else { S.catalog.lang = f; }
        ['all', 'ita', 'int', 'extra'].forEach(l => { const r = $('lang-' + l); if (r) r.checked = (S.catalog.lang === l); });
        segnaFiltri();
        renderCatalog();
      });
    });

    /* ---------- barra di navigazione in basso ---------- */
    /* la barra in basso è collegata da nav.js; qui solo il catalogo residuo */
    document.querySelectorAll('#tabbar .tab').forEach(t => {
      if (t.id === 'tab-gioca' || t.id === 'tab-menu') return;
      t.addEventListener('click', () => {
        const sc = t.dataset.schermata;
        if (sc === 'sync') { openSync(); return; }
        showScreen('home');
      });
    });

    /* ---------- modale «Chi sale sul palco?» ---------- */
    document.querySelectorAll('#canta-mode .seg-btn').forEach(b => {
      b.addEventListener('click', () => {
        CANTA.mode = b.dataset.mode === 'duetto' ? 'duetto' : 'solo';
        document.querySelectorAll('#canta-mode .seg-btn').forEach(x => x.classList.toggle('on', x === b));
        $('canta-b-field').hidden = CANTA.mode !== 'duetto';
      });
    });
    [['canta-a-chips', 'canta-a-nome'], ['canta-b-chips', 'canta-b-nome']].forEach(([cid, iid]) => {
      document.querySelectorAll('#' + cid + ' .chip-btn').forEach(b => {
        b.addEventListener('click', () => {
          const v = b.dataset.nome || '';
          $(iid).value = v;
          segnaChip(cid, v);
        });
      });
      $(iid).addEventListener('input', () => segnaChip(cid, $(iid).value.trim()));
    });
    $('btn-canta-annulla').onclick = () => $('modal-canta').classList.remove('show');
    $('btn-canta-coda').onclick = () => {
      const s = CANTA.song;
      $('modal-canta').classList.remove('show');
      if (s && window.EXTRA) {
        window.EXTRA.addToCoda({ id: s.slug || (s.t + '|' + s.a), title: s.t, artist: s.a, slug: s.slug, url: s.url || '' });
      }
    };
    $('btn-canta-start').onclick = () => avviaConScelta();

    /* modale */
    $('btn-retry').onclick = () => {
      $('modal-results').classList.remove('show');
      if (S.song) startCountdown(() => { resetScore(); playFromBeginning(); });
    };
    $('btn-tolibrary').onclick = () => {
      $('modal-results').classList.remove('show');
      stopSong();
      showScreen('home');
      buildRecent();
    };

    /* sblocco audio al primo gesto dell'utente (politica autoplay) */
    const unlock = () => { try { ensureCtx(); } catch (e) { /* noop */ } };
    document.addEventListener('pointerdown', unlock);
    document.addEventListener('keydown', unlock);

    /* tastiera */
    document.addEventListener('keydown', e => {
      if (e.target.matches('input, textarea, select')) return;
      if ($('screen-sync').classList.contains('active') && S.sync.tapMode && e.code === 'Space') {
        e.preventDefault(); tapNow(); return;
      }
      if (!$('screen-player').classList.contains('active')) return;
      if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
      else if (e.key === 'ArrowLeft' && S.song) { S.player.seek(S.player.currentTime() - 5); seekVideo(S.player.currentTime()); if (S.playing) {} else updateProgressUI(S.player.currentTime()); }
      else if (e.key === 'ArrowRight' && S.song) { S.player.seek(S.player.currentTime() + 5); seekVideo(S.player.currentTime()); if (!S.playing) updateProgressUI(S.player.currentTime()); }
      else if (e.key === 'r' || e.key === 'R') { if (S.song) { S.player.seek(0); seekVideo(0); if (S.playing) S.player.play(0); updateProgressUI(0); } }
      else if (e.key === 'Escape') { chiudiPanel(); }
    });

    window.addEventListener('resize', resizeViz);
    window.addEventListener('resize', () => { FIT.last = 0; fitCurrentFontSoon(); });
    window.addEventListener('orientationchange', () => { FIT.last = 0; setTimeout(fitCurrentFontSoon, 250); });
  }

  /* ---------------- avvio ---------------- */
  function init() {
    bind();
    chiudiPanel();          // palco a tutto schermo: il pannello si apre con l'ingranaggio
    renderPending();
    buildRecent();
    showScreen('home');
    ripristinaFontPalco();
    // dizionario esteso in background (migliora la divisione in parole)
    try { MIDI.caricaDizionario('data/dizionario.txt').then(ok => { if (ok) console.log('dizionario esteso caricato'); }).catch(() => {}); } catch (e) {}
    /* registrazione SW e prompt installazione: in cima al modulo (v95.14) */
    /* controllo versione remota: se il sito serve una versione più nuova di
       quella in memoria (PWA in cache), mostra un banner e si ricarica da sola.
       Così gli aggiornamenti arrivano sempre, senza hard refresh. */
    const checkVersione = async () => {
      try {
        const r = await fetch('versione.txt?t=' + Date.now(), { cache: 'no-store' });
        const remota = (await r.text()).trim();
        if (!remota || remota === VERSIONE) {
          try { localStorage.removeItem('palco-agg-provata'); } catch (e) { /* noop */ }
          return;
        }
        /* v95.9 — anti-loop rafforzato: se per questa versione remota abbiamo
           GIÀ fatto il tentativo automatico e la differenza resta (cache vecchia
           o file non allineati), non mostriamo più il banner a ogni apertura:
           niente ricarichi/aggiornamenti a raffica. Resta il pulsante
           «Aggiorna» nel menù per chi vuole riprovare a mano. */
        let giaProvata = null;
        try { giaProvata = localStorage.getItem('palco-agg-provata'); } catch (e) { /* noop */ }
        if (giaProvata === remota) return;
        const S = window.PALCO && window.PALCO.S;
        const inRiproduzione = S && (S.playing || (S.song && S.song.playing));
        let barra = document.getElementById('auto-aggiorna');
        if (!barra) {
          barra = document.createElement('div');
          barra.id = 'auto-aggiorna';
          barra.setAttribute('role', 'button');
          barra.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);bottom:14px;z-index:9999;' +
            'background:#1D4ED8;color:#fff;font-weight:800;padding:12px 18px;border-radius:14px;' +
            'box-shadow:0 8px 30px rgba(0,0,0,.5);cursor:pointer;font-size:15px;text-align:center;max-width:92vw';
          /* v95.2 — il tocco fa l'aggiornamento VEROChe svuota le cache), non un reload nudo */
          barra.addEventListener('click', () => aggiornaApp());
          document.body.appendChild(barra);
        }
        barra.textContent = '🔄 Nuova versione ' + remota + ' disponibile — tocca per aggiornare';
        /* v95.2 — anti-loop: UN SOLO tentativo automatico per versione remota.
           Se dopo il ricarico c'è ancora differenza (cache HTTP vecchia, o i due
           file non allineati sul server) NON si ricarica all'infinito: resta il
           banner e l'utente aggiorna con un tocco (aggiornaApp svuota le cache). */
        let provata = null;
        try { provata = localStorage.getItem('palco-agg-provata'); } catch (e) { /* noop */ }
        if (provata === remota) return;          // già provato per questa versione
        if (!inRiproduzione) {
          try { localStorage.setItem('palco-agg-provata', remota); } catch (e) { /* noop */ }
          setTimeout(() => { try { location.reload(); } catch (e) { /* noop */ } }, 4000);
        }
      } catch (e) { /* offline o file assente: niente di grave */ }
    };
    setTimeout(checkVersione, 3000);
    setInterval(checkVersione, 5 * 60 * 1000);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  /* per test/debug da console */
  /* API usata dal modulo extra (serata, presentatore, EQ, registrazione) */
  /* ---- API microfono pulito (porting da sci-fi_karaoke) ---- */
  async function calibraRumore() {
    const c = S.mic.chain;
    if (!c) { toast('Attiva prima il microfono.', 2200); return null; }
    toast('Calibrazione: resta in silenzio per un secondo…', 1800);
    const thr = await c.calibrate(1400);
    S.gate.threshold = thr;
    const sl = $('ctl-gate');
    if (sl) sl.value = String(Math.round(thr * 1000));
    const v = $('val-gate');
    if (v) v.textContent = Math.round(20 * Math.log10(Math.max(1e-4, thr))) + ' dB';
    toast('Soglia del noise gate: ' + Math.round(20 * Math.log10(Math.max(1e-4, thr))) + ' dB', 2400);
    return thr;
  }

  function impostaFx(nome) {
    S.fx.preset = nome;
    const c = S.mic.chain;
    if (c) c.applyPreset(nome);
    document.querySelectorAll('#fx-presets .btn').forEach(b => {
      b.classList.toggle('on', (b.dataset.fx || '') === nome);
    });
    toast('Effetti voce: ' + ((window.MicFX && MicFX.PRESET[nome] && MicFX.PRESET[nome].label) || nome), 1800);
  }

  function setCuffie(on) {
    S.cuffie = !!on;
    const b = $('ctl-cuffie');
    if (b) b.checked = S.cuffie;
    const hint = $('cuffie-hint');
    if (hint) hint.textContent = S.cuffie
      ? 'Cuffie: filtri del browser disattivati, qualità massima.'
      : 'Altoparlanti: anti-eco e anti-fruscio del dispositivo attivi.';
    // riavvia il microfono con i nuovi constraint
    if (S.mic.on) { stopMic(); toggleMic(); }
  }

  function setKey(v) {
    S.keySemi = v;
    if (S.player && S.player.setKey) S.player.setKey(v);
    const k = $('ctl-key');
    if (k) k.value = String(v);
    toast('Tonalità: ' + (v > 0 ? '+' : '') + v, 1400);
  }
  function setRate(v) {
    S.rate = Math.max(0.5, Math.min(1.5, v));
    if (S.player && S.player.setRate) S.player.setRate(S.rate);
    const r = $('ctl-tempo');
    if (r) r.value = String(Math.round(S.rate * 100));
    toast('Tempo: ' + Math.round(S.rate * 100) + '%', 1400);
  }
  function playerState() {
    const t = S.player ? S.player.currentTime() : 0;
    return {
      playing: !!S.playing,
      time: t,
      dur: S.song ? S.song.duration : 0,
      title: S.song ? S.song.title : '',
      artist: S.song ? S.song.artist : '',
      key: S.keySemi || 0,
      rate: S.rate || 1,
      idx: S.lyrIdx == null ? -1 : S.lyrIdx,
    };
  }

  window.PALCO = {
    S, SF2, MIDI,
    toast, fmtTime, scaricaBlob, updateProgressUI, updateLyrics,
    seekVideo, avviaDaCoda, startSong, toggleMic, toggleRec, scattaFoto,
    toggleCamera, stopCamera,
    toggleTheme, beep, ensureCtx, audioProfilo, eMobile, impostaSfondo, setLiveMode, setLiveFx, aggiornaLimiter, diagnosticaAudio,
    statoAudioRegia, applicaAudioRemoto, inviaAudioTV,   /* v95.36 */
    showScreen, apriCanta, openCatalog, avviaDalCatalogo, loadCatalog,
    MicFX: window.MicFX, calibraRumore, impostaFx, setCuffie,
    renderLyrics, toggleInsieme, duettoAttivo, assegnaDuetti, insiemeAutomatico,
    fitCurrentFont, fitCurrentFontSoon,
    apriTemi, aggiornaApp, VERSIONE, caricaMidi, aggiungiBasiMie, rimuoviBasiMie, svuotaBasiMie, S,
    apriFont, chiudiFont, setFontPalco, fontPalcoCorrente, FONT_PALCO,
    /* telecomando TV: quando la TV è collegata i comandi vanno LÀ (v76) */
    togglePlay: (...a) => { if (window.TELECOM && TELECOM.deveInviare && TELECOM.deveInviare()) return TELECOM.inviaCmd('toggle'); return togglePlay(...a); },
    seekVideo: (t2) => { if (window.TELECOM && TELECOM.deveInviare && TELECOM.deveInviare()) { const S2 = S; const d = (t2 > ((S2.player && S2.player.currentTime()) || 0)) ? 'seek+' : 'seek-'; return TELECOM.inviaCmd(d); } return seekVideo(t2); },
    /* v95.36: valori ASSOLUTI via comando audio (prima tone+/tempo+
       incrementali e stato locale mai aggiornato) */
    setKey: (k) => { if ((window.TELECOM && TELECOM.deveInviare && TELECOM.deveInviare()) || (window.PALCO_CAST && PALCO_CAST.connesso)) { S.keySemi = k; const el = $('ctl-key'); if (el) el.value = String(k); inviaAudioTV(); return; } return setKey(k); },
    setRate: (r) => { if ((window.TELECOM && TELECOM.deveInviare && TELECOM.deveInviare()) || (window.PALCO_CAST && PALCO_CAST.connesso)) { S.rate = Math.max(0.5, Math.min(1.5, r)); const el = $('ctl-tempo'); if (el) el.value = String(Math.round(S.rate * 100)); inviaAudioTV(); return; } return setRate(r); },
    playerState,
    setTema, temaCorrente, TEMI,
  };

})();
