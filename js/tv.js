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
  const modo = q.get('tv') === '1' ? 'tv' : (q.get('ctrl') === '1' ? 'ctrl' : null);
  if (!modo) return;

  const CANALE = 'palco-tv';
  let bus = null;
  function connetti() {
    if (bus) return;
    try { if (typeof BroadcastChannel !== 'undefined') bus = new BroadcastChannel(CANALE); } catch (e) { bus = null; }
  }
  function invia(d) { try { if (bus) bus.postMessage(d); } catch (e) { /* noop */ } }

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
      else if (d.tipo === 'hello') invia({ tipo: 'stato', s: statoTV() });
    };
    /* annuncio periodico: il telecomando sa che la TV c'è */
    setInterval(() => invia({ tipo: 'stato', s: statoTV() }), 1500);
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
    }
    invia({ tipo: 'stato', s: statoTV() });
  }

  /* ================= TELECOMANDO ================= */
  function modalitaCtrl() {
    document.body.classList.add('ctrl-mode');
    connetti();
    const rem = $('tv-remote');
    if (rem) rem.hidden = false;
    if (bus) bus.onmessage = ev => {
      const d = ev.data;
      if (!d || d.tipo !== 'stato') return;
      const s = d.s;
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
    };
    document.querySelectorAll('#tv-remote .tr-btn').forEach(b => {
      b.addEventListener('click', () => {
        const c = b.dataset.c;
        if (c === 'ui') {
          const full = document.body.classList.contains('fs') || true;
          invia({ tipo: 'comando', c: 'ui' });
          return;
        }
        invia({ tipo: 'comando', c: c });
      });
    });
    /* richiede subito lo stato */
    invia({ tipo: 'hello' });
    setInterval(() => invia({ tipo: 'hello' }), 2500);
    setTimeout(() => {
      const t = $('tr-titolo');
      if (t && t.textContent === 'In attesa della TV…') {
        t.textContent = 'Nessuna TV trovata: apri la TV con ?tv=1 sullo stesso browser.';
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
