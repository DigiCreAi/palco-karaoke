/* ============================================================
 * PALCO — icone disegnate (SVG inline) per i pulsanti.
 * Niente emoji/icone predefinite: ogni pulsante mostra un disegno.
 * ============================================================ */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);

  /* icone "piene" (fill) */
  const F = inner => '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><g fill="currentColor" stroke="none">' + inner + '</g></svg>';
  /* icone "disegnate" (stroke) */
  const L = inner => '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><g fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">' + inner + '</g></svg>';

  const ICONE = {
    play: F('<path d="M8 5.4v13.2l11-6.6z"/>'),
    pause: F('<rect x="6.8" y="5" width="3.6" height="14" rx="1.2"/><rect x="13.6" y="5" width="3.6" height="14" rx="1.2"/>'),
    stop: F('<rect x="7" y="7" width="10" height="10" rx="1.6"/>'),
    rew: F('<path d="M5.5 5.5v13"/><path d="M19 5.5v13L9.2 12z"/>'),
    fwd: F('<path d="M18.5 5.5v13"/><path d="M5 5.5v13l9.8-6.5z"/>'),
    prev: F('<rect x="4.6" y="5.5" width="2.8" height="13" rx="1.1"/><path d="M20 5.5v13L10.4 12z"/>'),
    next: F('<rect x="16.6" y="5.5" width="2.8" height="13" rx="1.1"/><path d="M4 5.5v13l9.6-6.5z"/>'),
    repeat: L('<path d="M17 2.5l3 3-3 3"/><path d="M4 11V9.2A4.2 4.2 0 0 1 8.2 5H20"/><path d="M7 21.5l-3-3 3-3"/><path d="M20 13v1.8A4.2 4.2 0 0 1 15.8 19H4"/>'),
    rec: F('<circle cx="12" cy="12" r="7"/>'),
    foto: L('<path d="M4 8.2h2.6l1.8-2.2h7.2l1.8 2.2H20v10.6H4z"/><circle cx="12" cy="13.2" r="3.1"/>'),
    mic: L('<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0"/><path d="M12 18v3.2"/><path d="M8.5 21h7"/>'),
    full: L('<path d="M4 9.2V4h5.2"/><path d="M20 9.2V4h-5.2"/><path d="M4 14.8V20h5.2"/><path d="M20 14.8V20h-5.2"/>'),
    more: F('<circle cx="5.2" cy="12" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="18.8" cy="12" r="1.9"/>'),
    close: L('<path d="M6 6l12 12M18 6L6 18"/>'),
    share: L('<path d="M12 14V3.5"/><path d="M8.2 7.2L12 3.5l3.8 3.7"/><path d="M5 13v6.5h14V13"/>'),
    luna: F('<path d="M20 14.6A8.2 8.2 0 0 1 9.4 4 8.4 8.4 0 1 0 20 14.6z"/>'),
    sole: L('<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.6M12 18.9v2.6M2.5 12h2.6M18.9 12h2.6M5 5l1.8 1.8M17.2 17.2L19 19M19 5l-1.8 1.8M6.8 17.2L5 19"/>'),
    nota: L('<path d="M9.5 18.2a3 3 0 1 1-2-2.83V5.4l10-2.2v11.5"/><circle cx="7" cy="18.2" r="2.4"/><circle cx="17" cy="15.2" r="2.4"/>'),
    coda: F('<circle cx="4.4" cy="6" r="1.5"/><circle cx="4.4" cy="12" r="1.5"/><circle cx="4.4" cy="18" r="1.5"/><path d="M9 5h11v2H9zM9 11h11v2H9zM9 17h11v2H9z"/>'),
    meta: L('<path d="M12 3.5l1.9 6.4-1.9 10.6-1.9-10.6z"/><circle cx="12" cy="3.6" r="1.5"/>'),
    vota: L('<path d="M7.5 11v8.5H4.6a1 1 0 0 1-1-1V12a1 1 0 0 1 1-1h2.9z"/><path d="M7.5 11l3.8-6.6a2.4 2.4 0 0 1 2.3 2.4v2.7h5.2a2 2 0 0 1 2 2.4l-1.1 5.8a2 2 0 0 1-2 1.6H7.5"/>'),
    salva: L('<path d="M5 4.5h10.5l3.5 3.5v11.5H5z"/><path d="M8 4.5v4h8v-4"/><path d="M8 13.5h8v6.5H8z"/>'),
    download: L('<path d="M12 4v10.5"/><path d="M8.2 10.8L12 14.6l3.8-3.8"/><path d="M5 18.8h14"/>'),
    video: L('<rect x="3" y="6.5" width="12.5" height="11" rx="2"/><path d="M15.5 10.5l5-3v9l-5-3z"/>'),
    panel: L('<path d="M4 8h9.5M18.5 8H20M4 16h3.5M12.5 16H20"/><circle cx="16" cy="8" r="2"/><circle cx="10" cy="16" r="2"/>'),
    libro: L('<path d="M4.5 5.2A2 2 0 0 1 6.5 3.2H19.5v15.3H6.7a2.2 2.2 0 0 0-2.2 2.2z"/><path d="M4.5 18.4a2.2 2.2 0 0 1 2.2-2.1h12.8"/>'),
    star: F('<path d="M12 3.2l2.7 5.5 6 .9-4.3 4.2 1 6-5.4-2.9-5.4 2.9 1-6L3.3 9.6l6-.9z"/>'),
    back: L('<path d="M14.5 5.5L8 12l6.5 6.5"/>'),
    info: L('<circle cx="12" cy="12" r="8.6"/><path d="M12 11v5"/><circle cx="12" cy="8" r="1"/>'),
    cerca: L('<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>'),
    su: L('<circle cx="12" cy="12" r="9"/><path d="M12 16V8"/><path d="M8.5 11.5L12 8l3.5 3.5"/>'),
    giu: L('<circle cx="12" cy="12" r="9"/><path d="M12 8v8"/><path d="M8.5 12.5L12 16l3.5-3.5"/>'),
    cestino: L('<path d="M4.5 6.5h15"/><path d="M9 6.5V4.5h6v2"/><path d="M6.5 6.5l1 13h9l1-13"/><path d="M10 10v6M14 10v6"/>'),
    mondo: L('<circle cx="12" cy="12" r="8.6"/><path d="M3.4 12h17.2"/><path d="M12 3.4c2.6 2.4 3.9 5.3 3.9 8.6s-1.3 6.2-3.9 8.6c-2.6-2.4-3.9-5.3-3.9-8.6S9.4 5.8 12 3.4z"/>'),
    scintilla: F('<path d="M12 2.5l1.9 5.6 5.6 1.9-5.6 1.9L12 17.5l-1.9-5.6-5.6-1.9 5.6-1.9z"/><path d="M18.5 15.5l.9 2.6 2.6.9-2.6.9-.9 2.6-.9-2.6-2.6-.9 2.6-.9z"/>'),
    mano: L('<path d="M8 12V5.8a1.6 1.6 0 0 1 3.2 0V11"/><path d="M11.2 11V4.6a1.6 1.6 0 0 1 3.2 0V11"/><path d="M14.4 11.2V6.4a1.6 1.6 0 0 1 3.2 0V14a6 6 0 0 1-6 6h-1.2a6 6 0 0 1-4.8-2.4l-2.6-3.5a1.6 1.6 0 0 1 2.4-2.1L8 13.4"/>'),
    annulla: L('<path d="M9 5L4.5 9.5 9 14"/><path d="M4.5 9.5H15a5 5 0 0 1 0 10h-3"/>'),
    refresh: L('<path d="M20 12a8 8 0 1 1-2.4-5.7"/><path d="M20 4v4h-4"/>'),
    musica: L('<path d="M9 18.2a3 3 0 1 1-2-2.83V5.4l10-2.2v11.5"/><circle cx="7" cy="18.2" r="2.4"/><circle cx="17" cy="15.2" r="2.4"/>'),
    testo: L('<path d="M5 6h14M5 10.5h14M5 15h9"/>'),
    bersaglio: L('<circle cx="12" cy="12" r="8.4"/><circle cx="12" cy="12" r="4.6"/><circle cx="12" cy="12" r="1.2"/>'),
    ingranaggio: L('<circle cx="12" cy="12" r="3.2"/><path d="M12 2.8v3M12 18.2v3M2.8 12h3M18.2 12h3M5.5 5.5l2.1 2.1M16.4 16.4l2.1 2.1M18.5 5.5l-2.1 2.1M7.6 16.4l-2.1 2.1"/>'),
    cast: L('<rect x="2.6" y="5" width="18.8" height="12.5" rx="2"/><path d="M9 19.6h6"/><path d="M6.2 12.8a5.2 5.2 0 0 1 11.6 0"/><path d="M8.8 15a2.4 2.4 0 0 1 6.4 0"/><circle cx="12" cy="17.2" r="1.1"/>'),
  };

  /* pulsanti che mostrano SOLO l'icona */
  const PURO = {
    'btn-play': 'play',
    'btn-stop': 'stop',
    'btn-rew': 'rew',
    'btn-verse-prev': 'prev',
    'btn-verse-next': 'next',
    'btn-repeat-verse': 'repeat',
    'btn-more': 'more',
    'btn-full': 'full',
    'btn-panel': 'panel',
    'btn-panel-close': 'close',
    'btn-close': 'close',
    'btn-vote-up': 'su',
    'btn-vote-down': 'giu',
    'btn-catalog-refresh': 'refresh',
    'btn-cast': 'cast',
    'sync-tap-btn': 'mano',
  };

  /* pulsanti con icona + testo: il testo viene ridisegnato accanto all'icona */
  const MISTO = {
    'btn-rec': 'rec',
    'btn-rec2': 'rec',
    'btn-photo': 'foto',
    'btn-photo2': 'foto',
    'btn-mic': 'mic',
    'btn-mic-home': 'mic',
    'btn-rec-audio': 'mic',
    'btn-open-video': 'video',
    'btn-camera': 'video',
    'btn-download-lrc': 'download',
    'btn-download-kar': 'download',
    'btn-metronomo': 'meta',
    'btn-guida': 'nota',
    'btn-open-serata': 'nota',
    'btn-catalog-serata': 'nota',
    'btn-serata-start': 'play',
    'btn-serata-clear': 'close',
    'btn-serata-close': 'close',
    'btn-open-catalog': 'libro',
    'btn-demo': 'play',
    'btn-vota': 'vota',
    'btn-retry': 'repeat',
    'btn-next-song': 'next',
    'btn-save-class': 'salva',
    'btn-share-video': 'share',
    'btn-tolibrary': 'libro',
    'btn-back': 'back',
    'btn-catalog-back': 'back',
    'btn-sync-back': 'back',
    'btn-theme': 'luna',
    'btn-theme2': 'luna',
    'sh-rec': 'rec',
    'sh-photo': 'foto',
    'sh-mic': 'mic',
    'sh-cast': 'cast',
    'sh-full': 'full',
    'sh-share': 'share',
    'sh-voice': 'mic',
    'sh-serata': 'nota',
    'sh-verse': 'repeat',
    'sh-theme': 'luna',
    'sh-close': 'close',
    'btn-update-app': 'refresh',
    'btn-open-sync': 'nota',
    'btn-pick-audio': 'musica',
    'btn-pick-lyrics': 'testo',
    'btn-pick-pitch': 'bersaglio',
    'btn-clear-video': 'close',
    'btn-vota': 'vota',
    'sync-pick-audio': 'musica',
    'sync-fetch': 'mondo',
    'sync-auto': 'scintilla',
    'sync-tap-start': 'mano',
    'sync-tap-undo': 'annulla',
    'sync-download': 'download',
    'sync-download-kar': 'download',
    'btn-serata-clear': 'cestino',
    'btn-serata-close': 'close',
    'btn-tolibrary': 'libro',
    'btn-demo': 'play',
  };

  /* toglie l'eventuale emoji iniziale dal testo di un pulsante */
  const EMOJI = /^[\s\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{2190}-\u{21FF}\u{2300}-\u{23FF}\u{FE0F}\u{200D}]+/u;
  const testoPulito = el => (el.textContent || '').trim().replace(EMOJI, '').trim();

  function svg(nome) { return ICONE[nome] || ''; }
  function puro(id, nome) {
    const el = $(id);
    if (!el || !ICONE[nome]) return;
    el.innerHTML = ICONE[nome];
    el.classList.add('ico');
  }
  function misto(id, nome, testo) {
    const el = $(id);
    if (!el || !ICONE[nome]) return;
    const t = (testo != null ? String(testo) : testoPulito(el)) || '';
    el.innerHTML = ICONE[nome] + (t ? '<span class="lbl">' + t.replace(/[<>&]/g, '') + '</span>' : '');
    el.classList.add('ico');
  }

  /* pulsanti con testo + HTML interno (es. contatori): icona davanti */
  const PREFIX = { 'btn-coda': 'coda', 'btn-coda-2': 'coda' };
  function prefix(id, nome) {
    const el = $(id);
    if (!el || !ICONE[nome]) return;
    const wrap = document.createElement('span');
    wrap.innerHTML = ICONE[nome];
    const svg = wrap.firstChild;
    if (!svg) return;
    el.insertBefore(svg, el.firstChild);
    el.classList.add('ico');
    for (const n of el.childNodes) {
      if (n.nodeType === 3 && n.nodeValue && n.nodeValue.trim()) {
        n.nodeValue = n.nodeValue.replace(EMOJI, '');
        break;
      }
    }
  }

  /* ultima passata: toglie ogni emoji rimasta nei pulsanti */
  function pulisciTutti() {
    const sel = '.btn, .quickbtn, .cbtn, .sheet-item, .panel-close, .theme-toggle';
    document.querySelectorAll(sel).forEach(el => {
      if (el.querySelector('svg')) return;
      const t = el.textContent || '';
      if (EMOJI.test(t)) {
        el.textContent = t.replace(EMOJI, '').replace(/\s{2,}/g, ' ').trim();
      }
    });
  }

  function applica() {
    for (const id in PURO) puro(id, PURO[id]);
    for (const id in MISTO) misto(id, MISTO[id]);
    for (const id in PREFIX) prefix(id, PREFIX[id]);
    pulisciTutti();
  }

  window.ICONE = { svg, puro, misto, applica, ICONE };

  if (document.body) applica();
  else if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', applica);
  else applica();
})();
