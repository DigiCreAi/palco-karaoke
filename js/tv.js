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
  if (!modo) return;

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
      can.subscribe();
      return can;
    } catch (e) { can = null; return null; }
  }
  function inviaCan(ev, payload) {
    if (can) { try { can.send({ type: 'broadcast', event: ev, payload: payload || {} }); } catch (e) { /* noop */ } }
  }

  function statoTV() {
    const P = window.PALCO;
    if (!P || !P.playerState) return null;
    return P.playerState();
  }

  /* ================= TV ================= */
  function modalitaTV() {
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
      else if (d.tipo === 'brano') riceviBrano(d.p);
      else if (d.tipo === 'hello') invia({ tipo: 'stato', s: statoTV() });
    };
    /* annuncio periodico: il telecomando sa che la TV c'è */
    setInterval(() => { invia({ tipo: 'stato', s: statoTV() }); inviaCan('stato', { s: statoTV() }); }, 1500);
    /* telecomando via internet: il codice si mostra SEMPRE (v71),
       anche se la libreria Supabase non è ancora arrivata: prima il badge
       compariva solo se il canale si apriva subito, e su TV lente non
       appariva proprio. */
    const badge = document.createElement('div');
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
    ov.innerHTML = '<div style="font-size:20px;letter-spacing:2px;text-transform:uppercase;color:#a5b4fc">Telecomando</div>'
      + '<div style="font-size:15px;color:#9fb3c8;margin:12px 0 6px">Sul telefono, apri il telecomando e digita questo codice:</div>'
      + '<div style="font-size:clamp(56px,12vw,110px);font-weight:800;letter-spacing:14px;color:#fbbf24">' + codiceTV() + '</div>'
      + '<div style="font-size:15px;color:#9fb3c8;margin-top:14px">scompare tra <span id="tv-ov-sec">25</span> secondi · resta in basso a destra</div>';
    document.body.appendChild(ov);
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
    /* i brani inviati dalla regia arrivano dall'esterno: li ascolto qui */
    const canBrano = apriCanale(null, null, null);
    if (canBrano) canBrano.on('broadcast', { event: 'brano' }, e => { if (e && e.payload) riceviBrano(e.payload); });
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

  function esegui(c) {
    try { if (window.__tvChiudiOverlay) window.__tvChiudiOverlay(); } catch (e) { /* noop */ }
    const P = window.PALCO;
    if (!P) return;
    const S = P.S;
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
  function riceviBrano(p) {
    if (!p || !p.dati) return;
    try {
      const P = window.PALCO;
      const bin = atob(p.dati);
      const buf = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
      const file = new File([buf], p.nome || 'brano.mid', { type: 'audio/midi' });
      if (P && P.caricaMidi) {
        if (window.PRESENTATORE && PRESENTATORE.presenta && p.titolo) PRESENTATORE.presenta(p.titolo, p.artista || '');
        P.caricaMidi(file);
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
    /* ===== CONSOLE DI REGIA (v73): tutto comandabile mentre la TV canta ===== */
    const regia = document.createElement('div');
    regia.id = 'tr-regia';
    regia.style.cssText = 'margin-top:16px;display:flex;flex-direction:column;gap:14px;';
    regia.innerHTML = `
      <div>
        <div style="font:700 13px system-ui;letter-spacing:1px;text-transform:uppercase;color:#9fb3c8;margin-bottom:7px"> Brani da mandare alla TV</div>
        <div style="display:flex;gap:8px">
          <select id="tr-brano" style="flex:1;padding:10px;border-radius:12px;border:1px solid rgba(148,163,184,.5);background:rgba(255,255,255,.06);color:inherit;font:600 14px system-ui"></select>
          <button class="tr-btn" id="tr-manda-brano" style="flex:0 0 auto;padding:10px 14px">▶ TV</button>
        </div>
        <button class="tr-btn" id="tr-manda-file" style="margin-top:8px;width:100%">📁 Manda un file .mid/.kar</button>
        <input type="file" id="tr-file-input" accept=".mid,.kar" hidden>
      </div>
      <div>
        <div style="font:700 13px system-ui;letter-spacing:1px;text-transform:uppercase;color:#9fb3c8;margin-bottom:7px"> Show e sfide</div>
        <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px">
          <button class="tr-btn" data-c="gara">🏆 Gioca</button>
          <button class="tr-btn" data-c="serata"> Serata</button>
          <button class="tr-btn" data-c="canta">🎤 Canta</button>
          <button class="tr-btn" data-c="cat"> Catalogo</button>
          <button class="tr-btn" data-c="duetto">👥 Duetto</button>
          <button class="tr-btn" data-c="menu">☰ Menu</button>
        </div>
      </div>
      <div>
        <div style="font:700 13px system-ui;letter-spacing:1px;text-transform:uppercase;color:#9fb3c8;margin-bottom:7px"> Registrazioni e palco</div>
        <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px">
          <button class="tr-btn" data-c="rec">⏺ Registra</button>
          <button class="tr-btn" data-c="mic">🎙 Microfono</button>
          <button class="tr-btn" data-c="foto">📸 Foto</button>
          <button class="tr-btn" data-c="tema">🎨 Tema</button>
          <button class="tr-btn" data-c="home">🏠 Home</button>
          <button class="tr-btn" data-c="ferma">⏹ Ferma tutto</button>
        </div>
      </div>
      <div>
        <div style="font:700 13px system-ui;letter-spacing:1px;text-transform:uppercase;color:#9fb3c8;margin-bottom:7px">😊 Reazioni e presentatore</div>
        <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px">
          <button class="tr-btn" data-c="emoji:👏">👏</button>
          <button class="tr-btn" data-c="emoji:🔥">🔥</button>
          <button class="tr-btn" data-c="emoji:😂">😂</button>
          <button class="tr-btn" data-c="emoji:❤️">❤️</button>
        </div>
        <div style="display:flex;gap:8px;margin-top:8px">
          <input id="tr-presenta" placeholder="Il presentatore dice…" style="flex:1;padding:10px;border-radius:12px;border:1px solid rgba(148,163,184,.5);background:rgba(255,255,255,.06);color:inherit;font:600 14px system-ui">
          <button class="tr-btn" id="tr-dici" style="flex:0 0 auto;padding:10px 14px">📣</button>
          <button class="tr-btn" data-c="zitta" style="flex:0 0 auto;padding:10px 14px">🤫</button>
        </div>
      </div>`;
    rem.appendChild(regia);

    /* elenco brani del dispositivo regia (IndexedDB "palco-basi-mie") */
    const selBrano = document.getElementById('tr-brano');
    const caricaBraniRegia = () => {
      try {
        const q2 = indexedDB.open('palco-basi-mie', 1);
        q2.onsuccess = () => {
          const g = q2.result.transaction('basi').objectStore('basi').getAll();
          g.onsuccess = () => {
            const rec = g.result || [];
            selBrano.innerHTML = rec.length
              ? rec.map(r => '<option value="' + r.slug + '">' + String(r.nome || r.slug).replace(/[<>&]/g, '') + '</option>').join('')
              : '<option value="">(nessuna base: usane una dalla libreria)</option>';
            selBrano._rec = rec;
          };
        };
      } catch (e) { /* IndexedDB non disponibile */ }
    };
    caricaBraniRegia();

    const inviaFile = (file) => {
      if (!file) return;
      if (!/\.(mid|kar)$/i.test(file.name)) { const t2 = $('tr-titolo'); if (t2) t2.textContent = 'Solo file .mid o .kar'; return; }
      const r = new FileReader();
      r.onload = () => {
        const dati = btoa(String.fromCharCode.apply(null, new Uint8Array(r.result)));
        const payload = { nome: file.name, titolo: file.name.replace(/\.(mid|kar)$/i, ''), artista: '', dati };
        invia({ tipo: 'brano', p: payload });
        inviaCan('brano', payload);
        const t2 = $('tr-titolo');
        if (t2) t2.textContent = 'Inviato alla TV: ' + file.name;
      };
      r.readAsArrayBuffer(file);
    };
    const btnManda = document.getElementById('tr-manda-brano');
    if (btnManda) btnManda.addEventListener('click', () => {
      const rec = selBrano._rec || [];
      const voce = rec.find(x => x.slug === selBrano.value);
      if (!voce || !voce.blob) { const t2 = $('tr-titolo'); if (t2) t2.textContent = 'Scegli un brano dalla lista.'; return; }
      inviaFile(new File([voce.blob], voce.nome || (voce.slug + '.mid')));
    });
    const btnFile = document.getElementById('tr-manda-file');
    const inFile = document.getElementById('tr-file-input');
    if (btnFile && inFile) {
      btnFile.addEventListener('click', () => inFile.click());
      inFile.addEventListener('change', () => { inviaFile(inFile.files && inFile.files[0]); inFile.value = ''; });
    }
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
      else modalitaCtrl();
    } catch (e) { console.error(e); }
  }
  if (document.body) avvia();
  else if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', avvia);
  else avvia();
})();
