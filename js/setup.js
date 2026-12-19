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
          window.EXTRA.addToCoda(it.coda ? it._song : { id: it.slug, slug: it.slug, title: it.t, artist: it.a });   // v88 — senza slug la coda non sa cosa suonare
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

  /* ================= LA VERA SERATA (v86) =================
     Dopo «Avvia»: tocca a GABRIELE → parte la sua canzone,
     poi tocca a IRENA, e così via. Niente più catalogo vuoto. */
  let TURNO = null;

  function overlayTurno() {
    let ov = document.getElementById('turno-overlay');
    if (!ov) {
      ov = document.createElement('div');
      ov.id = 'turno-overlay';
      ov.style.cssText = 'position:fixed;left:50%;top:12px;transform:translateX(-50%);z-index:380;' +
        'background:rgba(16,23,49,.94);color:#fff;border-radius:16px;padding:12px 16px;' +
        'font:600 15px system-ui;box-shadow:0 12px 40px rgba(0,0,0,.45);display:flex;gap:10px;' +
        'align-items:center;max-width:94vw;flex-wrap:wrap';
      document.body.appendChild(ov);
    }
    return ov;
  }

  function badgeTurno() {
    let b = document.getElementById('turno-badge');
    if (!b) {
      b = document.createElement('button');
      b.id = 'turno-badge';
      b.style.cssText = 'position:fixed;left:50%;bottom:86px;transform:translateX(-50%);z-index:379;' +
        'background:rgba(16,23,49,.92);color:#fff;border:0;border-radius:999px;padding:9px 16px;' +
        'font:700 14px system-ui;cursor:pointer;box-shadow:0 8px 24px rgba(0,0,0,.35)';
      document.body.appendChild(b);
    }
    return b;
  }

  function chiudiOverlayTurno() {
    const ov = document.getElementById('turno-overlay');
    if (ov) ov.remove();
  }

  function aggiornaBadgeTurno() {
    const b = badgeTurno();
    const t = TURNO && TURNO.seq[TURNO.idx];
    if (!t) { b.remove(); return; }
    b.textContent = '🎤 ' + t.nome + ' · ⏭ Prossimo';
    b.onclick = () => { avanzaTurno(); };
  }

  function avanzaTurno() {
    if (!TURNO) return;
    TURNO.idx++;
    if (TURNO.idx >= TURNO.seq.length) {
      TURNO = null;
      chiudiOverlayTurno();
      const b = document.getElementById('turno-badge');
      if (b) b.remove();
      toast('🎤 Serata conclusa! Bravi tutti!', 4600);
      return;
    }
    const t = TURNO.seq[TURNO.idx];
    const ov = overlayTurno();
    ov.innerHTML = '';
    const tx = document.createElement('div');
    tx.style.cssText = 'flex:1;min-width:180px';
    tx.innerHTML = '<div style="font:800 19px system-ui">🎤 Tocca a ' + esc(t.nome) + '</div>' +
      '<div style="opacity:.8;font-size:13.5px;margin-top:2px">' + esc(t.brano.t) + (t.brano.a ? ' · ' + esc(t.brano.a) : '') + '</div>';
    const via = document.createElement('button');
    via.className = 'btn primary';
    via.textContent = '▶ Via!';
    via.onclick = () => {
      chiudiOverlayTurno();
      avviaBrano(t.brano);
      /* annuncia anche sulla TV collegata */
      try {
        if (window.TELECOM && TELECOM.deveInviare && TELECOM.deveInviare()) {
          TELECOM.inviaCmd('presenta: Tocca a ' + t.nome + '!');
        }
      } catch (e) { /* noop */ }
      /* e col presentatore, se acceso */
      try { if (window.PRESENTATORE && PRESENTATORE.parla) PRESENTATORE.parla('Tocca a ' + t.nome + '!'); } catch (e) { /* noop */ }
      aggiornaBadgeTurno();
    };
    const salta = document.createElement('button');
    salta.className = 'btn ghost';
    salta.textContent = '⏭ Salta';
    salta.onclick = () => { avanzaTurno(); };
    const fine = document.createElement('button');
    fine.className = 'btn ghost';
    fine.textContent = '⏹ Fine';
    fine.onclick = () => {
      TURNO = null;
      chiudiOverlayTurno();
      const b = document.getElementById('turno-badge');
      if (b) b.remove();
    };
    ov.appendChild(tx);
    ov.appendChild(via);
    ov.appendChild(salta);
    ov.appendChild(fine);
    aggiornaBadgeTurno();
  }

  /* fine brano → passa al prossimo cantante da solo */
  setInterval(() => {
    if (!TURNO || TURNO.atteso) return;
    const st = window.PALCO && window.PALCO.playerState && window.PALCO.playerState();
    if (st && st.dur && st.time >= st.dur - 0.5) {
      TURNO.atteso = true;
      setTimeout(() => {
        if (TURNO) TURNO.atteso = false;
        avanzaTurno();
      }, 1500);
    }
  }, 1000);

  function avviaSerata() {
    const persone = cantanti();
    /* v87: la serata si canta con la CODA (la scaletta); senza coda, solo brani CON base MIDI */
    const api = window.PALCO;
    let lista = brani();
    const coda = (window.EXTRA && window.EXTRA.SERATA && window.EXTRA.SERATA.coda) || [];
    if (coda.length) {
      lista = coda.map((s, i) => ({ slug: 'coda-' + i, t: s.title || 'Brano', a: s.artist || '', coda: true, _song: s }));
    } else {
      const basiSet = (api && api.S && api.S.catalog && api.S.catalog.basiSet) || new Set();
      lista = lista.filter(x => x.coda || basiSet.has(x.slug));
    }
    if (!persone.length) { toast('Aggiungi i cantanti.', 2600); return; }
    if (!lista.length) { toast('La coda è vuota: metti i brani in coda con «+ Coda», oppure usa brani con base MIDI.', 4200); return; }
    /* la sequenza: brano i lo canta il cantante i (si ruota se i cantanti finiscono) */
    TURNO = {
      seq: lista.map((b, i) => ({ nome: persone[i % persone.length], brano: b })),
      idx: -1,
      atteso: false
    };
    avanzaTurno();
    if (api && api.showScreen) api.showScreen('player');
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
    /* v86: parte la VERA serata (tocca a X → la sua canzone), non il catalogo */
    avviaSerata();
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
