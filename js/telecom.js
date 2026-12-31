/* ============================================================
 * PALCO — TELECOM: ponte tra la app completa e la TV.
 * La app (PC/telefono) resta la regia; alla TV va solo il palco.
 *   - Collegamento con codice a 4 cifre (Supabase, dispositivi diversi)
 *   - Collegamento automatico BroadcastChannel (finestra staccata,
 *     stesso browser — bottone "Stacca la TV")
 * ============================================================ */
'use strict';

const TELECOM = (() => {
  /* config letta al MOMENTO dell'uso: se telecom.js parte prima di config.js il canale non si apre (v78) */
  function cfg() { return window.PALCO_SUPABASE || null; }
  const CANALE = 'palco-tv';
  let bus = null;
  try { if (typeof BroadcastChannel !== 'undefined') bus = new BroadcastChannel(CANALE); } catch (e) { bus = null; }
  let can = null, codice = null, connessa = false;

  function inviaBus(d) { try { if (bus) bus.postMessage(d); } catch (e) { /* noop */ } }
  try { if (bus) bus.onmessage = ev => { const d = ev.data; if (d && (d.tipo === 'brano-ok' || d.tipo === 'stato')) { if (d.tipo === 'brano-ok') confermaBrano(); else onStato(d.s); } }; } catch (e) { /* noop */ }
  function inviaTutto(evBus, evCan, payload) {
    inviaBus(evBus);
    inviaCanale(evCan, payload);
  }

  /* ---------- collegamento ---------- */
  function collega(cod) {
    codice = String(cod || '').trim();
    if (!/^\d{4}$/.test(codice)) return false;
    try { localStorage.setItem('palco-tv-code', codice); } catch (e) { /* noop */ }
    apriCanale();
    connessa = true;
    inviaCanale('hello', {});
    inviaBus({ tipo: 'hello' });
    aggiornaBadge();
    inviaRegia();   /* v95.25: la TV riceve subito visualizzatore/effetto/sfondo/debole della regia */
    return true;
  }
  let canalePronto = false;
  const coda = [];
  function apriCanale() {
    const C = cfg();
    if (can || !C || !C.url || !window.supabase || !window.supabase.createClient) return;
    try {
      const sb = window.supabase.createClient(C.url, C.key);
      can = sb.channel('palco-tv-' + codice, { config: { broadcast: { self: false } } });
      can.on('broadcast', { event: 'stato' }, e => { if (e && e.payload) onStato(e.payload.s); });
      can.on('broadcast', { event: 'brano-ok' }, e => { confermaBrano(); });
      can.subscribe(st => {
        /* i messaggi inviati PRIMA che il canale sia pronto si perdevano:
           ora restano in coda fino a SUBSCRIBED (v77) */
        if (st === 'SUBSCRIBED') {
          canalePronto = true;
          while (coda.length) { const m = coda.shift(); inviaCanale(m.ev, m.payload); }
        }
      });
    } catch (e) { can = null; }
  }
  function inviaCanale(ev, payload) {
    if (!can) return;
    if (!canalePronto) { coda.push({ ev, payload }); return; }
    try { can.send({ type: 'broadcast', event: ev, payload: payload || {} }); } catch (e) { /* noop */ }
  }
  function scollega() {
    try { localStorage.removeItem('palco-tv-code'); } catch (e) { /* noop */ }
    connessa = false; codice = null;
    try { if (can) can.unsubscribe(); } catch (e) { /* noop */ }
    can = null;
    aggiornaBadge();
  }
  function riprendi() {
    try {
      const c = localStorage.getItem('palco-tv-code');
      if (c && /^\d{4}$/.test(c)) { codice = c; connessa = true; apriCanale(); }
    } catch (e) { /* noop */ }
  }

  /* la TV risponde: siamo collegati */
  let ultimoStato = 0;
  function onStato() { ultimoStato = Date.now(); }

  /* ---------- invio brano e comandi ---------- */
  let attesaAck = null;
  function confermaBrano() {
    if (attesaAck) { clearTimeout(attesaAck); attesaAck = null; }
    if (window.PALCO && PALCO.toast) PALCO.toast('📺 La TV sta riproducendo ✓', 3000);
  }
  /* v95.25 — fotografia delle impostazioni di palco della regia */
  function regiaCorrente() {
    try {
      const P = window.PALCO;
      if (!P || !P.S || !P.S.live) return null;
      return {
        mode: P.S.live.mode || 'bars',
        fx: P.S.live.fx || 'none',
        sfondo: document.documentElement.getAttribute('data-sfondo') || 'classico',
        debole: !!window.PALCO_DEBOLE,
        audio: (P.statoAudioRegia ? P.statoAudioRegia() : null),   /* v95.36: regolazioni audio col brano */
      };
    } catch (e) { return null; }
  }
  function inviaRegia() {
    const r = regiaCorrente();
    if (!r || !connessa) return;
    inviaCmd('viz:' + r.mode);
    inviaCmd('fx:' + r.fx);
    inviaCmd('sfondo:' + r.sfondo);
    inviaCmd('debole:' + (r.debole ? '1' : '0'));
    if (r.audio) inviaCmd('audio:' + JSON.stringify(r.audio));   /* v95.36 */
  }

  function inviaBrano(file) {
    if (!deveInviare()) return false;
    const r = new FileReader();
    r.onload = async () => {
      const dati = String(r.result).split(',')[1] || '';
      const payload = {
        nome: file.name,
        titolo: String(file.name).replace(/\.(mid|kar)$/i, ''),
        artista: '',
        dati
      };
      /* se c'è un testo .lrc in attesa, viaggia col brano (v83) */
      try {
        const lrc = window.PALCO && PALCO.S && PALCO.S.pending && PALCO.S.pending.lyrics;
        if (lrc && lrc.text) payload.testoLrc = await (window.Subs && Subs.leggiTesto ? Subs.leggiTesto(lrc) : lrc.text());
      } catch (e) { /* noop */ }
      payload.regia = regiaCorrente();   /* v95.25: la TV applica visualizzatore/effetto/sfondo/debole a ogni brano */
      inviaTutto({ tipo: 'brano', p: payload }, 'brano', { p: payload });   /* wrapper .p anche su Supabase (v78) */
      /* v90: badge fisso per STOPPARE/PAUSARE ciò che gira sulla TV */
      mostraBadgeTV(payload && payload.title);
      /* feedback VERO: la TV conferma la ricezione (v77) */
      if (attesaAck) clearTimeout(attesaAck);
      attesaAck = setTimeout(() => {
        attesaAck = null;
        if (window.PALCO && PALCO.toast) PALCO.toast('⚠️ La TV non risponde: controlla che sia aperta e collegata.', 5200);
      }, 6000);
    };
    r.readAsDataURL(file);
    return true;
  }
  /* v90 — badge "in riproduzione sulla TV": da qui si mette in pausa o si ferma */
  function mostraBadgeTV(titolo) {
    let b = document.getElementById('tv-playing-badge');
    if (!b) {
      b = document.createElement('div');
      b.id = 'tv-playing-badge';
      b.style.cssText = 'position:fixed;right:14px;bottom:calc(78px + env(safe-area-inset-bottom));z-index:395;display:flex;gap:8px;align-items:center;' +
        'background:rgba(16,23,49,.94);color:#fff;border-radius:16px;padding:11px 13px;' +
        'font:600 13.5px system-ui;box-shadow:0 12px 40px rgba(0,0,0,.45);max-width:92vw';
      document.body.appendChild(b);
    }
    b.innerHTML = '';
    const tx = document.createElement('div');
    tx.style.cssText = 'flex:1;min-width:110px';
    tx.innerHTML = (window.ICONE ? window.ICONE.svg('cast') + ' ' : '') + 'In riproduzione sulla TV' + (titolo ? '<br><small style="opacity:.8">' + String(titolo).slice(0, 40) + '</small>' : '');
    const pausa = document.createElement('button');
    pausa.style.cssText = 'padding:8px 11px;border-radius:11px;border:0;background:#4F8EF7;color:#fff;font:700 13px system-ui;cursor:pointer';
    pausa.innerHTML = (window.ICONE ? window.ICONE.svg('pause') : '❚❚');
    pausa.onclick = () => {
      inviaCmd('pause');
      pausa.innerHTML = (window.ICONE ? window.ICONE.svg('play') : '▶');
      pausa.onclick = () => { inviaCmd('play'); pausa.innerHTML = (window.ICONE ? window.ICONE.svg('pause') : '❚❚'); };
    };
    const stop = document.createElement('button');
    stop.style.cssText = 'padding:8px 11px;border-radius:11px;border:1px solid rgba(239,68,68,.5);background:transparent;color:#fca5a5;font:700 13px system-ui;cursor:pointer';
    stop.innerHTML = (window.ICONE ? window.ICONE.svg('stop') : '■');
    stop.onclick = () => {
      inviaCmd('stop');
      if (window.PALCO && PALCO.toast) PALCO.toast('⏹ Fermato sulla TV', 2000);
      b.remove();
    };
    b.appendChild(tx);
    b.appendChild(pausa);
    b.appendChild(stop);
  }

  function inviaCmd(c) {
    if (!connessa) return false;
    inviaTutto({ tipo: 'comando', c: c }, 'cmd', { c: c });
    return true;
  }

  /* ---------- UI: pannello "Collega la TV" ---------- */
  function sheet() {
    let el = document.getElementById('telecom-sheet');
    if (el) return el;
    el = document.createElement('div');
    el.id = 'telecom-sheet';
    el.style.cssText = 'position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);width:min(420px,92vw);background:#101731;color:#e2e8f0;border:1px solid rgba(148,163,184,.3);border-radius:18px;padding:22px;z-index:400;font:15px/1.6 system-ui;box-shadow:0 30px 80px rgba(0,0,0,.55)';
    el.innerHTML = `
      <div style="font:700 17px system-ui;margin-bottom:6px">Collega la TV</div>
      <div style="color:#9fb3c8;font-size:13.5px;margin-bottom:14px">La TV mostra il palco (musica e parole); da qui comandi tutto.</div>
      <button id="telecom-invia" style="width:100%;margin-bottom:12px;padding:12px;border-radius:12px;border:0;background:linear-gradient(135deg,#f59e0b,#f97316);color:#fff;font:700 15px system-ui;cursor:pointer">Invia alla TV — collegamento automatico</button>
      <div style="color:#9fb3c8;font-size:13px;margin:-4px 0 12px">La TV dev'essere aperta su PALCO (anche solo la home): riceve l'invito e si collega da sola, senza digitare niente.</div>
      <div style="display:flex;gap:8px">
        <input id="telecom-codice" inputmode="numeric" maxlength="4" placeholder="Codice TV"
          style="flex:0 0 120px;padding:11px;border-radius:12px;border:1px solid rgba(148,163,184,.5);background:rgba(255,255,255,.07);color:inherit;font:700 17px system-ui;text-align:center;letter-spacing:4px">
        <button id="telecom-collega" style="flex:1;padding:11px;border-radius:12px;border:0;background:linear-gradient(135deg,#6366f1,#8b5cf6);color:#fff;font:700 15px system-ui;cursor:pointer">Collega</button>
      </div>
      <button id="telecom-stacca" style="width:100%;margin-top:10px;padding:11px;border-radius:12px;border:1px solid rgba(148,163,184,.4);background:transparent;color:inherit;font:600 14px system-ui;cursor:pointer">Apri la TV in una finestra (secondo monitor)</button>
      <div style="margin-top:14px;font:600 13px system-ui;color:#9fb3c8;margin-bottom:8px">Le canzoni partono da:</div>
      <div style="display:flex;gap:8px">
        <button id="telecom-dove-tv" style="flex:1;padding:11px;border-radius:12px;border:1px solid rgba(148,163,184,.4);background:transparent;color:inherit;font:600 14px system-ui;cursor:pointer">La TV</button>
        <button id="telecom-dove-qui" style="flex:1;padding:11px;border-radius:12px;border:1px solid rgba(148,163,184,.4);background:transparent;color:inherit;font:600 14px system-ui;cursor:pointer">Questo dispositivo</button>
      </div>
      <button id="telecom-scollega" style="width:100%;margin-top:12px;padding:11px;border-radius:12px;border:1px solid rgba(239,68,68,.5);background:transparent;color:#fca5a5;font:600 14px system-ui;cursor:pointer">Scollega la TV</button>
      <div id="telecom-stato" style="margin-top:12px;font-size:13.5px;color:#9fb3c8"></div>
      <button id="telecom-chiudi" style="margin-top:14px;width:100%;padding:10px;border-radius:12px;border:0;background:rgba(255,255,255,.1);color:inherit;font:600 14px system-ui;cursor:pointer">Chiudi</button>`;
    document.body.appendChild(el);
    el.querySelector('#telecom-collega').onclick = () => {
      const v = el.querySelector('#telecom-codice').value;
      if (collega(v)) { aggiornaBadge(); chiudiSheet(); if (window.PALCO && PALCO.toast) PALCO.toast('📺 Collegata alla TV (codice ' + v + ')', 3200); }
      else { el.querySelector('#telecom-stato').textContent = 'Codice non valido: 4 cifre.'; }
    };
    el.querySelector('#telecom-invia').onclick = () => {
      inviaInvitoTV();
      const stEl = el.querySelector('#telecom-stato');
      if (stEl) stEl.textContent = '📺 Invito inviato: se la TV è aperta su PALCO si collega da sola.';
    };
    el.querySelector('#telecom-stacca').onclick = () => {
      window.open(location.pathname + '?tv=1', 'palco-tv', 'width=1280,height=720');
      el.querySelector('#telecom-stato').textContent = 'Finestra TV aperta: collegatevi con lo stesso codice, o trascinala sul secondo monitor.';
    };
    const segnaDove = () => {
      const d = dove();
      const b1 = el.querySelector('#telecom-dove-tv'), b2 = el.querySelector('#telecom-dove-qui');
      if (b1) b1.style.background = d === 'tv' ? 'linear-gradient(135deg,#6366f1,#8b5cf6)' : 'transparent';
      if (b2) b2.style.background = d === 'qui' ? 'linear-gradient(135deg,#6366f1,#8b5cf6)' : 'transparent';
    };
    segnaDove();
    el.querySelector('#telecom-dove-tv').onclick = () => { impostaDove('tv'); segnaDove(); };
    el.querySelector('#telecom-dove-qui').onclick = () => { impostaDove('qui'); segnaDove(); };
    el.querySelector('#telecom-scollega').onclick = () => {
      scollega();
      aggiornaBadge();
      chiudiSheet();
      if (window.PALCO && PALCO.toast) PALCO.toast('❌ TV scollegata: le canzoni partono qui.', 3200);
    };
    el.querySelector('#telecom-chiudi').onclick = chiudiSheet;
    if (window.ICONE) { try { window.ICONE.applica(); } catch (e) { /* noop */ } }
    return el;
  }
  function chiudiSheet() {
    const el = document.getElementById('telecom-sheet');
    if (el) el.remove();
  }
  function apriSheet() {
    const el = sheet();
    el.querySelector('#telecom-stato').textContent = connessa
      ? '✅ Collegata alla TV (codice ' + codice + ')' + (Date.now() - ultimoStato < 8000 ? ' · TV attiva' : '')
      : 'Inserisci il codice mostrato dalla TV.';
  }

  /* ---------- badge di stato nella app ---------- */
  function aggiornaBadge() {
    let b = document.getElementById('telecom-badge');
    if (!connessa) { if (b) b.remove(); return; }
    if (!b) {
      b = document.createElement('button');
      b.id = 'telecom-badge';
      b.style.cssText = 'position:fixed;right:12px;bottom:calc(74px + env(safe-area-inset-bottom));z-index:300;padding:9px 14px;border-radius:999px;border:1px solid rgba(99,102,241,.5);background:rgba(16,23,49,.9);color:#c7d2fe;font:700 13px system-ui;cursor:pointer;box-shadow:0 10px 30px rgba(0,0,0,.35)';
      b.onclick = apriSheet;
      document.body.appendChild(b);
    }
    b.innerHTML = (window.ICONE ? window.ICONE.svg('cast') + ' ' : '') + 'TV collegata' + (codice ? ' · ' + codice : '');
  }

  /* invito alla TV: si collega con un codice e lo ANNUNCIA (BroadcastChannel
     stesso browser + canale Supabase 'palco-tv-invito' tra dispositivi).
     La pagina PALCO aperta sulla TV riceve l'annuncio e si collega da sola:
     niente link da digitare sulla TV, niente codice da scrivere sul telefono. */
  let invitoCan = null;
  function inviaInvitoTV() {
    const C = cfg();
    const code = (codice && /^\d{4}$/.test(codice)) ? codice : String(Math.floor(1000 + Math.random() * 9000));
    collega(code);
    const payload = { codice: code, ts: Date.now() };
    inviaBus({ tipo: 'invito-tv', codice: code, ts: payload.ts });
    if (C && C.url && window.supabase && window.supabase.createClient) {
      try {
        if (!invitoCan) {
          const sb = window.supabase.createClient(C.url, C.key);
          invitoCan = sb.channel('palco-tv-invito', { config: { broadcast: { self: false } } });
          invitoCan.subscribe(st => {
            if (st === 'SUBSCRIBED' && invitoCan._pendente) {
              const p = invitoCan._pendente; invitoCan._pendente = null;
              try { invitoCan.send({ type: 'broadcast', event: 'invito', payload: p }); } catch (e) { /* noop */ }
            }
          });
        }
        invitoCan._pendente = payload;
        try { invitoCan.send({ type: 'broadcast', event: 'invito', payload }); } catch (e) { /* parte via _pendente */ }
      } catch (e) { /* noop */ }
    }
    if (window.PALCO && PALCO.toast) PALCO.toast('📺 Invito inviato alla TV (codice ' + code + '): si collega da sola', 3400);
    aggiornaBadge();
    return code;
  }

  /* stato pubblico per la app */
  function collegata() { return connessa; }
  /* questa finestra È la TV? Allora non inoltrare mai (anti-loop "in riproduzione") */
  function eTV() {
    return document.body.classList.contains('tv-mode') || /[?&](tv|TV)=1/.test(location.search);
  }
  /* dove partono le canzoni: 'tv' (default) o 'qui' (salvato) */
  function dove() { try { return localStorage.getItem('palco-suono-dove') || 'tv'; } catch (e) { return 'tv'; } }
  function impostaDove(d) {
    try { localStorage.setItem('palco-suono-dove', d); } catch (e) { /* noop */ }
    if (window.PALCO && PALCO.toast) PALCO.toast(d === 'tv' ? '📺 Le canzoni partono sulla TV' : '▶ Le canzoni partono qui', 2800);
    aggiornaBadge();
  }
  /* la regola vera: invia alla TV solo se collegata + scelta "TV" + NON sei tu la TV */
  function deveInviare() { return connessa && dove() === 'tv' && !eTV(); }

  riprendi();
  /* link con ?codice=XXXX (il QR mostrato sulla TV): collegamento automatico */
  try { const cp = new URLSearchParams(location.search).get('codice'); if (cp && /^\d{4}$/.test(cp)) collega(cp); } catch (e) { /* noop */ }
  setInterval(() => { if (connessa) aggiornaBadge(); }, 4000);

  return { collega, scollega, collegata, inviaBrano, inviaCmd, inviaRegia, apriSheet, deveInviare, impostaDove, inviaInvitoTV, eTV };
})();

window.TELECOM = TELECOM;
