/* ============================================================
 * PALCO — funzioni extra: presentatore, serata, duetto, classifica,
 * scorri versi, ripeti verso, registrazione del canto, condivisione.
 * Tutto client-side, nessun sintetizzatore (il metronomo/guida usano
 * i campioni di percussione del banco GM).
 * ============================================================ */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const A = () => window.PALCO;

  /* ---------------- utilità ---------------- */
  const LS = {
    get(k, def) { try { const v = localStorage.getItem(k); return v == null ? def : JSON.parse(v); } catch (e) { return def; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* noop */ } },
  };
  function TX(msg, ms) {
    const api = A();
    if (api && api.toast) { api.toast(msg, ms); return; }
    try { const t = document.createElement('div'); t.textContent = msg; } catch (e) { /* noop */ }
  }
  const ripetiTesto = s => String(s || '').replace(/[^\w\dàèéìòù -]+/gi, '_').slice(0, 60) || 'palco';
  const scuoti = (id, ms) => { const el = $(id); if (!el) return; el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); };

  /* ---------------- PRESENTATORE ---------------- */
  const PRES = {
    on: false,
    name: 'Digi',
    voice: 'it',
    timer: null,
    names: ['Digi', 'Kira', 'Leo', 'Nova'],
    frasi: {
      intro: [
        'Ciao a tutti, benvenuti al karaoke! Io sono {N}.',
        'Una serata, una canzone: preparate la voce!',
        'Chi canta, vive due volte. Si parte!',
        'Buonasera a tutti! Io sono {N}: che serata ci aspetta.',
        'Luci, microfono, azione: si comincia!',
      ],
      brano: [
        'E adesso: {T}. Che spettacolo!',
        'Parole loro, musica nostra: {T}. Forza!',
        'Tra luci e applausi arriva {T}. Si canta!',
        'In arrivo una canzone che conoscete tutti: {T}!',
        'Preparate le mani e la voce: {T}!',
      ],
      fine: [
        'Bravissimi! Grazie per questa canzone.',
        'Che voce! Mi raccomodo, si riparte presto.',
        'Grazie di cuore, a presto con un’altra canzone!',
        'Che emozione, signori! Grazie davvero.',
        'Applausi, applausi, applausi: che serata!',
      ],
    },
  };

  function presFrase(tipo, testo) {
    const lista = PRES.frasi[tipo] || PRES.frasi.intro;
    const f = lista[Math.floor(Math.random() * lista.length)];
    return f.replace('{N}', PRES.name).replace('{T}', testo || '');
  }

  /* ---- voce del presentatore (sintesi vocale) ---- */
  const VOCE = {
    Digi: { pitch: 0.82, rate: 1.0 },
    Kira: { pitch: 1.38, rate: 1.06 },
    Leo: { pitch: 1.0, rate: 1.0 },
    Nova: { pitch: 1.24, rate: 1.03 },
  };
  let _vociCache = null;
  function caricaVoci() {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      const v = window.speechSynthesis.getVoices();
      if (v && v.length) _vociCache = v;
    } catch (e) { /* noop */ }
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    caricaVoci();
    try { window.speechSynthesis.onvoiceschanged = caricaVoci; } catch (e) { /* noop */ }
  }

  /* parla la frase; restituisce la durata stimata in ms (0 se nessuna voce) */
  function presParla(testo) {
    if (typeof window === 'undefined' || (!('speechSynthesis' in window) && !window.PALCO_VOCE)) return 0;
    try {
      const t = String(testo)
        .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, ' ')
        .replace(/\s+/g, ' ').trim();
      if (!t) return 0;
      if (window.PALCO_VOCE) { window.PALCO_VOCE.parla(t, (VOCE[PRES.name] || { pitch: 1, rate: 1 })); return Math.max(1600, t.length * 62); }
      const u = new SpeechSynthesisUtterance(t);
      const cfg = VOCE[PRES.name] || { pitch: 1, rate: 1 };
      u.lang = PRES.voice || 'it-IT';
      u.pitch = Math.max(0, Math.min(2, cfg.pitch));
      u.rate = Math.max(0.5, Math.min(2, cfg.rate));
      u.volume = 1;
      let voci = _vociCache;
      if (!voci || !voci.length) { try { voci = window.speechSynthesis.getVoices(); } catch (e) { voci = null; } }
      const it = (voci || []).filter(v => (v.lang || '').toLowerCase().indexOf('it') === 0);
      if (it.length) u.voice = it[0];
      else if (voci && voci.length) u.voice = voci[0];
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(u);
      return Math.max(1600, t.length * 62);
    } catch (e) { return 0; }
  }

  function presShow(testo, tipo) {
    /* DJ-Fx: splash animato + voce (mp3 registrata o TTS) */
    if (window.DJFX) {
      const forma = tipo === 'fine' ? 'cuore' : tipo === 'brano' ? 'fulmine' : 'stella';
      window.DJFX.mostra({ testo, forma, tipo: tipo || 'intro' });
      return;
    }
    if (!PRES.on) return;
    const el = $('presentatore');
    if (!el) return;
    el.classList.add('show');
    el.classList.add('speaking');
    el.hidden = false;
    if ($('pres-text')) $('pres-text').textContent = testo;
    // la voce: se il browser la ha, la frase si ascolta davvero
    const dur = presParla(testo);
    clearTimeout(PRES.timer);
    PRES.timer = setTimeout(presHide, dur ? dur + 800 : 2600 + Math.min(2400, testo.length * 28));
  }
  function presHide() {
    if (window.DJFX) { window.DJFX.nascondi(); return; }
    const el = $('presentatore');
    if (el) { el.classList.remove('show'); el.classList.remove('speaking'); el.hidden = true; }
    clearTimeout(PRES.timer);
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try { window.speechSynthesis.cancel(); } catch (e) { /* noop */ }
    }
  }

  /* ---------------- SERATA (coda) ---------------- */
  const SERATA = { coda: [], attiva: false, idx: -1 };

  function serataSave() {
    LS.set('palco-serata', SERATA.coda);
    renderCoda();
    const n = SERATA.coda.length;
    const a = $('coda-n'), b = $('coda-n-2');
    if (a) a.textContent = n;
    if (b) b.textContent = n;
    /* anche il contatore nella barra in basso */
    const tb = $('tab-coda-n');
    if (tb) { tb.textContent = n; tb.hidden = n <= 0; }
  }

  /* nomi dei due cantanti (duetto): appaiono sul badge del palco e nel
     risultato, così la serata sa chi è chi */
  function setCantanti(a, b) {
    SERATA.cantanti = { a: a || 'Cantante A', b: b || 'Cantante B' };
    const badge = $('duetto-badge');
    if (badge) {
      const ea = badge.querySelector('.duetto-a');
      const eb = badge.querySelector('.duetto-b');
      if (ea) ea.textContent = SERATA.cantanti.a;
      if (eb) eb.textContent = SERATA.cantanti.b;
    }
    const grid = $('res-duetto-grid');
    if (grid) {
      const divs = grid.querySelectorAll('div');
      if (divs[0]) divs[0].textContent = SERATA.cantanti.a;
      if (divs[1]) divs[1].textContent = SERATA.cantanti.b;
    }
  }

  function renderCoda() {
    const ul = $('coda-list');
    if (!ul) return;
    ul.innerHTML = '';
    if (!SERATA.coda.length) {
      ul.innerHTML = '<li class="coda-empty">Coda vuota: aggiungi i brani del catalogo o riempi la classifica.</li>';
      return;
    }
    SERATA.coda.forEach((c, i) => {
      const li = document.createElement('li');
      li.className = 'coda-item' + (i === SERATA.idx ? ' attiva' : '');
      const t = document.createElement('span');
      t.className = 'coda-tit';
      t.textContent = (i + 1) + '. ' + c.title + (c.artist ? ' — ' + c.artist : '');
      const rm = document.createElement('button');
      rm.className = 'coda-rm';
      rm.type = 'button';
      rm.textContent = '✕';
      rm.title = 'Togli dalla coda';
      rm.onclick = () => { SERATA.coda.splice(i, 1); serataSave(); };
      li.appendChild(t); li.appendChild(rm);
      ul.appendChild(li);
    });
  }

  function addToCoda(song) {
    if (!song) return;
    /* v87: chiave unica anche senza id (prima: undefined === undefined → solo il primo brano entrava!) */
    const chiave = (s) => s.id || s.slug || ((s.title || '') + '|' + (s.artist || ''));
    if (SERATA.coda.some(c => chiave(c) === chiave(song))) { TX('È già in coda.'); return; }
    SERATA.coda.push({
      id: song.id, slug: song.slug || song.id, title: song.title,
      artist: song.artist, url: song.url || '', bpm: song.bpm || 0,
    });
    serataSave();
    TX('In coda: ' + song.title, 2000);
  }

  function apriSerata() { renderCoda(); $('modal-serata').classList.add('show'); }
  function chiudiSerata() { $('modal-serata').classList.remove('show'); }

  async function serataStart() {
    if (!SERATA.coda.length) { TX('La coda è vuota.'); return; }
    const s = SERATA.coda[0];
    SERATA.idx = 0;
    SERATA.attiva = true;
    renderCoda();
    chiudiSerata();
    await avviaBranoCoda(s);
    TX('Serata: si canta ' + s.title, 2800);
  }

  async function avviaBranoCoda(s) {
    const api = A();
    if (!api || !api.avviaDaCoda) { window.dispatchEvent(new CustomEvent('palco:avvia', { detail: s })); return; }
    try { await api.avviaDaCoda(s); }
    catch (e) { TX('Brano non avviabile: ' + (e && e.message || e), 3000); }
  }

  function serataNext() {
    if (!SERATA.coda.length) return;
    SERATA.idx = (SERATA.idx + 1) % SERATA.coda.length;
    renderCoda();
    const s = SERATA.coda[SERATA.idx];
    if (s) avviaBranoCoda(s);
  }

  function serataClear() { SERATA.coda = []; SERATA.idx = -1; serataSave(); }

  /* ---------------- CLASSIFICA ---------------- */
  const CLASS = {
    key: 'palco-classifica',
    voci: [],
    carica() {
      CLASS.voci = LS.get(CLASS.key, []);
      if (!Array.isArray(CLASS.voci)) CLASS.voci = [];
    },
    salva() { LS.set(CLASS.key, CLASS.voci); renderClassifica(); },
    add(v) {
      CLASS.voci.push(v);
      CLASS.voci.sort((a, b) => b.stelle - a.stelle || b.punti - a.punti);
      CLASS.voci = CLASS.voci.slice(0, 50);
      CLASS.salva();
    },
    vota(i, up) {
      const v = CLASS.voci[i];
      if (!v) return;
      v.voti = (v.voti || 0) + (up ? 1 : -1);
      CLASS.voci.sort((a, b) => (b.voti || 0) - (a.voti || 0) || b.stelle - a.stelle);
      CLASS.salva();
    },
    svuota() { CLASS.voci = []; CLASS.salva(); },
  };

  function renderClassifica() {
    const el = $('classifica-list');
    if (!el) return;
    CLASS.carica();
    if (!CLASS.voci.length) {
      el.innerHTML = '<p class="class-empty">Nessun punteggio: canta un brano e salva il risultato.</p>';
      return;
    }
    el.innerHTML = '';
    CLASS.voci.slice(0, 8).forEach((v, i) => {
      const row = document.createElement('div');
      row.className = 'class-row';
      const nome = document.createElement('span');
      nome.className = 'class-nome';
      nome.textContent = (i + 1) + '. ' + v.nome + (v.brano ? ' · ' + v.brano : '');
      const punti = document.createElement('span');
      punti.className = 'class-punti';
      punti.textContent = '★' + v.stelle + ' · ' + v.punti;
      row.appendChild(nome); row.appendChild(punti);
      el.appendChild(row);
    });
    if (CLASS.voci.length > 8) {
      const more = document.createElement('p');
      more.className = 'class-more';
      more.textContent = '… altri ' + (CLASS.voci.length - 8) + ' risultati salvati';
      el.appendChild(more);
    }
  }

  /* ---------------- SCORRI VERSI + RIPETI VERSO ---------------- */
  const VERSI = { repeat: false };

  function versoCorrenteIdx() {
    const api = A();
    const S = api && api.S;
    if (!S || !S.song || !S.song.lines || !S.song.lines.length) return -1;
    return S.lyrIdx != null ? S.lyrIdx : -1;
  }

  function versoSeek(i) {
    const api = A();
    const S = api && api.S;
    if (!S || !S.song || !S.song.lines || !S.song.lines.length) return;
    const lines = S.song.lines;
    const idx = Math.max(-1, Math.min(lines.length - 1, i));
    if (idx < 0) { S.player.seek(0); return; }
    const t = Math.max(0, lines[idx].time - 0.15);
    S.player.seek(t);
    try { if (S.video && S.video.file) api.seekVideo(t); } catch (e) { /* noop */ }
    if (!S.playing) api.updateProgressUI && api.updateProgressUI(t);
    S.lyrIdx = -2;
    if (api.updateLyrics) api.updateLyrics(t);
  }

  function versoPrev() {
    const api = A();
    const i = versoCorrenteIdx();
    if (i <= 0) { versoSeek(0); TX('Primo verso'); return; }
    versoSeek(i - 1);
    scuoti('tap-prev', 200);
  }
  function versoNext() {
    const api = A();
    const S = api && api.S;
    const i = versoCorrenteIdx();
    if (!S || !S.song || !S.song.lines || i < 0 || i + 1 >= S.song.lines.length) { TX('Ultimo verso'); return; }
    versoSeek(i + 1);
    scuoti('tap-next', 200);
  }
  function toggleRepeat() {
    VERSI.repeat = !VERSI.repeat;
    const b = $('btn-repeat-verse');
    if (b) { b.classList.toggle('on', VERSI.repeat); b.title = VERSI.repeat ? 'Ripeti il verso: attivo' : 'Ripeti il verso'; }
    TX(VERSI.repeat ? 'Ripeti verso attivo' : 'Ripeti verso spento', 2000);
  }

  /* ---------------- METRONOMO + GUIDA ---------------- */
  const MET = {
    on: false, guida: false, bpm: 96, beat: 0, timer: null, next: 0, _test: false,
  };

  function metronomoTick() {
    const api = A();
    const S = api && api.S;
    if (!MET.on || !S) return;
    const ctx = S.ctx;
    const p = S.player && S.player.bell ? S.player : (S.synth && S.synth.bell ? S.synth : null);
    const beat = MET.beat;
    const down = beat % 4 === 0;
    const midi = down ? 81 : 76;
    if (p && p.bell) {
      p.bell(midi, MET.next, down ? 0.18 : 0.12, down ? 0.62 : 0.42);
    } else if (MET.guida && S.song && S.song.midi && S.player.ensureReady) {
      // nessun banco: nulla da suonare (niente oscillatori)
    }
    MET.beat++;
    MET.next += 60 / MET.bpm;
    const lag = MET.next - ctx.currentTime;
    MET.timer = setTimeout(metronomoTick, Math.max(20, lag * 1000 - 20));
  }

  function metronomoStart() {
    const api = A();
    const S = api && api.S;
    if (!S || !S.ctx) return;
    if (S.player && !S.player.bell && S.player.ensureReady) {
      // il banco non è ancora caricato: lo carichiamo (serve per il metronomo)
      S.sfReady = false;
      TX('Preparo il banco per il metronomo…', 2400);
      S.player.ensureReady(A().S.sfUrl).then(() => { A().S.sfReady = true; }).catch(() => { A().S.sfReady = false; });
    }
    if (!p) { TX('Il metronomo usa il banco GM: avvia un brano MIDI (o la demo) e riprova.', 4200); return; }
    MET.on = true;
    MET.beat = 0;
    MET.next = S.ctx.currentTime + 0.12;
    clearTimeout(MET.timer);
    metronomoTick();
    const b = $('btn-metronomo');
    if (b) { b.classList.add('on'); b.title = 'Metronomo attivo'; }
    TX('Metronomo ' + MET.bpm + ' BPM', 2000);
  }

  function metronomoStop() {
    MET.on = false;
    clearTimeout(MET.timer);
    const b = $('btn-metronomo');
    if (b) { b.classList.remove('on'); b.title = 'Metronomo'; }
  }

  function setBpm(v) {
    MET.bpm = Math.max(50, Math.min(180, v | 0));
    const val = $('val-bpm');
    if (val) val.textContent = MET.bpm + ' BPM';
    if (MET.on) { MET.on = false; metronomoStart(); }
    TX('' + MET.bpm + ' BPM', 1200);
  }

  function toggleGuida() {
    MET.guida = !MET.guida;
    const b = $('btn-guida');
    if (b) { b.classList.toggle('on', MET.guida); b.title = MET.guida ? 'Guida melodica attiva' : 'Guida melodica'; }
    if (MET.guida) guidaTick();
    TX(MET.guida ? ' Guida melodica attiva' : 'Guida melodica spenta', 2000);
  }

  /* la guida anticipa la nota del brano con il fischietto del banco GM:
     un campione acuto del canale 9, 0,4 s prima dell'inizio della nota.
     Viene chiamata a ogni frame del player (loop principale). */
  function guidaTick() {
    if (!MET.guida || MET._gBusy) return;
    MET._gBusy = true;
    try {
      const api = A(); const S = api && api.S;
      if (!S || !S.song || !S.song.midi || !S.song.pitch || !S.player || !S.player.bell) return;
      const t = S.player.currentTime();
      const p = S.song.pitch;
      for (let i = 0; i < p.length; i++) {
        const dt = p[i].s - t;
        if (dt > 0.45) break;
        if (dt > 0 && dt <= 0.42 && !p[i]._guidata) {
          p[i]._guidata = true;
          const midi = 84 + Math.max(0, Math.min(12, p[i].midi - 60));
          S.player.bell(midi, S.ctx.currentTime() + 0.02, 0.2, 0.35);
        }
        if (p[i].s < t - 1) p[i]._guidata = false;
      }
    } finally { MET._gBusy = false; }
  }

  /* ---------------- REGISTRAZIONE AUDIO DEL CANTO ---------------- */
  const REC = { rec: null, chunks: [], timer: null, start: 0, stream: null };

  function recAudioOn() { return !!(REC.rec && REC.rec.state !== 'inactive'); }

  async function toggleRecAudio() {
    const api = A();
    const S = api && api.S;
    if (recAudioOn()) { stopRecAudio(); return; }
    if (!S || !S.ctx) { TX('Audio non pronto.'); return; }
    if (!window.MediaRecorder) { TX('Registrazione audio non supportata.', 3200); return; }
    const tracks = [];
    try { if (S.recDest && S.masterFinal && !S._recConnessa) { S.masterFinal.connect(S.recDest); S._recConnessa = true; } } catch (e) {}
    if (S.recDest && S.recDest.stream) tracks.push(...S.recDest.stream.getAudioTracks());
    if (S.mic && S.mic.on && S.mic.det && S.mic.det.stream) tracks.push(...S.mic.det.stream.getAudioTracks());
    if (!tracks.length) { TX('Nessuna sorgente audio: attiva il microfono o avvia un brano.', 3200); return; }
    let mime = '';
    for (const m of ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4']) {
      try { if (MediaRecorder.isTypeSupported(m)) { mime = m; break; } } catch (e) {}
    }
    let rec;
    try { rec = new MediaRecorder(new MediaStream(tracks), mime ? { mimeType: mime } : undefined); }
    catch (e) { TX('Registratore non avviabile: ' + e.message, 3200); return; }
    REC.chunks = [];
    rec.ondataavailable = e => { if (e.data && e.data.size) REC.chunks.push(e.data); };
    rec.onstop = () => {
      const type = rec.mimeType || mime || 'audio/webm';
      const ext = type.includes('mp4') ? 'm4a' : 'webm';
      const blob = new Blob(REC.chunks, { type });
      const nome = ripetiTesto(S.song ? S.song.title : 'canto');
      api.scaricaBlob(blob, nome + '-canto', type);
      TX('Registrazione salvata ('+ Math.round(blob.size / 1048576 * 10) / 10 + ' MB)', 3400);
    };
    REC.rec = rec;
    REC.start = Date.now();
    try { rec.start(400); } catch (e) { REC.rec = null; TX('Registrazione non avviata: ' + e.message, 3000); return; }
    aggRecAudioBtn();
    REC.timer = setInterval(() => {
      const el = $('rec-audio-time');
      if (el) el.textContent = api.fmtTime ? api.fmtTime((Date.now() - REC.start) / 1000) : '';
    }, 500);
    TX('⏺ Registro la tua voce', 2400);
  }

  function stopRecAudio() {
    if (!REC.rec) return;
    if (REC.timer) clearInterval(REC.timer);
    try { if (REC.rec.state !== 'inactive') REC.rec.stop(); } catch (e) { /* noop */ }
    REC.rec = null;
    aggRecAudioBtn();
  }

  function aggRecAudioBtn() {
    const on = recAudioOn();
    const b = $('btn-rec-audio');
    if (window.ICONE) window.ICONE.misto('btn-rec-audio', on ? 'stop' : 'mic', on ? 'Ferma voce' : 'Registra voce');
    else if (b) b.textContent = on ? '■ Ferma voce' : '● Registra voce';
    if (b) b.classList.toggle('on', on);
    const hud = $('rec-audio-hud');
    if (hud) hud.hidden = !on;
  }

  /* ---------------- CONDIVISIONE VIDEO ---------------- */
  async function shareVideo() {
    const api = A();
    const S = api && api.S;
    const t = S && S.song ? S.song.title : 'PALCO karaoke';
    const text = 'Ho cantato "' + t + '" con PALCO — Karaoke Studio  ' + location.origin;
    // se c'è un video appena registrato, lo mandiamo come file
    const last = S && S.lastVideo;
    if (last && last.blob && navigator.canShare && navigator.canShare({ files: [new File([last.blob], last.nome + '.webm', { type: last.type })] })) {
      try {
        await navigator.share({
          title: 'PALCO — Karaoke Studio',
          text,
          files: [new File([last.blob], last.nome + '.webm', { type: last.type })],
        });
        return;
      } catch (e) { if (e && e.name === 'AbortError') return; }
    }
    if (navigator.share) {
      try { await navigator.share({ title: 'PALCO — Karaoke Studio', text, url: location.origin }); return; }
      catch (e) { if (e && e.name === 'AbortError') return; }
    }
    try {
      await navigator.clipboard.writeText(text);
      TX('Testo copiato: incollalo dove vuoi', 2600);
    } catch (e) { TX('Condivisione non disponibile qui.', 2600); }
  }

  /* ---------------- FOGLIO AZIONI (mobile) ----------------
     Da telefono i tasti si raggruppano in un foglio: REC, Foto, Microfono,
     Schermo intero, Condividi, Serata e tema. Il foglio si apre con ⋮. */
  function applicaCompattezza() {
    const compatto = window.innerWidth < 760;
    const orizzontale = window.innerHeight < 560 && window.innerWidth > window.innerHeight;
    document.body.classList.toggle('compact', compatto);
    document.body.classList.toggle('landscape', orizzontale);
    /* il foglio azioni si apre con il pulsante ⋮: non lo forziamo più al primo
       avvio, così la barra in basso resta subito utilizzabile */
  }
  function apriSheet() { const s = $('sheet'); if (s) { s.hidden = false; s.classList.add('open'); s.setAttribute('aria-hidden', 'false'); } }
  function chiudiSheet() { const s = $('sheet'); if (s) { s.classList.remove('open'); s.hidden = true; s.setAttribute('aria-hidden', 'true'); } }

  /* ---------------- EQ / SUONO ---------------- */
  function setEqPreset(nome, silenzioso) {
    try { const st = document.getElementById('eq-stato'); if (st) st.textContent = 'Preset attivo: ' + (nome || 'piatto'); } catch (e) {}
    const api = A();
    const S = api && api.S;
    if (S && S.player && S.player.applyEq) S.player.applyEq(nome);
    if (!S.eq) S.eq = {};
    S.eq.preset = nome;
    document.querySelectorAll('#eq-presets .btn').forEach(b => b.classList.toggle('on', b.dataset.eq === nome));
    try { if (api.inviaAudioTV) api.inviaAudioTV(); } catch (e) {}   /* v95.36 */
    if (!silenzioso) TX('Suono: ' + nome, 1600);
  }

  function setClean(v, silenzioso) {
    const api = A();
    const S = api && api.S;
    if (!S) return;
    v = Math.max(0, Math.min(3, parseInt(v, 10) || 0));
    if (!S.eq) S.eq = {};
    S.eq.clean = v;
    /* 0 = banco grezzo; 1..3 = sempre più «pulito» (gravi, soprasuoni, alti) */
    const HP = [22, 34, 46, 58], LP = [14000, 13000, 12000, 11000], HS = [0, -2, -4, -6];
    S.eq.hp = HP[v]; S.eq.lp = LP[v]; S.eq.hs = HS[v];
    const p = S.player;
    if (p && p.cleanNoise) p.cleanNoise(S.eq.hp, S.eq.lp, S.eq.hs);
    document.querySelectorAll('#clean-presets .btn').forEach(b => b.classList.toggle('on', b.dataset.clean === String(v)));
    const val = $('val-clean');
    if (val) val.textContent = v > 0 ? '+' + v : 'spento';
    try { if (api.inviaAudioTV) api.inviaAudioTV(); } catch (e) {}   /* v95.36 */
    if (!silenzioso) TX(v > 0 ? ' Pulizia audio: +' + v : ' Pulizia audio: spenta', 1800);
  }

  /* ---------------- PROFILI AUDIO / ULTIMO USO ----------------
     Ogni cambiamento delle impostazioni resta in «palco-audio» (ultimo uso).
     I 3 profili («palco-profili») permettono di salvare combinazioni complete
     (casa, cuffie, serata…) e richiamarle con un tocco. */
  const PROF_KEY = 'palco-profili', AUD_KEY = 'palco-audio';
  let profAttivo = 1;

  function statoAudio() {
    const S = A() && A().S;
    const num = (id, d) => { const el = $(id); return el ? parseInt(el.value, 10) || 0 : d; };
    return {
      preset: (S && S.eq && S.eq.preset) || 'piatto',
      clean: (S && S.eq && typeof S.eq.clean === 'number') ? S.eq.clean : 1,
      low: num('ctl-low', 0), high: num('ctl-high', 0),
      mix: (S && S.mix) || 'banda', melodia: (S && typeof S.melodia === 'number') ? S.melodia : 1.15,
      volume: (S && typeof S.volume === 'number') ? S.volume : 1,
      riverbero: num('ctl-riverbero', 0), eco: num('ctl-eco', 0),
      voce: num('ctl-voce', 70), gate: num('ctl-gate', 12),
      cuffie: $('ctl-cuffie') ? $('ctl-cuffie').checked : false,
      fx: (S && S.fx && S.fx.preset) || '',
      sf: (S && S.sfUrl) || ''
    };
  }

  function applicaStatoAudio(st, silenzioso) {
    if (!st) return;
    const api = A(); const S = api && api.S;
    if (!S) return;
    try {
      setEqPreset(st.preset || 'piatto', silenzioso);
      setClean(typeof st.clean === 'number' ? st.clean : 1, silenzioso);
      const low = $('ctl-low');
      if (low) { low.value = st.low || 0; low.dispatchEvent(new Event('input', { bubbles: true })); }
      const high = $('ctl-high');
      if (high) { high.value = st.high || 0; high.dispatchEvent(new Event('input', { bubbles: true })); }
      if (typeof st.melodia === 'number') {
        S.melodia = Math.max(0, Math.min(1.5, st.melodia));
        const cm = $('ctl-melodia');
        if (cm) { cm.value = Math.round(S.melodia * 100); cm.dispatchEvent(new Event('input', { bubbles: true })); }
      }
      if (st.mix) {
        S.mix = st.mix;
        const mx = $('ctl-mix');
        if (mx) { mx.value = st.mix; mx.dispatchEvent(new Event('change', { bubbles: true })); }
      }
      if (typeof st.volume === 'number') {
        S.volume = st.volume;
        if (S.master) S.master.gain.value = st.volume;
        const vv = $('ctl-volume');
        if (vv) vv.value = Math.round(st.volume * 100);
      }
      const setSl = (id, v) => { const el = $(id); if (el && typeof v === 'number') { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); } };
      setSl('ctl-riverbero', st.riverbero); setSl('ctl-eco', st.eco);
      setSl('ctl-voce', st.voce); setSl('ctl-gate', st.gate);
      const cf = $('ctl-cuffie');
      if (cf && typeof st.cuffie === 'boolean') { cf.checked = st.cuffie; cf.dispatchEvent(new Event('change', { bubbles: true })); }
      if (st.fx && api.impostaFx) api.impostaFx(st.fx);
      if (st.sf && !window.PALCO_AUDIO_LEGGERO && !/[?&](tv|TV)=1/.test(location.search)) { S.sfUrl = st.sf; try { localStorage.setItem('palco-sf', st.sf); } catch (e) { } }   /* v95.19: in TV resta il banco leggero */
    } catch (e) { /* noop */ }
    try { if (api.inviaAudioTV) api.inviaAudioTV(); } catch (e) {}   /* v95.36: profili anche in TV */
    if (!silenzioso) TX('Impostazioni ripristinate', 1800);
  }

  function salvaUltimoUso() {
    try { localStorage.setItem(AUD_KEY, JSON.stringify(statoAudio())); } catch (e) { /* noop */ }
  }

  function caricaProfili() {
    try { return JSON.parse(localStorage.getItem(PROF_KEY)) || { profili: {}, attivo: 1 }; } catch (e) { return { profili: {}, attivo: 1 }; }
  }
  function salvaProfili(db) {
    try { localStorage.setItem(PROF_KEY, JSON.stringify(db)); } catch (e) { /* noop */ }
  }
  function aggiornaProfUI() {
    const db = caricaProfili();
    document.querySelectorAll('#prof-bar .btn').forEach(b => {
      const n = parseInt(b.dataset.prof, 10);
      const p = db.profili[n];
      b.classList.toggle('on', n === profAttivo);
      b.textContent = (p && p.nome) ? p.nome : ('Profilo ' + n);
      b.title = p ? 'Richiama «' + (p.nome || 'Profilo ' + n) + '»' : 'Slot vuoto: regola le impostazioni e premi «Salva nel profilo»';
    });
    const cur = db.profili[profAttivo];
    const h = $('prof-hint');
    if (h) h.textContent = cur
      ? 'Slot ' + profAttivo + ' («' + (cur.nome || 'Profilo ' + profAttivo) + '») contiene una combinazione salvata. «Salva nel profilo» la aggiorna con le impostazioni correnti.'
      : 'Slot ' + profAttivo + ' vuoto: regola le impostazioni come le vuoi e premi «Salva nel profilo».';
  }
  function profiloRichiama(n) {
    const db = caricaProfili();
    profAttivo = n;
    db.attivo = n; salvaProfili(db);
    const p = db.profili[n];
    if (p && p.st) applicaStatoAudio(p.st, false);
    else TX('Profilo ' + n + ' vuoto: premi «Salva nel profilo» per crearlo', 2800);
    aggiornaProfUI();
  }
  function profiloSalva() {
    const db = caricaProfili();
    const n = profAttivo;
    const vecchio = db.profili[n];
    db.profili[n] = { nome: (vecchio && vecchio.nome) || ('Profilo ' + n), st: statoAudio() };
    salvaProfili(db);
    aggiornaProfUI();
    TX('Salvato nel ' + db.profili[n].nome, 2200);
  }
  function profiloRinomina() {
    const db = caricaProfili();
    const n = profAttivo;
    const p = db.profili[n] || { nome: 'Profilo ' + n, st: statoAudio() };
    const nuovo = (window.prompt('Nome del profilo ' + n, p.nome || 'Profilo ' + n) || '').trim().slice(0, 18);
    if (!nuovo) return;
    p.nome = nuovo; db.profili[n] = p;
    salvaProfili(db); aggiornaProfUI();
    TX('Profilo rinominato in «' + nuovo + '»', 2200);
  }

  function toggleSerata(on) {
    SERATA.attiva = on;
    const b = $('btn-serata-start');
    if (on && !SERATA.coda.length) apriSerata();
    if (on) TX('Modalità serata attiva: i brani seguono la coda', 2600);
    else TX('Serata spenta', 1800);
  }

  /* ---------------- COLLEGAMENTO ---------------- */
  function bind() {
    const api = A();
    const S = api && api.S;
    const on = (id, fn) => { const el = $(id); if (el) el.addEventListener('click', e => { e.preventDefault(); fn(); }); };
    const bindSafe = (id, fn) => { if ($(id)) $(id).addEventListener('click', e => { e.preventDefault(); fn(); }); };

    bindSafe('btn-more', () => { const s = $('sheet'); if (s && s.classList.contains('open')) chiudiSheet(); else apriSheet(); });
    bindSafe('sh-close', chiudiSheet);
    bindSafe('sh-rec', () => { chiudiSheet(); api.toggleRec && api.toggleRec(); });
    bindSafe('sh-photo', () => { chiudiSheet(); api.scattaFoto && api.scattaFoto(); });
    bindSafe('sh-mic', () => { chiudiSheet(); api.toggleMic && api.toggleMic(); });
    bindSafe('sh-full', () => {
      chiudiSheet();
      const el = document.documentElement;
      if (document.fullscreenElement) document.exitFullscreen && document.exitFullscreen();
      else el.requestFullscreen && el.requestFullscreen();
    });
    bindSafe('sh-share', () => { chiudiSheet(); shareVideo(); });
    bindSafe('sh-voice', () => { chiudiSheet(); toggleRecAudio(); });
    bindSafe('sh-theme', () => { chiudiSheet(); api.toggleTheme && api.toggleTheme(); });
    bindSafe('sh-serata', () => { chiudiSheet(); apriSerata(); });
    bindSafe('sh-verse', () => { chiudiSheet(); toggleRepeat(); });

    bindSafe('btn-open-serata', apriSerata);
    const ser = $('ctl-serata');
    if (ser) ser.addEventListener('change', () => toggleSerata(ser.checked));
    const ser2 = $('ctl-serata-2');
    if (ser2) ser2.addEventListener('change', () => toggleSerata(ser2.checked));
    bindSafe('btn-catalog-serata', apriSerata);
    bindSafe('btn-coda-2', serataNext);
    bindSafe('btn-coda', serataNext);
    bindSafe('btn-serata-start', serataStart);
    bindSafe('btn-serata-clear', serataClear);
    bindSafe('btn-serata-close', chiudiSerata);

    bindSafe('tap-prev', versoPrev);
    bindSafe('tap-next', versoNext);
    bindSafe('btn-verse-prev', versoPrev);
    bindSafe('btn-verse-next', versoNext);
    bindSafe('btn-repeat-verse', toggleRepeat);

    bindSafe('btn-rec-audio', toggleRecAudio);
    bindSafe('btn-share-video', () => { shareVideo(); });
    bindSafe('btn-next-song', () => {
      const m = $('modal-results');
      if (m) m.classList.remove('show');
      if (SERATA.attiva) serataNext();
      else if (SERATA.coda.length) serataStart();
    });

    /* v42 — icona Chromecast sul palco: fa come il pulsante TV in alto */
    {
      const cm = document.getElementById('btn-cast-mini');
      const cb = document.getElementById('btn-cast');
      if (cm && cb) cm.addEventListener('click', () => cb.click());
    }
    /* EQ */
    document.querySelectorAll('#eq-presets .btn').forEach(b => {
      b.addEventListener('click', () => setEqPreset(b.dataset.eq || 'piatto'));
    });
    document.querySelectorAll('#clean-presets .btn').forEach(b => {
      b.addEventListener('click', () => setClean(parseInt(b.dataset.clean || '0', 10)));
    });
    /* stato iniziale: il predefinito è +1 (audio già pulito) */
    {
      const S0 = A() && A().S;
      const c0 = (S0 && S0.eq && typeof S0.eq.clean === 'number') ? S0.eq.clean : 1;
      document.querySelectorAll('#clean-presets .btn').forEach(b => b.classList.toggle('on', parseInt(b.dataset.clean || '0', 10) === c0));
      const vc = $('val-clean'); if (vc) vc.textContent = c0 > 0 ? '+' + c0 : 'spento';
    }
    /* profili audio */
    document.querySelectorAll('#prof-bar .btn').forEach(b => {
      b.addEventListener('click', () => profiloRichiama(parseInt(b.dataset.prof, 10)));
    });
    bindSafe('prof-salva', profiloSalva);
    bindSafe('prof-rinomina', profiloRinomina);
    try { profAttivo = caricaProfili().attivo || 1; } catch (e) { }
    aggiornaProfUI();
    /* ultimo uso: ogni cambiamento resta memorizzato */
    const salvaSeAudio = (e) => {
      const t = e && e.target;
      if (t && t.id && /^ctl-(low|high|riverbero|eco|voce|gate|volume|cuffie|mix|melodia|metronomo)/.test(t.id)) salvaUltimoUso();
    };
    document.addEventListener('input', salvaSeAudio);
    document.addEventListener('change', salvaSeAudio);
    try {
      const salvato = JSON.parse(localStorage.getItem(AUD_KEY) || 'null');
      if (salvato) applicaStatoAudio(salvato, true);
    } catch (e) { /* noop */ }
    const low = $('ctl-low'), high = $('ctl-high');
    if (low) low.addEventListener('input', () => {
      const api2 = A(); const p = api2 && api2.S && api2.S.player;
      if (api2 && api2.S) { if (!api2.S.eq) api2.S.eq = {}; api2.S.eq.low = +low.value; }   /* v95.36: salvato, riapplicato a ogni nuovo player */
      if (p && p.low) p.low.gain.setTargetAtTime((+low.value), api2.S.ctx.currentTime, 0.05);
      const v = $('val-low'); if (v) v.textContent = (+low.value > 0 ? '+' : '') + low.value + ' dB';
      try { if (api2.inviaAudioTV) api2.inviaAudioTV(); } catch (e) {}   /* v95.36 */
    });
    if (high) high.addEventListener('input', () => {
      const api2 = A(); const p = api2 && api2.S && api2.S.player;
      if (api2 && api2.S) { if (!api2.S.eq) api2.S.eq = {}; api2.S.eq.high = +high.value; }   /* v95.36 */
      if (p && p.high) p.high.gain.setTargetAtTime((+high.value), api2.S.ctx.currentTime, 0.05);
      const v = $('val-high'); if (v) v.textContent = (+high.value > 0 ? '+' : '') + high.value + ' dB';
      try { if (api2.inviaAudioTV) api2.inviaAudioTV(); } catch (e) {}   /* v95.36 */
    });

    /* microfono pulito (porting da sci-fi_karaoke) */
    const cuffie = $('ctl-cuffie');
    if (cuffie) cuffie.addEventListener('change', () => {
      const api2 = A();
      if (api2 && api2.setCuffie) api2.setCuffie(cuffie.checked);
    });
    const vvoc = $('ctl-voce');
    if (vvoc) vvoc.addEventListener('input', () => {
      const api2 = A(); const S2 = api2 && api2.S;
      const v = parseInt(vvoc.value, 10) / 100;
      if (S2) S2.micVol = v;
      const c = S2 && S2.mic.chain;
      if (c && c.setMicVolume) c.setMicVolume(v);
      const val = $('val-voce'); if (val) val.textContent = vvoc.value + '%';
    });
    const gate = $('ctl-gate');
    if (gate) gate.addEventListener('input', () => {
      const api2 = A(); const S2 = api2 && api2.S;
      const thr = Math.max(1, Math.min(50, parseInt(gate.value, 10) || 12)) / 1000;
      if (S2) S2.gate.threshold = thr;
      const c = S2 && S2.mic.chain;
      if (c && c.setThreshold) c.setThreshold(thr);
      const val = $('val-gate');
      if (val) val.textContent = Math.round(20 * Math.log10(Math.max(1e-4, thr))) + ' dB';
    });
    bindSafe('btn-calibra', () => { const api2 = A(); if (api2 && api2.calibraRumore) api2.calibraRumore(); });
    document.querySelectorAll('#fx-presets .btn').forEach(b => {
      b.addEventListener('click', () => {
        const api2 = A();
        if (api2 && api2.impostaFx) api2.impostaFx(b.dataset.fx || 'secco');
        else {
          const S2 = api2 && api2.S;
          if (S2 && S2.mic.chain && window.MicFX) { S2.fx.preset = b.dataset.fx; S2.mic.chain.applyPreset(b.dataset.fx); }
          document.querySelectorAll('#fx-presets .btn').forEach(x => x.classList.toggle('on', x === b));
        }
      });
    });
    const rev = $('ctl-riverbero'), eco = $('ctl-eco');
    if (rev) rev.addEventListener('input', () => {
      const S2 = A() && A().S; const c = S2 && S2.mic.chain;
      if (c) c.setFx(parseInt(rev.value, 10) / 100, c.fx.echo, c.fx.ring, c.fx.ringHz);
      const val = $('val-riverbero'); if (val) val.textContent = rev.value + '%';
    });
    if (eco) eco.addEventListener('input', () => {
      const S2 = A() && A().S; const c = S2 && S2.mic.chain;
      if (c) c.setFx(c.fx.reverb, parseInt(eco.value, 10) / 100, c.fx.ring, c.fx.ringHz);
      const val = $('val-eco'); if (val) val.textContent = eco.value + '%';
    });
    // indicatore del gate: aperto/chiuso in tempo reale
    setInterval(() => {
      const api2 = A(); const S2 = api2 && api2.S; const c = S2 && S2.mic.chain;
      const el = $('gate-stato');
      if (!el) return;
      if (!c) { el.textContent = 'microfono spento'; el.classList.remove('on'); return; }
      const lv = c.level();
      el.textContent = lv.open ? 'gate aperto' : 'gate chiuso';
      el.classList.toggle('on', lv.open);
    }, 120);

    /* metronomo / guida / BPM */
    bindSafe('btn-metronomo', () => { if (MET.on) metronomoStop(); else metronomoStart(); });

    bindSafe('btn-guida', toggleGuida);
    const chkMet = $('ctl-metronomo');
    if (chkMet) chkMet.addEventListener('change', () => { if (chkMet.checked) metronomoStart(); else metronomoStop(); });
    const chkG = $('ctl-guida');
    if (chkG) chkG.addEventListener('change', () => {
      MET.guida = chkG.checked;
      const b = $('btn-guida');
      if (b) b.classList.toggle('on', MET.guida);
    });
    const bpm = $('ctl-bpm');
    if (bpm) bpm.addEventListener('input', () => setBpm(+bpm.value));

    /* presentatore */
    const pres = $('ctl-presenter');
    if (pres) {
      pres.addEventListener('change', () => {
        PRES.on = pres.checked;
        const cfg = $('presenter-cfg');
        if (cfg) cfg.hidden = !PRES.on;
        if (PRES.on) { presShow(presFrase('intro', ''), 'intro'); TX('Presentatore attivo', 2200); }
        else presHide();
      });
      /* presentatore acceso di default */
      if (pres.checked) {
        PRES.on = true;
        const cfg = $('presenter-cfg');
        if (cfg) cfg.hidden = false;
      }
    }
    document.querySelectorAll('#pres-names .btn').forEach(b => {
      b.addEventListener('click', () => {
        PRES.name = b.dataset.nome || 'Digi';
        document.querySelectorAll('#pres-names .btn').forEach(x => x.classList.toggle('on', x === b));
        if (PRES.on) presShow(presFrase('intro', ''));
      });
    });
    const pvoice = $('ctl-pres-voice');
    if (pvoice) pvoice.addEventListener('input', () => {
      PRES.name = pvoice.value || 'Digi';
      const val = $('val-pres');
      if (val) val.textContent = PRES.name;
      document.querySelectorAll('#pres-names .btn').forEach(x => x.classList.toggle('on', x.dataset.nome === PRES.name));
    });
    document.querySelectorAll('#pres-names .btn').forEach(b => {
      if (b.dataset.nome === PRES.name) b.classList.add('on');
    });

    /* duetto */
    const duetto = $('ctl-duetto');
    if (duetto) duetto.addEventListener('change', () => {
      const on = duetto.checked;
      const badge = $('duetto-badge');
      if (badge) badge.hidden = !on;
      const grid = $('res-duetto-grid');
      if (grid) grid.hidden = !on;
      const bi = $('btn-insieme'), hi = $('insieme-hint');
      if (bi) bi.hidden = !on;
      if (hi) hi.hidden = !on;
      document.body.classList.toggle('duetto', on);
      const api2 = A(); const S2 = api2 && api2.S;
      if (S2 && S2.lyrIdx != null) { try { api2.renderLyrics(api2.S.lyrIdx); } catch (e) { /* noop */ } }
      TX(on ? ' Duetto a squadre: due punteggi separati' : 'Duetto spento', 2400);
    });

    /* «Insieme» automatico del ritornello: cambia la riga che si vede */
    const ia = $('ctl-insieme-auto');
    if (ia) ia.addEventListener('change', () => {
      const api2 = A(); const S2 = api2 && api2.S;
      if (S2 && S2.lyrIdx != null) { try { api2.renderLyrics(api2.S.lyrIdx); } catch (e) { /* noop */ } }
      TX(ia.checked ? 'Ritornello cantato insieme' : 'Ritornello in alternanza', 2200);
    });

    /* voto classifica */
    bindSafe('btn-save-class', salvaRisultato);
    bindSafe('btn-vota', () => {
      const api2 = A(); const S2 = api2 && api2.S;
      const titolo = S2 && S2.song ? S2.song.title : '';
      CLASS.add({ nome: 'Pubblico', brano: titolo, punti: 10, stelle: 3, data: new Date().toISOString().slice(0, 10), voti: 1 });
      TX('Voto del pubblico registrato per ' + titolo, 2200);
    });
    bindSafe('btn-vote-up', () => votaUltimo(1));
    bindSafe('btn-vote-down', () => votaUltimo(-1));

    /* chiusura foglio al tocco fuori */
    const sheet = $('sheet');
    if (sheet) sheet.addEventListener('click', e => { if (e.target === sheet) chiudiSheet(); });
    const bd = $('sheet-backdrop');
    if (bd) bd.addEventListener('click', chiudiSheet);

    /* avvio brano dalla coda (evento) */
    window.addEventListener('palco:avvia', async e => {
      const s = e.detail;
      if (!s || !s.url) return;
      const res = await fetch(s.url);
      const buf = await res.arrayBuffer();
      // il formato è il catalogo: karaoke MIDI -> usiamo il loader esistente
      const file = new File([buf], s.title + '.kar', { type: 'application/octet-stream' });
      if (api.caricaMidi) api.caricaMidi(file);
      else if (api.avviaDalCatalogo) api.avviaDalCatalogo(s);
    });

    /* fine brano: ripeti verso / prossimo in serata */
    window.addEventListener('palco:fine', () => {
      if (VERSI.repeat && versoCorrenteIdx() >= 0) {
        const i = versoCorrenteIdx();
        setTimeout(() => versoSeek(i), 400);
      }
    });

    applicaCompattezza();
    window.addEventListener('resize', () => {
      const compatto = window.innerWidth < 760;
      const orizzontale = window.innerHeight < 560 && window.innerWidth > window.innerHeight;
      document.body.classList.toggle('compact', compatto);
      document.body.classList.toggle('landscape', orizzontale);
    });

    /* coda salvata della serata */
    SERATA.coda = LS.get('palco-serata', []);
    if (!Array.isArray(SERATA.coda)) SERATA.coda = [];
    SERATA.coda = SERATA.coda.filter(c => c && c.title);
    serataSave();

    /* classifica iniziale */
    renderClassifica();
    // contatore voti visibile nel modale risultato
    if ($('res-voti')) $('res-voti').textContent = '0 voti';
  }

  function salvaRisultato() {
    const api = A();
    const S = api && api.S;
    const nome = (($('res-nome').value || '').trim()) || 'Ospite';
    const sc = S && S.score;
    const acc = sc && sc.sungTime > 0.3 ? sc.hitTime / sc.sungTime : 0;
    const stelle = acc >= 0.9 ? 3 : acc >= 0.7 ? 2 : acc >= 0.45 ? 1 : 0;
    CLASS.add({
      nome,
      brano: S && S.song ? S.song.title : '',
      punti: sc ? sc.score : 0,
      stelle,
      data: new Date().toISOString().slice(0, 10),
      voti: 0,
    });
    $('modal-results').classList.remove('show');
    TX('Risultato in classifica', 2400);
  }

  function votaUltimo(dir) {
    const i = Math.max(0, CLASS.voci.length - 1);
    CLASS.vota(i, dir > 0);
    const v = CLASS.voci[i];
    const el = $('res-voti');
    if (el) el.textContent = (v ? (v.voti || 0) : 0) + ' voti';
    if (v) TX((dir > 0 ? ' ' : ' ') + v.nome + ': ' + (v.voti || 0), 1800);
  }

  /* ---------------- API pubblica ---------------- */
  window.EXTRA = {
    PRES, SERATA, CLASS, MET, VERSI, REC,
    bind, renderCoda, addToCoda, apriSerata, chiudiSerata, serataStart, serataNext, serataClear,
    renderClassifica, presShow, presHide, setCantanti,
    versoPrev, versoNext, toggleRepeat, guidaTick,
    metronomoStart, metronomoStop, toggleGuida, setBpm,
    toggleRecAudio, stopRecAudio, shareVideo,
    apriSheet, chiudiSheet, setEqPreset, setClean, statoAudio, applicaStatoAudio,   /* v95.36 */
    _internals: { presFrase },
  };

  /* bind idempotente: se il corpo del documento è già presente colleghiamo
     subito (gli script sono in fondo alla pagina), altrimenti aspettiamo
     il DOMContentLoaded. */
  let _bound = false;
  function bindOnce() { if (_bound) return; _bound = true; try { EXTRA.bind(); } catch (e) { console.error(e); } }
  if (document.body) bindOnce();
  else if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindOnce);
  else bindOnce();
})();
