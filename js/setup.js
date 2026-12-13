/* ============================================================
 * PALCO — pagina «Prepara la serata».
 * Si apre dal pulsante Gioca: si sceglie la modalità, il catalogo
 * della serata e chi canta. «Avvia» applica tutto e porta al
 * catalogo (o fa partire subito il brano scelto).
 * ============================================================ */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);

  const MODE = {
    normale: { n: 'Normale', hint: 'Si canta liberamente, senza punteggio: niente giudici né classifica.' },
    tutti: { n: 'Tutti contro tutti', hint: 'Ogni cantante è in classifica. Tutti votano con cuore, fuoco, yes o pollice giù.' },
    duello: { n: '1 contro 1', hint: 'Due cantanti si sfidano. Tutti votano: i punti vanno a uno dei due.' },
    squadre: { n: 'A squadre', hint: 'Più squadre (da 2 a 10 giocatori). Tutti votano: i punti vanno alla squadra scelta.' },
  };

  const S = {
    mode: 'normale',
    fonte: 'tutti',
    q: '',
    a: '', b: '',
    nSquadre: 2,
    perSquadra: 4,
    nCantanti: 4,
    nomi: [],
  };

  function salvaNomi() {
    const arr = [];
    document.querySelectorAll('.setup-cant').forEach(inp => { if (inp.value.trim()) arr[+inp.dataset.i] = inp.value.trim(); });
    S.nomi = arr;
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  }
  function toast(m, ms) {
    const api = window.PALCO;
    if (api && api.toast) { api.toast(m, ms); return; }
    const t = $('toast');
    if (t) { t.textContent = m; t.classList.add('show'); }
  }

  /* ---------------- chi canta ---------------- */
  function nomiSquadre() {
    const lettere = 'ABCDEFGH';
    const n = Math.max(2, Math.min(8, S.nSquadre | 0));
    const arr = [];
    for (let i = 0; i < n; i++) {
      const inp = document.querySelector('.setup-sq[data-i="' + i + '"]');
      const nome = inp && inp.value.trim() ? inp.value.trim() : ('Squadra ' + lettere[i]);
      arr.push(nome);
    }
    return arr;
  }
  function cantanti() {
    if (S.mode === 'duello') {
      const a = (S.a || '').trim() || 'Cantante A';
      const b = (S.b || '').trim() || 'Cantante B';
      return [a, b];
    }
    if (S.mode === 'tutti') {
      const n = Math.max(2, Math.min(20, S.nCantanti | 0));
      const arr = [];
      for (let i = 0; i < n; i++) {
        const inp = document.querySelector('.setup-cant[data-i="' + i + '"]');
        const nome = inp && inp.value.trim() ? inp.value.trim() : (S.nomi && S.nomi[i]) || '';
        arr.push(nome || ('Cantante ' + (i + 1)));
      }
      return arr;
    }
    if (S.mode === 'squadre') return nomiSquadre();
    return [];
  }

  function renderPersone() {
    const box = $('setup-persone');
    if (!box) return;
    if (S.mode === 'duello') {
      box.innerHTML =
        '<label class="slider-label" for="setup-a">Canta il primo</label>' +
        '<input id="setup-a" class="text-input" value="' + esc(S.a) + '" placeholder="Nome del cantante A" autocomplete="off">' +
        '<label class="slider-label" for="setup-b">Canta il secondo</label>' +
        '<input id="setup-b" class="text-input" value="' + esc(S.b) + '" placeholder="Nome del cantante B" autocomplete="off">' +
        '<p class="hint">In duetto le righe si alternano; i ritornelli si cantano insieme (parole blu e rosa).</p>';
      $('setup-a').oninput = e => { S.a = e.target.value; };
      $('setup-b').oninput = e => { S.b = e.target.value; };
    } else if (S.mode === 'squadre') {
      let rows = '';
      const lettere = 'ABCDEFGH';
      for (let i = 0; i < S.nSquadre; i++) {
        rows += '<div class="row-flex"><b>' + lettere[i] + '</b>' +
                '<input class="text-input setup-sq" data-i="' + i + '" value="Squadra ' + lettere[i] + '" autocomplete="off"></div>';
      }
      box.innerHTML =
        '<label class="slider-label">Quante squadre (2–8)</label>' +
        '<div class="row-flex"><button class="btn small" id="sq-meno">−</button><b id="sq-n">' + S.nSquadre + '</b>' +
        '<button class="btn small" id="sq-piu">+</button></div>' +
        '<label class="slider-label">Giocatori per squadra (2–10)</label>' +
        '<div class="row-flex"><button class="btn small" id="pl-meno">−</button><b id="pl-n">' + S.perSquadra + '</b>' +
        '<button class="btn small" id="pl-piu">+</button></div>' +
        '<p class="hint">Con 2–3 giocatori per squadra la sfida resta veloce; con 10 diventa un vero varietà.</p>' + rows;
      $('sq-meno').onclick = () => { S.nSquadre = Math.max(2, S.nSquadre - 1); nomiSquadre(); renderPersone(); };
      $('sq-piu').onclick = () => { S.nSquadre = Math.min(8, S.nSquadre + 1); renderPersone(); };
      $('pl-meno').onclick = () => { S.perSquadra = Math.max(2, S.perSquadra - 1); renderPersone(); };
      $('pl-piu').onclick = () => { S.perSquadra = Math.min(10, S.perSquadra + 1); renderPersone(); };
      box.querySelectorAll('.setup-sq').forEach(inp => {
        inp.oninput = () => { const l = inp.parentElement.querySelector('b'); if (l) l.textContent = inp.value.trim().slice(0, 1).toUpperCase() || l.textContent; };
      });
    } else if (S.mode === 'tutti') {
      let rows = '';
      const nomi = S.nomi || [];
      for (let i = 0; i < S.nCantanti; i++) {
        rows += '<input class="text-input setup-cant" data-i="' + i + '" value="' + esc(nomi[i] || '') +
                '" placeholder="Cantante ' + (i + 1) + '" autocomplete="off">';
      }
      box.innerHTML =
        '<label class="slider-label">Quanti cantanti (2–20)</label>' +
        '<div class="row-flex"><button class="btn small" id="pl-meno">−</button><b id="pl-n">' + S.nCantanti + '</b>' +
        '<button class="btn small" id="pl-piu">+</button></div>' +
        '<label class="slider-label">Chi canta</label>' + rows +
        '<p class="hint">Ogni cantante compare in classifica e tutti possono votare.</p>';
      $('pl-meno').onclick = () => { S.nCantanti = Math.max(2, S.nCantanti - 1); salvaNomi(); renderPersone(); };
      $('pl-piu').onclick = () => { S.nCantanti = Math.min(20, S.nCantanti + 1); salvaNomi(); renderPersone(); };
      box.querySelectorAll('.setup-cant').forEach(inp => { inp.oninput = () => salvaNomi(); });
    } else {
      box.innerHTML = '<p class="hint">Nessun punteggio: si canta liberamente, senza giudici.</p>';
    }
  }

  /* ---------------- catalogo ---------------- */
  function brani() {
    const api = window.PALCO;
    const items = (api && api.S && api.S.catalog && api.S.catalog.items) || [];
    let lista;
    if (S.fonte === 'serata') {
      const coda = (window.EXTRA && window.EXTRA.SERATA && window.EXTRA.SERATA.coda) || [];
      lista = coda.map((s, i) => ({ slug: 'coda-' + i, t: s.title || 'Brano', a: s.artist || '', coda: true, _song: s }));
    } else if (S.fonte === 'recent') {
      lista = items.slice(0, 40).map(x => ({ slug: x.slug, t: x.t, a: x.a || '' }));
    } else {
      lista = items.map(x => ({ slug: x.slug, t: x.t, a: x.a || '' }));
    }
    const q = S.q.trim().toLowerCase();
    if (q) lista = lista.filter(x => (x.t + ' ' + x.a).toLowerCase().indexOf(q) >= 0);
    return lista.slice(0, 60);
  }

  function renderBrani() {
    const box = $('setup-brani');
    if (!box) return;
    const lista = brani();
    if (!lista.length) {
      box.innerHTML = '<div class="setup-vuoto">Nessun brano qui. Apri «Serata / coda» e aggiungi i brani, oppure cerca un titolo.</div>';
      return;
    }
    box.innerHTML = '';
    lista.forEach(it => {
      const row = document.createElement('div');
      row.className = 'setup-item';
      const t = document.createElement('span');
      t.className = 't';
      t.innerHTML = esc(it.t) + (it.a ? '<small>' + esc(it.a) + '</small>' : '');
      const bPlay = document.createElement('button');
      bPlay.className = 'btn small';
      bPlay.textContent = '▶';
      bPlay.title = 'Cantalo subito';
      bPlay.onclick = () => avviaBrano(it);
      const bCoda = document.createElement('button');
      bCoda.className = 'btn small ghost';
      bCoda.textContent = '+ Coda';
      bCoda.title = 'Metti in coda';
      bCoda.onclick = () => {
        if (window.EXTRA && window.EXTRA.addToCoda) {
          window.EXTRA.addToCoda(it.coda ? it._song : { title: it.t, artist: it.a });
          toast('In coda: ' + it.t, 1800);
        }
      };
      row.appendChild(t); row.appendChild(bPlay); row.appendChild(bCoda);
      box.appendChild(row);
    });
  }

  function avviaBrano(it) {
    const api = window.PALCO;
    if (!api) return;
    if (it.coda) { if (api.avviaDaCoda) api.avviaDaCoda(it._song); return; }
    if (api.avviaDalCatalogo) api.avviaDalCatalogo({ slug: it.slug, t: it.t, a: it.a });
  }

  /* ---------------- applica ---------------- */
  function applica() {
    const nav = window.PALCO_NAV;
    const api = window.PALCO;
    const mode = S.mode;
    if (nav && nav.impostaSfida) {
      nav.impostaSfida(mode, cantanti());
    } else if (nav && nav['SFIDA']) {
      nav['SFIDA'].set(mode);
      nav['SFIDA'].cantanti = cantanti();
    }
    if (nav && nav['SFIDA']) nav['SFIDA'].perSquadra = S.perSquadra;
    if (nav && nav.impostaGara) nav.impostaGara(mode !== 'normale');
    if (mode === 'duello') {
      const c = $('ctl-duetto');
      if (c) { c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); }
    }
    if (window.EXTRA && window.EXTRA.GARA && window.EXTRA.GARA.renderNomi) window.EXTRA.GARA.renderNomi();
    toast('Modalità: ' + (MODE[mode] ? MODE[mode].n : mode), 2000);
    if (api && api.showScreen) api.showScreen('catalog');
  }

  /* ---------------- apertura ---------------- */
  function apriSetup(mode) {
    if (mode && MODE[mode]) S.mode = mode;
    const api = window.PALCO;
    if (api && api.showScreen) api.showScreen('setup');
    renderModalita();
    renderPersone();
    renderBrani();
    aggiornaSub();
    /* il catalogo si carica al volo: la lista appearance solo dopo */
    if (api && api.loadCatalog && !(api.S && api.S.catalog && api.S.catalog.loaded)) {
      api.loadCatalog().then(() => renderBrani()).catch(() => {});
    }
  }

  function aggiornaSub() {
    const sub = $('setup-sub');
    if (sub) sub.textContent = (MODE[S.mode] ? MODE[S.mode].n : '') + ' · ' +
      (S.fonte === 'serata' ? 'Serata / coda' : S.fonte === 'recent' ? 'Brani popolari' : 'Tutti i brani');
  }

  function renderModalita() {
    document.querySelectorAll('#setup-modalita .seg-btn').forEach(b => {
      b.classList.toggle('on', b.dataset.m === S.mode);
    });
    const h = $('setup-modalita-hint');
    if (h) h.textContent = MODE[S.mode] ? MODE[S.mode].hint : '';
  }

  /* ---------------- bind ---------------- */
  function bind() {
    document.querySelectorAll('#setup-modalita .seg-btn').forEach(b => {
      b.addEventListener('click', () => { S.mode = b.dataset.m; renderModalita(); renderPersone(); });
    });
    document.querySelectorAll('#setup-catalogo .seg-btn').forEach(b => {
      b.addEventListener('click', () => {
        S.fonte = b.dataset.c;
        document.querySelectorAll('#setup-catalogo .seg-btn').forEach(x => x.classList.toggle('on', x === b));
        aggiornaSub();
        renderBrani();
        const api = window.PALCO;
        if (api && api.loadCatalog && S.fonte !== 'serata' && !(api.S && api.S.catalog && api.S.catalog.loaded)) {
          api.loadCatalog().then(() => renderBrani()).catch(() => {});
        }
      });
    });
    const cerca = $('setup-cerca');
    if (cerca) cerca.addEventListener('input', () => { S.q = cerca.value; renderBrani(); });
    const bs = $('btn-setup-back');
    if (bs) bs.addEventListener('click', () => { const api = window.PALCO; if (api && api.showScreen) api.showScreen('home'); });
    const ba = $('btn-setup-avvia');
    if (ba) ba.addEventListener('click', applica);
  }

  window.PALCO_SETUP = { apriSetup, S, cantanti };

  if (document.body) bind();
  else if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();
})();
