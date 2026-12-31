/* ============================================================
 * PALCO — Chromecast (sender CAF)
 * Il pulsante «Chromecast» apre la trasmissione. Per mostrare la
 * pagina della TV serve il ricevitore PALCO (cast.html): una sola
 * volta lo si registra gratuitamente nella Google Cast SDK Developer
 * Console e si mette l'App ID in js/config.js (PALCO_CAST_APP_ID).
 * Senza App ID il pulsante offre il link della TV da aprire sul
 * browser della TV (Android TV / Google TV / Fire TV).
 * ============================================================ */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const NS = 'urn:x-cast:it.digicrei.palco';
  let ctx = null, session = null;

  function TX(m, ms) { const P = window.PALCO; if (P && P.toast) P.toast(m, ms); }
  function appId() {
    const c = window.PALCO_CAST_APP_ID;
    if (c && String(c).trim()) return String(c).trim();
    const s = window.PALCO_SUPABASE && window.PALCO_SUPABASE.castAppId;
    return s ? String(s).trim() : '';
  }
  function urlTV() {
    const u = new URL(location.href);
    u.searchParams.set('tv', '1');
    return u.toString();
  }
  function urlRicevitore() {
    const p = location.pathname.replace(/[^/]*$/, '');
    return location.origin + p + 'cast.html';
  }
  function caricaSDK() {
    return new Promise(res => {
      if (window.cast && window.cast.framework) return res(true);
      window.__onGCastApiAvailable = function (ok) { res(!!ok); };
      const s = document.createElement('script');
      s.src = 'https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1';
      s.onerror = function () { res(false); };
      document.head.appendChild(s);
      setTimeout(function () { res(!!(window.cast && window.cast.framework)); }, 7000);
    });
  }
  function inizializza() {
    if (!window.cast || !window.cast.framework) return false;
    try {
      const id = appId();
      const DMR = (window.chrome && chrome.cast && chrome.cast.media)
        ? chrome.cast.media.DEFAULT_MEDIA_RECEIVER_APP_ID : '';
      const opts = { receiverApplicationId: id || DMR };
      if (!opts.receiverApplicationId) return false;
      try {
        if (window.chrome && chrome.cast && chrome.cast.AutoJoinPolicy) {
          opts.autoJoinPolicy = chrome.cast.AutoJoinPolicy.ORIGIN_SCOPED;
        }
      } catch (e) { /* noop */ }
      cast.framework.CastContext.getInstance().setOptions(opts);
      ctx = cast.framework.CastContext.getInstance();
      ctx.addEventListener(cast.framework.CastContextEventType.SESSION_STARTED, function (s) { session = s; collegato(); });
      ctx.addEventListener(cast.framework.CastContextEventType.SESSION_ENDED, function () { session = null; aggiornaModale(); });
      return true;
    } catch (e) { return false; }
  }
  function titolo() {
    const P = window.PALCO;
    if (P && P.S && P.S.song) return P.S.song.title;
    return 'PALCO Karaoke';
  }
  function collegato() {
    aggiornaModale();
    if (!session) return;
    try {
      session.sendMessage(NS, { url: urlTV(), titolo: titolo() });
      TX('Connesso al Chromecast: apro la pagina della TV.', 2800);
    } catch (e) {
      TX('Chromecast collegato, ma il ricevitore non è quello di PALCO.', 3400);
    }
  }
  function inAppInstallata() {
    try { return !!(window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true; }
    catch (e) { return false; }
  }
  function aggiornaModale() {
    const st = $('cast-stato');
    const prova = $('btn-cast-prova');
    const id = appId();
    if (prova) prova.hidden = !id;
    if (!st) return;
    if (inAppInstallata()) {
      st.textContent = '⚠️ Sei nell’«app» installata da Chrome: qui il Chromecast non può vedere i dispositivi (limitazione di Android). Apri il palco in Chrome, il browser, e riprova da lì. Intanto funziona il telecomando via codice.';
    } else if (!id) {
      st.textContent = 'Per trasmettere direttamente serve una tantum registrare il ricevitore PALCO (gratis). Intanto: apri PALCO sul browser della TV e tocca «Invia alla TV» qui sotto — collegamento automatico, senza digitare il link.';
    } else if (session) {
      st.textContent = 'Connesso al Chromecast: la pagina della TV si sta aprendo.';
    } else {
      st.textContent = 'Chromecast pronto: tocca «Trasmetti alla TV» e scegli il dispositivo.';
    }
    const u = $('cast-url'); if (u) u.textContent = urlTV();
    const r = $('cast-receiver'); if (r) r.textContent = urlRicevitore();
  }
  /* ---- Presentation API: selettore «Trasmetti» nativo di Chrome.
     Niente SDK, niente App ID: il Chromecast carica la pagina della TV
     e questa connessione porta i comandi del telecomando. */
  let conn = null;
  function invia(msg) {
    /* 1) sessione Cast (receiver PALCO) — 2) connessione Presentation */
    if (session) {
      try { session.sendMessage(NS, msg); return; } catch (e) { /* noop */ }
    }
    if (conn && conn.state === 'connected') {
      try { conn.send(JSON.stringify(msg)); } catch (e) { /* noop */ }
    }
  }
  async function avviaPresentation() {
    if (!(window.PresentationRequest)) return false;
    try {
      const req = new PresentationRequest([urlTV()]);
      const c = await req.start();       // appare «Trasmetti a…» con i dispositivi
      conn = c;
      c.onconnect = () => TX('Collegato alla TV!', 2600);
      c.onmessage = () => {};
      c.onterminate = () => { conn = null; TX('Trasmissione alla TV chiusa.', 2200); };
      invia({ tipo: 'ciao', titolo: titolo() });
      TX('Collegato alla TV: il palco è sullo schermo grande.', 3200);
      return true;
    } catch (e) {
      return false;                      // utente ha annullato o niente dispositivi
    }
  }
  function apriModale() { const m = $('modal-cast'); if (m) m.classList.add('show'); aggiornaModale(); }
  function chiudiModale() { const m = $('modal-cast'); if (m) m.classList.remove('show'); }

  async function azione() {
    /* nell'app installata (PWA) il Cast SDK non vede i dispositivi: avviso */
    if (inAppInstallata()) {
      apriModale();
      TX('Chromecast non disponibile nell’app installata: apri il palco in Chrome.', 3600);
      return;
    }
    /* 1) Cast SDK con l'App ID registrato: il ricevitore PALCO (cast.html)
          carica la pagina sulla TV. È la via che funziona sui Chromecast:
          la Presentation API da sola non apre pagine su un Chromecast. */
    const ok = await caricaSDK();
    if (ok && window.cast && window.cast.framework && inizializza()) {
      apriModale();
      if (!appId()) { TX('Manca l’App ID del ricevitore: uso il link della TV.', 3000); }
      else if (session) { collegato(); return; }
      else {
        try { await ctx.requestSession(); return; }
        catch (e) { TX('Nessun dispositivo scelto. Se la TV non appare: apri la finestra del palco e usa l\'icona Cast di Chrome (funziona con ogni TV).', 5200); return; }
      }
    }
    /* 2) fallback: selettore «Trasmetti» di Chrome (Presentation API) */
    if (await avviaPresentation()) return;
    /* 3) link manuale della TV */
    apriModale();
    TX('Chromecast disponibile solo in Chrome (o usa il link della TV).', 3200);
  }

  function bind() {
    /* telecomando: se la TV e' connessa, play/stop vanno anche a lei */
    document.addEventListener('click', function (e) {
      if (!conn || conn.state !== 'connected') return;
      const t = e.target && e.target.closest ? e.target.closest('#btn-play, #btn-stop, #btn-repeat-verse') : null;
      if (!t) return;
      invia({ tipo: t.id === 'btn-play' ? 'toggle' : (t.id === 'btn-stop' ? 'stop' : 'ripeti') });
    }, true);
    const b1 = $('btn-cast'); if (b1) b1.addEventListener('click', azione);
    const b2 = $('sh-cast'); if (b2) b2.addEventListener('click', () => {
      const s = $('sheet'); if (s) { s.classList.remove('open'); s.hidden = true; s.setAttribute('aria-hidden', 'true'); }
      azione();
    });
    const bc = $('btn-cast-chiudi'); if (bc) bc.addEventListener('click', chiudiModale);
    const bp = $('btn-cast-prova'); if (bp) bp.addEventListener('click', async () => {
      if (session) { collegato(); return; }
      try { await ctx.requestSession(); } catch (e) { TX('Nessun dispositivo scelto. Se la TV non appare: apri la finestra del palco e usa l\'icona Cast di Chrome (funziona con ogni TV).', 5200); }
    });
    const bl = $('btn-cast-link'); if (bl) bl.addEventListener('click', () => {
      const url = urlTV();
      const f = () => TX('Link della TV copiato', 2000);
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(f, f);
      else f();
    });
    const bi = $('btn-cast-invia');
    if (bi) bi.addEventListener('click', () => {
      if (window.TELECOM && TELECOM.inviaInvitoTV) { TELECOM.inviaInvitoTV(); TX('📺 Invito inviato: la TV aperta su PALCO si collega da sola.', 3400); }
      else TX('Apri prima PALCO sul telefono e riprova.', 3000);
    });
    const m = $('modal-cast');
    if (m) m.addEventListener('click', e => { if (e.target === m) chiudiModale(); });
  }

  /* ---- modalita TV: la pagina ?tv=1 riceve i comandi dal telefono ---- */
  function onMsgTV(e) {
    let m = {};
    try { m = typeof e.data === 'string' ? JSON.parse(e.data) : (e.data || {}); } catch (err) { return; }
    if (!m || !m.tipo) return;
    const P = window.PALCO;
    if (!P) return;
    if (m.tipo === 'ciao') { /* saluto iniziale */ }
    else if (m.tipo === 'toggle') P.togglePlay();
    else if (m.tipo === 'stop') { try { if (P.stop) P.stop(); else P.togglePlay(); } catch (err) {} }
    else if (m.tipo === 'ripeti') { try { if (P.repRepeat) P.repRepeat(); } catch (err) {} }
    else if (m.tipo === 'key' && typeof m.val === 'number') P.setKey(m.val);
    else if (m.tipo === 'rate' && typeof m.val === 'number') P.setRate(m.val);
    else if (m.tipo === 'seek' && typeof m.val === 'number') P.seekVideo(m.val);
    else if (m.tipo === 'tema' && m.val) P.setTema(m.val);
    else if (m.tipo === 'diag') { if (P.diagnosticaAudio) P.diagnosticaAudio(); }
    /* v95.27 — comandi di regia dal telefono via ponte Cast */
    else if (m.tipo === 'regia' && typeof m.c === 'string') {
      if (m.c === 'diag') { if (P.diagnosticaAudio) P.diagnosticaAudio(); }
      else if (m.c.indexOf('viz:') === 0 && P.setLiveMode) P.setLiveMode(m.c.slice(4), true);
      else if (m.c.indexOf('fx:') === 0 && P.setLiveFx) P.setLiveFx(m.c.slice(3), true);
      else if (m.c.indexOf('sfondo:') === 0 && P.impostaSfondo) P.impostaSfondo(m.c.slice(7), true);
      else if (m.c.indexOf('audio:') === 0) {   /* v95.36 */
        try { if (P.applicaAudioRemoto) P.applicaAudioRemoto(JSON.parse(m.c.slice(6))); } catch (e) { /* noop */ }
      }
      else if (m.c.indexOf('debole:') === 0) {
        window.PALCO_DEBOLE = m.c.slice(7) === '1';
        if (window.PALCO_DEBOLE) window.PALCO_AUDIO_LEGGERO = true;
        try { localStorage.setItem('palco-debole', m.c.slice(7)); } catch (e) { /* noop */ }
        if (P.aggiornaLimiter) { try { P.aggiornaLimiter(); } catch (e) { /* noop */ } }
      }
    }
  }
  if (/[?&]tv=1/.test(location.search)) {
    /* comandi dal ricevitore Cast (ponte iframe → pagina) */
    window.addEventListener('message', onMsgTV);
    /* comandi via Presentation API (link diretto della TV) */
    if (navigator.presentation && navigator.presentation.receiver) {
      try {
        navigator.presentation.receiver.connectionList.then(function (list) {
          list.connections.forEach(function (c) { c.onmessage = onMsgTV; });
          list.onconnectionavailable = function (e) { e.connection.onmessage = onMsgTV; };
        });
      } catch (e) { /* noop */ }
    }
  }
  window.PALCO_CAST = { azione, urlTV, urlRicevitore, invia, get connesso() { return !!session || !!(conn && conn.state === 'connected'); } };   /* v95.36: anche la sessione Cast conta (prima solo Presentation: i comandi regia non partivano) */

  if (document.body) bind();
  else if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();
})();
