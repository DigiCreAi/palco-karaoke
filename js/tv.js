/* ============================================================
 * PALCO — condivisione su TV e telecomando.
 *   index.html?tv=1   → la TV: mostra il palco (di default solo
 *                       video e parole) e obbedisce ai comandi.
 *   index.html?ctrl=1 → il telecomando: comanda la TV.
 * Il collegamento usa BroadcastChannel: funziona tra schede dello
 * stesso browser/origine. Con &ui=full la TV mostra anche i controlli.
 * ============================================================ */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const q = new URLSearchParams(location.search);
  const modo = (q.get('tv') || q.get('TV')) === '1' ? 'tv' : (q.get('ctrl') === '1' ? 'ctrl' : null);
  /* senza modo (?tv=1 / ?ctrl=1) la pagina resta in ascolto degli inviti:
     vedi ascoltaInviti()/avvia() (v95.10) */

  const CANALE = 'palco-tv';
  let bus = null;
  function connetti() {
    if (bus) return;
    try { if (typeof BroadcastChannel !== 'undefined') bus = new BroadcastChannel(CANALE); } catch (e) { bus = null; }
  }
  function invia(d) { try { if (bus) bus.postMessage(d); } catch (e) { /* noop */ } }

  /* ---- canale internet (Supabase): telecomando tra dispositivi ---- */
  const CFG = window.PALCO_SUPABASE || null;
  let can = null, tvCode = null;
  function codiceTV() {
    if (tvCode) return tvCode;
    try {
      tvCode = sessionStorage.getItem('palco-tv-code');
      if (!tvCode) {
        tvCode = String(Math.floor(1000 + Math.random() * 9000));
        sessionStorage.setItem('palco-tv-code', tvCode);
      }
    } catch (e) { tvCode = String(Math.floor(1000 + Math.random() * 9000)); }
    return tvCode;
  }
  function apriCanale(onCmd, onHello, onStato) {
    if (can || !CFG || !window.supabase || !window.supabase.createClient) return null;
    try {
      const sb = window.supabase.createClient(CFG.url, CFG.key);
      can = sb.channel('palco-tv-' + codiceTV(), { config: { broadcast: { self: false } } });
      if (onCmd) can.on('broadcast', { event: 'cmd' }, e => { if (e && e.payload) onCmd(e.payload.c); });
      if (onHello) can.on('broadcast', { event: 'hello' }, () => onHello());
      if (onStato) can.on('broadcast', { event: 'stato' }, e => { if (e && e.payload) onStato(e.payload.s); });
      /* i brani inviati dalla regia: SEMPRE ascoltati, alla prima apertura del canale (v78) */
      can.on('broadcast', { event: 'brano' }, e => { const p = e && e.payload ? (e.payload.p || e.payload) : null; if (p && p.dati) riceviBrano(p); });
      can.subscribe();
      return can;
    } catch (e) { can = null; return null; }
  }
  function inviaCan(ev, payload) {
    if (can) { try { can.send({ type: 'broadcast', event: ev, payload: payload || {} }); } catch (e) { /* noop */ } }
  }

  /* ---------- invito "Invia alla TV": niente link/codice da digitare ---------- */
  let canInvito = null, invitoBusOk = false, tentInvito = 0;
  function riceviInvito(codice, ts) {
    if (modo === 'ctrl') return;                              /* il telecomando non si fa "invadere" */
    if (!/^\d{4}$/.test(String(codice || ''))) return;
    if (ts && Math.abs(Date.now() - ts) > 120000) return;     /* annuncio vecchio */
    try { sessionStorage.setItem('palco-tv-code', codice); } catch (e) { /* noop */ }
    if (modo === 'tv') {
      if (String(codice) === String(codiceTV())) { try { if (window.__tvChiudiOverlay) window.__tvChiudiOverlay(); } catch (e) { /* noop */ } return; }
      tvCode = codice;
      try { if (window.__tvChiudiOverlay) window.__tvChiudiOverlay(); } catch (e) { /* noop */ }
      if (can) { try { can.unsubscribe(); } catch (e) { /* noop */ } can = null; }
      apriCanale(c => esegui(c), () => inviaCan('stato', { s: statoTV() }), null);
      const bd = document.getElementById('tv-codice-badge');
      if (bd) bd.textContent = 'Telecomando · codice ' + codice;
      return;
    }
    /* pagina PALCO normale aperta sulla TV: diventa la TV */
    location.href = location.pathname + '?tv=1';
  }
  function ascoltaInviti() {
    connetti();
    if (bus && !invitoBusOk && modo !== 'tv') {
      invitoBusOk = true;
      const prev = bus.onmessage;
      bus.onmessage = ev => {
        const d = ev.data;
        if (d && d.tipo === 'invito-tv') { riceviInvito(d.codice, d.ts); return; }
        if (prev) prev.call(bus, ev);
      };
    }
    if (canInvito) return;
    const C = CFG;
    if (!C || !window.supabase || !window.supabase.createClient) {
      if (++tentInvito < 15) setTimeout(ascoltaInviti, 1500);
      return;
    }
    try {
      const sb = window.supabase.createClient(C.url, C.key);
      canInvito = sb.channel('palco-tv-invito', { config: { broadcast: { self: false } } });
      canInvito.on('broadcast', { event: 'invito' }, e => { const p = e && e.payload; if (p) riceviInvito(p.codice, p.ts); });
      canInvito.subscribe();
    } catch (e) { canInvito = null; if (++tentInvito < 15) setTimeout(ascoltaInviti, 1500); }
  }

  function statoTV() {
    const P = window.PALCO;
    if (!P || !P.playerState) return null;
    return P.playerState();
  }

  /* ================= TV ================= */
  function modalitaTV() {
    /* modalità leggera: la TV ha una CPU scarica, il synth pieno scatta (v79) */
    window.PALCO_AUDIO_LEGGERO = true;
    const uiPieni = q.get('ui') === 'full';
    document.body.classList.add('tv-mode');
    if (!uiPieni) document.body.classList.add('fs');
    const P = window.PALCO;
    const mostraPlayer = () => { if (window.PALCO && window.PALCO.showScreen) window.PALCO.showScreen('player'); };
    if (document.readyState === 'complete') mostraPlayer();
    else window.addEventListener('load', mostraPlayer);
    setTimeout(mostraPlayer, 1200);
    /* se il brano è già pronto lo facciamo partire da dove era */
    connetti();
    if (bus) bus.onmessage = ev => {
      const d = ev.data;
      if (!d) return;
      if (d.tipo === 'comando') esegui(d.c);
      else if (d.tipo === 'brano') { const p = d.p || d; if (p && p.dati) riceviBrano(p); }
      else if (d.tipo === 'hello') invia({ tipo: 'stato', s: statoTV() });
      else if (d.tipo === 'invito-tv') riceviInvito(d.codice, d.ts);
    };
    /* annuncio periodico: il telecomando sa che la TV c'è */
    let _statoN = 0;
    setInterval(() => { _statoN++; if (window.PALCO_DEBOLE && (_statoN % 4)) return; /* v95.26: device debole, stato ogni ~6s */ invia({ tipo: 'stato', s: statoTV() }); inviaCan('stato', { s: statoTV() }); }, 1500);
    /* telecomando via internet: il codice si mostra SEMPRE (v71),
       anche se la libreria Supabase non è ancora arrivata: prima il badge
       compariva solo se il canale si apriva subito, e su TV lente non
       appariva proprio. */
    const badge = document.createElement('div');
    badge.id = 'tv-codice-badge';
    badge.textContent = 'Telecomando · codice ' + codiceTV();
    badge.style.cssText = 'position:fixed;right:14px;bottom:12px;z-index:99;font:600 13px/1.2 system-ui,sans-serif;color:#cbd5e1;background:rgba(15,23,42,.72);border:1px solid rgba(148,163,184,.35);border-radius:10px;padding:8px 12px;letter-spacing:.4px;';
    document.body.appendChild(badge);
    /* il badge si ritira dopo 20 s: non deve coprire il palco (v73) */
    setTimeout(() => {
      badge.style.transition = 'opacity 1s';
      badge.style.opacity = '0';
      setTimeout(() => badge.remove(), 1000);
    }, 20000);
    /* overlay grande al centro: il codice si vede da ogni TV (v72) */
    const ov = document.createElement('div');
    ov.id = 'tv-codice-overlay';
    ov.style.cssText = 'position:fixed;inset:0;z-index:200;display:flex;flex-direction:column;align-items:center;justify-content:center;background:rgba(11,16,32,.92);color:#fff;font:600 22px/1.5 system-ui,sans-serif;text-align:center;';
    ov.style.cursor = 'pointer';
    ov.addEventListener('click', () => {
      const P = window.PALCO;
      if (P && P.ensureCtx) { try { P.ensureCtx(); } catch (e) { /* noop */ } }
      ov.remove();
    });
    ov.innerHTML = '<div style="font-size:20px;letter-spacing:2px;text-transform:uppercase;color:#a5b4fc">Telecomando</div>'
      + '<div style="background:#fff;padding:12px;border-radius:16px;margin:16px 0 10px"><canvas id="tv-qr" width="220" height="220" style="display:block"></canvas></div>'
      + '<div style="font-size:17px;color:#e2e8f0">Inquadra col telefono: telecomando collegato da solo</div>'
      + '<div style="font-size:14px;color:#9fb3c8;margin:8px 0 2px">oppure digita questo codice sul telefono:</div>'
      + '<div style="font-size:clamp(48px,10vw,84px);font-weight:800;letter-spacing:14px;color:#fbbf24">' + codiceTV() + '</div>'
      + '<div style="font-size:15px;color:#9fb3c8;margin-top:10px">scompare tra <span id="tv-ov-sec">25</span> secondi · resta in basso a destra</div>';
    document.body.appendChild(ov);
    try {
      const qc = document.getElementById('tv-qr');
      if (qc && window.QRCode) {
        const urlQr = location.origin + location.pathname + '?codice=' + codiceTV();
        const codeQr = window.QRCode.encode(urlQr);
        if (codeQr) window.QRCode.draw(qc.getContext('2d'), codeQr, 0, 0, qc.width, '#050811', '#FFFFFF');
      }
    } catch (e) { /* niente QR: resta il codice a cifre */ }
    let sec = 25;
    const tick = () => {
      const s = document.getElementById('tv-ov-sec');
      if (s) s.textContent = String(sec);
      if (--sec < 0) ov.remove();
    };
    setInterval(tick, 1000);
    window.__tvChiudiOverlay = () => { try { ov.remove(); } catch (e) { /* noop */ } };
    /* il canale si appena Supabase è pronto (fino a ~30 tentativi) */
    let tentativi = 0;
    const apriQuandoPronto = () => {
      if (apriCanale(c => esegui(c), () => inviaCan('stato', { s: statoTV() }), null)) return;
      if (++tentativi < 30) setTimeout(apriQuandoPronto, 1500);
    };
    apriQuandoPronto();
    /* il listener 'brano' è registrato dentro apriCanale (v78): qui solo garantisco l'apertura */
    apriCanale(null, null, null);
    ascoltaInviti();   /* invito "Invia alla TV" dal telefono: adotta il suo codice */
    /* la TV entra davvero a tutto schermo quando possible */
    const fs = () => {
      if (document.fullscreenElement) return;
      if (document.documentElement.requestFullscreen) {
        try { const p = document.documentElement.requestFullscreen(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* noop */ }
      }
    };
    if (!document.fullscreenElement) {
      document.addEventListener('click', fs, { once: true });
      setTimeout(fs, 900);
    }
  }

  /* v95.24 — guardia anti-duplicati: con telefono collegato i comandi
     possono arrivare in doppio (ponte Chromecast + telecomando);
     eseguirli due volte riavviava/riconfigurava il palco a metà brano. */
  let _ultimoCmd = '', _ultimoCmdT = 0;
  function esegui(c) {
    /* v95.27 — P va dichiarata PRIMA dei gestori debole/diag: prima vi si
       accedeva nel TDZ ("Cannot access 'P' before initialization") e la
       diagnostica/dMODE debole esplodevano senza mostrare nulla. */
    const P = window.PALCO;
    if (!P) return;
    const S = P.S;
    try { if (window.__tvChiudiOverlay) window.__tvChiudiOverlay(); } catch (e) { /* noop */ }
    if (typeof c === 'string' && c) {
      const _adesso = Date.now();
      if (c === _ultimoCmd && _adesso - _ultimoCmdT < 700) return;
      _ultimoCmd = c; _ultimoCmdT = _adesso;
    }
    if (typeof c === 'string' && c.indexOf('debole:') === 0) {
      const _on = c.slice(7) === '1';
      window.PALCO_DEBOLE = _on;
      if (_on) window.PALCO_AUDIO_LEGGERO = true;
      try { localStorage.setItem('palco-debole', _on ? '1' : '0'); } catch (e) { /* noop */ }
      if (P.aggiornaLimiter) { try { P.aggiornaLimiter(); } catch (e) { /* noop */ } }
      return;
    }
    if (c === 'diag') {
      if (P.diagnosticaAudio) { try { P.diagnosticaAudio(); } catch (e) { /* noop */ } }
      return;
    }
    /* v95.36 — regolazioni audio dalla regia (valori assoluti) */
    if (typeof c === 'string' && c.indexOf('audio:') === 0) {
      try { if (P.applicaAudioRemoto) P.applicaAudioRemoto(JSON.parse(c.slice(6))); } catch (e) { /* noop */ }
      return;
    }
    /* v95.25 — visualizzatore ed effetto scelti dalla regia */
    if (typeof c === 'string' && c.indexOf('viz:') === 0) {
      if (P.setLiveMode) P.setLiveMode(c.slice(4), true);
      return;
    }
    if (typeof c === 'string' && c.indexOf('fx:') === 0) {
      if (P.setLiveFx) P.setLiveFx(c.slice(3), true);
      return;
    }
    /* v95.5 — sfondo del palco scelto dalla regia */
    if (typeof c === 'string' && c.indexOf('sfondo:') === 0) {
      if (P.impostaSfondo) P.impostaSfondo(c.slice(7), true);
      return;
    }
    switch (c) {
      case 'toggle':
        if (S && S.song) P.togglePlay();
        break;
      case 'play':
        if (S && S.song && !S.playing) P.togglePlay();
        break;
      case 'pause':
        if (S && S.song && S.playing) P.togglePlay();
        break;
      case 'stop':
        /* v90: stop vero — ferma e riporta all'inizio (anche i video) */
        if (S && S.song && S.playing) P.togglePlay();
        if (S && S.player) P.seekVideo(0);
        try { if (window.__tvChiudiOverlay) window.__tvChiudiOverlay(); } catch (e) { /* noop */ }
        break;
      case 'seek+':
        if (S && S.player) P.seekVideo(Math.min(S.song.duration, S.player.currentTime() + 10));
        break;
      case 'seek-':
        if (S && S.player) P.seekVideo(Math.max(0, S.player.currentTime() - 10));
        break;
      case 'prev':
        if (window.EXTRA && window.EXTRA.versoPrev) window.EXTRA.versoPrev();
        break;
      case 'next':
        if (window.EXTRA && window.EXTRA.versoNext) window.EXTRA.versoNext();
        break;
      case 'tone+':
        P.setKey((S.keySemi || 0) + 1);
        break;
      case 'tone-':
        P.setKey((S.keySemi || 0) - 1);
        break;
      case 'tempo+':
        P.setRate((S.rate || 1) + 0.05);
        break;
      case 'tempo-':
        P.setRate((S.rate || 1) - 0.05);
        break;
      case 'ui':
        document.body.classList.toggle('fs');
        break;
      case 'esci':
        if (document.fullscreenElement) document.exitFullscreen();
        document.body.classList.remove('fs');
        break;
      /* ===== regia completa (v73): show, registrazioni, sfide, stanze ===== */
      case 'rec': if (P.toggleRec) P.toggleRec(); break;
      case 'mic': if (P.toggleMic) P.toggleMic(); break;
      case 'foto': if (P.scattaFoto) P.scattaFoto(); break;
      case 'tema': if (P.toggleTheme) P.toggleTheme(); break;
      case 'canta': if (P.apriCanta) P.apriCanta(); break;
      case 'cat': if (P.openCatalog) P.openCatalog(); break;
      case 'duetto': if (P.toggleInsieme) P.toggleInsieme(); break;
      case 'gara': { const b = document.getElementById('btn-gioca'); if (b) b.click(); break; }
      case 'serata': { const b = document.getElementById('btn-open-serata'); if (b) b.click(); break; }
      case 'menu': { const b = document.getElementById('btn-menu'); if (b) b.click(); break; }
      case 'home': if (P.showScreen) P.showScreen('home'); break;
      case 'zitta': if (window.PRESENTATORE && PRESENTATORE.zitta) PRESENTATORE.zitta(); break;
      case 'ferma': if (S && S.playing) P.togglePlay(); if (window.REPORT && REPORT.ferma) REPORT.ferma(); break;
    }
    /* comandi con parametro: emoji:👏  ·  presenta:testo */
    if (c.indexOf('emoji:') === 0 && window.REPORT && REPORT.manda) REPORT.manda(c.slice(6));
    if (c.indexOf('presenta:') === 0 && window.PRESENTATORE && PRESENTATORE.parla) PRESENTATORE.parla(c.slice(9));
    invia({ tipo: 'stato', s: statoTV() });
  }

  /* brano inviato dalla regia: file .mid/.kar come base64 */
  let _ultimoBranoKey = '', _ultimoBranoT = 0;
  function riceviBrano(p) {
    if (!p || !p.dati) return;
    /* v95.24: stesso brano dai due ponti entro 8 s = un arrivo solo */
    const _bk = (p.nome || '') + '|' + p.dati.length;
    if (_bk === _ultimoBranoKey && Date.now() - _ultimoBranoT < 8000) return;
    _ultimoBranoKey = _bk; _ultimoBranoT = Date.now();
    try {
      const P = window.PALCO;
      const bin = atob(p.dati);
      const buf = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
      const file = new File([buf], p.nome || 'brano.mid', { type: 'audio/midi' });
      /* testo .lrc ricevuto dalla regia: usalo prima di caricare il brano (v83) */
      try {
        if (p.testoLrc && P.S && P.S.pending) {
          P.S.pending.lyrics = new File([p.testoLrc], (p.titolo || 'testo') + '.lrc', { type: 'text/plain' });
        }
      } catch (e) { /* noop */ }
      if (P && P.caricaMidi) {
        /* v95.35: regia PRIMA di ensureCtx, altrimenti il contesto nasce
           con sampleRate/limiter della modalita' precedente e debole
           arriva a grafo gia' costruito (non si applica davvero) */
        if (p.regia) {
          try {
            if (P.setLiveMode) P.setLiveMode(p.regia.mode, true);
            if (P.setLiveFx) P.setLiveFx(p.regia.fx, true);
            if (P.impostaSfondo) P.impostaSfondo(p.regia.sfondo, true);
            window.PALCO_DEBOLE = !!p.regia.debole;
            try { localStorage.setItem('palco-debole', p.regia.debole ? '1' : '0'); } catch (e) { /* noop */ }
            /* v95.36: audio della regia PRIMA di ensureCtx (volume/EQ
               nascono giusti col contesto e col player) */
            if (p.regia.audio && P.applicaAudioRemoto) P.applicaAudioRemoto(p.regia.audio);
          } catch (e) { /* noop */ }
        }
        if (P.ensureCtx) { try { P.ensureCtx(); } catch (e) { /* noop */ } }
        if (window.PRESENTATORE && PRESENTATORE.presenta && p.titolo) PRESENTATORE.presenta({ nome: p.artista || '', titolo: p.titolo || '' });
        P.caricaMidi(file);
        /* conferma alla regia: il brano è arrivato (v77) */
        invia({ tipo: 'brano-ok' });
        inviaCan('brano-ok', {});
        /* se l'audio resta sospeso serve un tocco sulla TV */
        setTimeout(() => {
          try {
            const actx = P.S && P.S.ctx;
            if (actx && (actx.state === 'suspended' || actx.state === 'interrupted')) {
              const av = document.createElement('div');
              av.style.cssText = 'position:fixed;inset:0;z-index:210;display:flex;align-items:center;justify-content:center;background:rgba(11,16,32,.86);color:#fff;font:700 26px system-ui;cursor:pointer;text-align:center;padding:20px';
              av.textContent = 'Premi OK sulla TV per avviare l\'audio';
              av.addEventListener('click', () => { if (P.ensureCtx) P.ensureCtx(); av.remove(); });
              document.body.appendChild(av);
            }
          } catch (e) { /* noop */ }
        }, 700);
      }
    } catch (e) { /* file non valido */ }
  }

  /* ================= TELECOMANDO ================= */
  function aggiornaStato(s) {
    const t = $('tr-titolo');
    if (t) t.textContent = s && s.title ? (s.title + (s.artist ? ' · ' + s.artist : '')) : 'In attesa della TV…';
    const st = $('tr-stato');
    if (st) {
      st.textContent = s
        ? (s.playing ? ' ' : '❚❚ ') + Math.floor(s.time / 60) + ':' + String(Math.floor(s.time % 60)).padStart(2, '0') +
          (s.dur ? ' / ' + Math.floor(s.dur / 60) + ':' + String(Math.floor(s.dur % 60)).padStart(2, '0') : '') +
          '  · tono ' + (s.key > 0 ? '+' : '') + s.key + ' · tempo ' + Math.round(s.rate * 100) + '%'
        : '—';
    }
  }
  function modalitaCtrl() {
    document.body.classList.add('ctrl-mode');
    connetti();
    const rem = $('tv-remote');
    if (rem) {
      rem.hidden = false;
      const riga = document.createElement('div');
      riga.style.cssText = 'display:flex;gap:8px;align-items:center;margin-bottom:10px;';
      riga.innerHTML = '<input id="tr-codice" placeholder="Codice TV" inputmode="numeric" maxlength="4" style="flex:0 0 110px;padding:10px;border-radius:12px;border:1px solid rgba(148,163,184,.5);background:rgba(255,255,255,.06);color:inherit;font:600 16px system-ui;text-align:center;letter-spacing:3px;"><button class="tr-btn" id="tr-connetti" style="flex:1;">Collegati alla TV</button>';
      rem.insertBefore(riga, rem.firstChild);
      $('tr-connetti').addEventListener('click', () => {
        const v = ($('tr-codice').value || '').trim();
        if (!/^\d{4}$/.test(v)) { const t = $('tr-titolo'); if (t) t.textContent = 'Codice non valido: 4 cifre.'; return; }
        tvCode = v;
        apriCanale(null, () => inviaCan('hello'), aggiornaStato);
        inviaCan('hello');
        const t = $('tr-titolo');
        if (t) t.textContent = 'In cerca della TV (codice ' + v + ')…';
      });
    }
    /* QR della TV o link con ?codice=: collegamento automatico, niente da digitare */
    const codParam = q.get('codice');
    if (codParam && /^\d{4}$/.test(codParam)) {
      const inpCod = $('tr-codice');
      if (inpCod) inpCod.value = codParam;
      setTimeout(() => { const b = $('tr-connetti'); if (b) b.click(); }, 600);
    }
    /* ===== CONSOLE DI REGIA (v73): tutto comandabile mentre la TV canta ===== */
    const regia = document.createElement('div');
    regia.id = 'tr-regia';
    regia.style.cssText = 'margin-top:16px;display:flex;flex-direction:column;gap:14px;';
    regia.innerHTML = `
      <div>
        <div style="font:700 13px system-ui;letter-spacing:1px;text-transform:uppercase;color:#9fb3c8;margin-bottom:7px"> Brani da mandare alla TV</div>
        <div style="display:flex;gap:8px">
          <select id="tr-brano" style="flex:1;padding:10px;border-radius:12px;border:1px solid rgba(148,163,184,.5);background:rgba(255,255,255,.06);color:inherit;font:600 14px system-ui"></select>
          <button class="tr-btn" id="tr-manda-brano" style="flex:0 0 auto;padding:10px 14px">TV</button>
        </div>
        <button class="tr-btn" id="tr-manda-file" style="margin-top:8px;width:100%">Manda un file .mid/.kar</button>
        <button class="tr-btn" id="tr-stacca" style="margin-top:8px;width:100%">Stacca il palco in una finestra (VanBasco style)</button>
        <input type="file" id="tr-file-input" accept=".mid,.kar" hidden>
      </div>
      <div>
        <div style="font:700 13px system-ui;letter-spacing:1px;text-transform:uppercase;color:#9fb3c8;margin-bottom:7px"> Show e sfide</div>
        <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px">
          <button class="tr-btn" data-c="gara">Gioca</button>
          <button class="tr-btn" data-c="serata"> Serata</button>
          <button class="tr-btn" data-c="canta">Canta</button>
          <button class="tr-btn" data-c="cat"> Catalogo</button>
          <button class="tr-btn" data-c="duetto">Duetto</button>
          <button class="tr-btn" data-c="menu">Menu</button>
        </div>
      </div>
      <div>
        <div style="font:700 13px system-ui;letter-spacing:1px;text-transform:uppercase;color:#9fb3c8;margin-bottom:7px"> Registrazioni e palco</div>
        <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px">
          <button class="tr-btn" data-c="rec">Registra</button>
          <button class="tr-btn" data-c="mic">Microfono</button>
          <button class="tr-btn" data-c="foto">Foto</button>
          <button class="tr-btn" data-c="tema">Tema</button>
          <button class="tr-btn" data-c="home">Home</button>
          <button class="tr-btn" data-c="ferma">Ferma tutto</button>
        </div>
      </div>
      <div>
        <div style="font:700 13px system-ui;letter-spacing:1px;text-transform:uppercase;color:#9fb3c8;margin-bottom:7px">Reazioni e presentatore</div>
        <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px">
          <button class="tr-btn" data-c="emoji:👏"></button>
          <button class="tr-btn" data-c="emoji:🔥"></button>
          <button class="tr-btn" data-c="emoji:😂"></button>
          <button class="tr-btn" data-c="emoji:❤️"></button>
        </div>
        <div style="display:flex;gap:8px;margin-top:8px">
          <input id="tr-presenta" placeholder="Il presentatore dice…" style="flex:1;padding:10px;border-radius:12px;border:1px solid rgba(148,163,184,.5);background:rgba(255,255,255,.06);color:inherit;font:600 14px system-ui">
          <button class="tr-btn" id="tr-dici" style="flex:0 0 auto;padding:10px 14px"></button>
          <button class="tr-btn" data-c="zitta" style="flex:0 0 auto;padding:10px 14px"></button>
        </div>
      </div>`;
    rem.appendChild(regia);
    if (window.ICONE) { try { window.ICONE.applica(); } catch (e) { /* noop */ } }

    /* elenco brani del dispositivo regia (IndexedDB "palco-basi-mie") */
    const selBrano = document.getElementById('tr-brano');
    const caricaBraniRegia = () => {
      const voci = [];
      const visto = new Set();
      const aggiungi = (nome, ottieniFile) => {
        const key = String(nome).toLowerCase();
        if (visto.has(key)) return;
        visto.add(key);
        voci.push({ nome, ottieniFile });
      };
      /* 1) tutto il catalogo della regia: basi collegate, drive, caricate */
      try {
        const P = window.PALCO;
        const basi = (P && P.S && P.S.catalog && P.S.catalog.basi) || [];
        basi.forEach(b => aggiungi(b.t || b.slug, async () => {
          const resp = await fetch(b.file);
          return new File([await resp.blob()], b.slug + (b.ext || '.mid'));
        }));
      } catch (e) { /* noop */ }
      /* 2) basi collegate (IndexedDB locale del dispositivo) */
      try {
        const q2 = indexedDB.open('palco-basi-mie', 1);
        q2.onsuccess = () => {
          const g = q2.result.transaction('basi').objectStore('basi').getAll();
          g.onsuccess = () => {
            (g.result || []).forEach(r => aggiungi(r.nome || r.slug, async () => new File([r.blob], r.nome || (r.slug + '.mid'))));
            scriviElenco();
          };
        };
      } catch (e) { /* noop */ }
      function scriviElenco() {
        selBrano.innerHTML = voci.length
          ? voci.map((v, i) => '<option value="' + i + '">' + String(v.nome).replace(/[<>&]/g, '') + '</option>').join('')
          : '<option value="">(nessuna base: carica o collega le tue basi)</option>';
        selBrano._voci = voci;
      }
      scriviElenco();
    };
    caricaBraniRegia();

    const inviaFile = (file) => {
      if (!file) return;
      if (!/\.(mid|kar)$/i.test(file.name)) { const t2 = $('tr-titolo'); if (t2) t2.textContent = 'Solo file .mid o .kar'; return; }
      /* readAsDataURL: sicuro anche per file grandi (v75: il fromCharCode
         con file oltre 64KB non partiva proprio) */
      const r = new FileReader();
      r.onload = () => {
        const dati = String(r.result).split(',')[1] || '';
        const payload = { nome: file.name, titolo: file.name.replace(/\.(mid|kar)$/i, ''), artista: '', dati };
        invia({ tipo: 'brano', p: payload });
        inviaCan('brano', payload);
        const t2 = $('tr-titolo');
        if (t2) t2.textContent = 'Inviato alla TV: ' + file.name;
      };
      r.readAsDataURL(file);
    };
    const btnManda = document.getElementById('tr-manda-brano');
    if (btnManda) btnManda.addEventListener('click', async () => {
      const voci = selBrano._voci || [];
      const voce = voci[Number(selBrano.value)];
      if (!voce) { const t2 = $('tr-titolo'); if (t2) t2.textContent = 'Scegli un brano dalla lista.'; return; }
      try {
        const t2 = $('tr-titolo');
        if (t2) t2.textContent = 'Invio «' + voce.nome + '» alla TV…';
        inviaFile(await voce.ottieniFile());
      } catch (e) { const t2 = $('tr-titolo'); if (t2) t2.textContent = 'Errore nel preparare il brano.'; }
    });
    const btnFile = document.getElementById('tr-manda-file');
    const inFile = document.getElementById('tr-file-input');
    if (btnFile && inFile) {
      btnFile.addEventListener('click', () => inFile.click());
      inFile.addEventListener('change', () => { inviaFile(inFile.files && inFile.files[0]); inFile.value = ''; });
    }
    const btnStacca = document.getElementById('tr-stacca');
    if (btnStacca) btnStacca.addEventListener('click', () => {
      /* stessa finestra del browser = collegamento automatico, senza codice */
      window.open(location.pathname + '?tv=1', 'palco-tv', 'width=1280,height=720');
      const t2 = $('tr-titolo');
      if (t2) t2.textContent = 'Palco staccato: trascinalo sul secondo monitor o sulla TV.';
    });
    const btnDici = document.getElementById('tr-dici');
    if (btnDici) btnDici.addEventListener('click', () => {
      const inp = document.getElementById('tr-presenta');
      const testo = (inp && inp.value || '').trim();
      if (!testo) return;
      invia({ tipo: 'comando', c: 'presenta:' + testo });
      inviaCan('cmd', { c: 'presenta:' + testo });
      if (inp) inp.value = '';
    });

    if (bus) bus.onmessage = ev => {
      const d = ev.data;
      if (!d || d.tipo !== 'stato') return;
      aggiornaStato(d.s);
    };
    document.querySelectorAll('#tv-remote .tr-btn[data-c]').forEach(b => {
      b.addEventListener('click', () => {
        const c = b.dataset.c;
        if (c === 'ui') {
          invia({ tipo: 'comando', c: 'ui' }); inviaCan('cmd', { c: 'ui' });
          return;
        }
        invia({ tipo: 'comando', c: c });
        inviaCan('cmd', { c: c });
      });
    });
    /* richiede subito lo stato */
    invia({ tipo: 'hello' });
    setInterval(() => { invia({ tipo: 'hello' }); inviaCan('hello'); }, 2500);
    setTimeout(() => {
      const t = $('tr-titolo');
      if (t && t.textContent === 'In attesa della TV…') {
        t.textContent = 'Nessuna TV trovata: apri la TV con ?tv=1 e inserisci qui il codice che mostra in basso a destra.';
      }
    }, 7000);
  }

  function avvia() {
    try {
      if (modo === 'tv') modalitaTV();
      else if (modo === 'ctrl') modalitaCtrl();
      else ascoltaInviti();   /* pagina normale: in ascolto dell'invito "Invia alla TV" */
    } catch (e) { console.error(e); }
  }
  if (document.body) avvia();
  else if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', avvia);
  else avvia();
})();
