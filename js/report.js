/* ============================================================
 * PALCO — Voti emoji live + Report automatico della performance
 *
 * Durante il brano: barra emoji discreta (😍 🔥 👏 ⭐) — chi ascolta
 * (o il cantante stesso) tocca un'emoji e vola sul palco.
 * A fine brano: pannello «La tua performance» con
 *   - Intonazione % (note giuste / tempo in nota)
 *   - Costanza (combo massima)
 *   - Emoji ricevute
 *   - Voto a stelle del pubblico (1–5) e voto automatico
 * ============================================================ */
(function () {
  'use strict';

  let attivo = false;
  let emoji = { '😍': 0, '🔥': 0, '👏': 0, '⭐': 0 };
  let votiPubblico = [];   // stelle 1-5

  function $(id) { return document.getElementById(id); }

  function inizia() {
    attivo = true;
    emoji = { '😍': 0, '🔥': 0, '👏': 0, '⭐': 0, '💩': 0 };
    votiPubblico = [];
    const bar = $('emoji-bar');
    if (bar) bar.hidden = false;
    aggiornaBar();
  }

  function ferma() {
    attivo = false;
    const bar = $('emoji-bar');
    if (bar) bar.hidden = true;
  }

  function aggiornaBar() {
    const c = $('emoji-cont');
    if (c) c.textContent = Object.entries(emoji).map(([k, v]) => v ? k + v : '').join(' ');
  }

  /* emoji premuta: animazione che vola sul palco + contatore */
  function manda(c) {
    if (!attivo) return;
    if (!(c in emoji)) return;
    emoji[c]++;
    aggiornaBar();
    const volo = document.createElement('div');
    volo.className = 'emoji-volo';
    volo.textContent = c;
    volo.style.left = (20 + Math.random() * 60) + '%';
    document.body.appendChild(volo);
    setTimeout(() => volo.remove(), 1800);
  }

  /* ---- report a fine brano ---- */
  function finisci(score) {
    attivo = false;
    const bar = $('emoji-bar');
    if (bar) bar.hidden = true;
    const sc = score || {};
    const sung = sc.sungTime || 0;
    const hit = sc.hitTime || 0;
    const inton = sung > 0.3 ? Math.round(100 * hit / sung) : 0;
    const combo = sc.maxCombo || 0;
    const note = sc.perNote || [];
    let noteGiuste = 0, noteTot = 0;
    for (const n of note) { noteGiuste += n.hit > 0 ? 1 : 0; noteTot++; }
    const copertura = noteTot ? Math.round(100 * noteGiuste / noteTot) : 0;
    /* il pubblico vota: ogni emoji +1, 💩 è il voto negativo (-2) */
    const totEmoji = (emoji['😍'] + emoji['🔥'] + emoji['👏'] + emoji['⭐']) - 2 * emoji['💩'];

    /* voto automatico a stelle (media pesata) */
    const base = inton * 0.6 + copertura * 0.3 + Math.min(100, combo * 2) * 0.1;
    const stelle = base >= 85 ? 5 : base >= 70 ? 4 : base >= 55 ? 3 : base >= 35 ? 2 : 1;
    const frase = ['Prova ancora, la prossima volta va meglio! 💪', 'Buono! 👍', 'Molto bene! 🎤', 'Ottimo! 🔥', 'Spettacolare! 🌟'][stelle - 1];

    const m = $('modal-report');
    if (!m) return;
    $('rep-inton').textContent = inton + '%';
    $('rep-copertura').textContent = copertura + '%';
    $('rep-combo').textContent = combo;
    $('rep-emoji').textContent = totEmoji ? Object.entries(emoji).map(([k, v]) => v ? k + v : '').join(' ') : '—';
    $('rep-stelle').innerHTML = '★★★★★'.slice(0, stelle) + '<span style="opacity:.25">' + '★★★★★'.slice(stelle) + '</span>';
    $('rep-frase').textContent = frase;
    /* voto del pubblico: azzera e mostra le stelle da toccare */
    const vp = $('rep-voto-pubblico');
    if (vp) vp.innerHTML = '';
    for (let i = 1; i <= 5; i++) {
      const b = document.createElement('button');
      b.className = 'stella-btn';
      b.innerHTML = (window.ICONE ? window.ICONE.svg('star') : '★');
      b.style.cssText = 'font-size:1.8rem;background:none;border:none;cursor:pointer;color:#E8A33D;padding:2px 6px';
      b.addEventListener('click', () => {
        votiPubblico.push(i);
        [...vp.children].forEach((el, k) => el.style.opacity = k < i ? '1' : '.25');
        $('rep-msg').textContent = 'Grazie per il voto: ' + i + ' stelle!';
      });
      vp.appendChild(b);
    }
    $('rep-msg').textContent = 'Vota anche tu la performance:';
    m.classList.add('show');
    /* il presentatore commenta la performance */
    if (window.PRESENTATORE) {
      const nome = (window.PALCO && PALCO.playerState && PALCO.playerState().titolo) || 'il nostro campione';
      window.PRESENTATORE.commenta({ nome, punti: inton, n: stelle });
    }

    /* salva la performance (localStorage + account se presente) */
    try {
      const storico = JSON.parse(localStorage.getItem('palco_performance') || '[]');
      storico.unshift({
        data: Date.now(), titolo: (window.PALCO && PALCO.playerState && PALCO.playerState().titolo) || '',
        inton, copertura, combo, stelle, emoji: { ...emoji }
      });
      localStorage.setItem('palco_performance', JSON.stringify(storico.slice(0, 50)));
    } catch (e) { /* noop */ }
  }

  /* ---- barra emoji trascinabile: la si sposta dove si vuole ---- */
  let bloccaClickEmoji = false;
  function rendiTrascinabile(bar) {
    let dragging = false, mossa = false, sx = 0, sy = 0, ox = 0, oy = 0;
    bar.addEventListener('pointerdown', (e) => {
      if (e.button && e.button !== 0) return;
      dragging = true; mossa = false;
      sx = e.clientX; sy = e.clientY;
      const r = bar.getBoundingClientRect();
      ox = r.left; oy = r.top;
    });
    window.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const dx = e.clientX - sx, dy = e.clientY - sy;
      if (!mossa && Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
      mossa = true;
      bar.classList.add('dragging');
      const x = Math.max(2, Math.min(window.innerWidth - bar.offsetWidth - 2, ox + dx));
      const y = Math.max(2, Math.min(window.innerHeight - bar.offsetHeight - 2, oy + dy));
      bar.style.left = x + 'px';
      bar.style.top = y + 'px';
      bar.style.right = 'auto';
      bar.style.bottom = 'auto';
      bar.style.transform = 'none';
    });
    const fine = () => {
      if (!dragging) return;
      dragging = false;
      bar.classList.remove('dragging');
      if (mossa) {
        bloccaClickEmoji = true;
        setTimeout(() => { bloccaClickEmoji = false; }, 120);
        try {
          const r = bar.getBoundingClientRect();
          localStorage.setItem('palco-emoji-pos', JSON.stringify({ x: r.left, y: r.top }));
        } catch (e) { /* noop */ }
      }
    };
    window.addEventListener('pointerup', fine);
    window.addEventListener('pointercancel', fine);
    /* ripristina la posizione scelta dall'utente */
    try {
      const pos = JSON.parse(localStorage.getItem('palco-emoji-pos') || 'null');
      if (pos && typeof pos.x === 'number' && typeof pos.y === 'number') {
        bar.style.left = pos.x + 'px';
        bar.style.top = pos.y + 'px';
        bar.style.right = 'auto';
        bar.style.bottom = 'auto';
        bar.style.transform = 'none';
      }
    } catch (e) { /* noop */ }
  }

  /* ---- bind UI ---- */
  function bind() {
    const bar = $('emoji-bar');
    if (bar) {
      bar.querySelectorAll('.emoji-btn').forEach(b => {
        b.addEventListener('click', () => { if (bloccaClickEmoji) return; manda(b.dataset.e); });
      });
      rendiTrascinabile(bar);
    }
    const chiudi = $('rep-chiudi');
    if (chiudi) chiudi.addEventListener('click', () => $('modal-report').classList.remove('show'));
  }

  /* la barra emoji si nasconde a schermo intero (le votazioni arrivano
     dagli altri dispositivi, non da chi trasmette la canzone) */
  document.addEventListener('fullscreenchange', () => {
    document.body.classList.toggle('in-fullscreen', !!document.fullscreenElement);
  });

  window.REPORT = { inizia, ferma, finisci, manda };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();
})();
