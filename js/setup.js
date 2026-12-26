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

  /* ---- v90: annuncio GRANDE al centro con countdown, poi parte da solo ---- */
  function overlayTurno() {
    let ov = document.getElementById('turno-overlay');
    if (!ov) {
      ov = document.createElement('div');
      ov.id = 'turno-overlay';
      ov.style.cssText = 'position:fixed;inset:0;z-index:380;display:flex;align-items:center;justify-content:center;' +
        'background:rgba(8,10,28,.82);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);color:#fff;';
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
    if (timerCountdown) { clearInterval(timerCountdown); timerCountdown = null; }
  }

  let timerCountdown = null;

  function aggiornaBadgeTurno() {
    const b = badgeTurno();
    const t = TURNO && TURNO.seq[TURNO.idx];
    if (!t) { b.remove(); return; }
    b.innerHTML = (window.ICONE ? window.ICONE.svg('mic') + ' ' : '') + String(t.nome).replace(/[<>&]/g, '') + ' · ' + (window.ICONE ? window.ICONE.svg('next') + ' ' : '» ') + 'Prossimo';
    b.onclick = () => { avanzaTurno(); };
  }

  /* v90 — controlli della canzone in corso: pausa/stop funzionano anche sulla TV */
  function versoTV(comando) {
    try {
      if (window.TELECOM && TELECOM.deveInviare && TELECOM.deveInviare()) {
        TELECOM.inviaCmd(comando);
        return true;
      }
    } catch (e) { /* noop */ }
    return false;
  }
  function pausaCanzone() {
    const api = window.PALCO;
    if (!versoTV('pause')) { if (api && api.togglePlay) api.togglePlay(); }
    const barra = document.getElementById('turno-barra');
    if (barra) {
      const bt = barra.querySelector('#turno-pausa');
      if (bt) bt.textContent = bt.textContent.includes('⏸') ? '▶ Riprendi' : '⏸ Pausa';
    }
  }
  function stopCanzone() {
    const api = window.PALCO;
    versoTV('stop');
    if (api && api.playerState && api.playerState().playing && api.togglePlay) api.togglePlay();
    if (api && api.seekVideo) api.seekVideo(0);
    toast('⏹ Canzone fermata', 1600);
    mostraBarraTurno(true);
  }

  function mostraBarraTurno(fermo) {
    /* la barra dei controlli resta disponibile durante la canzone */
    let barra = document.getElementById('turno-barra');
    const t = TURNO && TURNO.seq[TURNO.idx];
    if (!t) { if (barra) barra.remove(); return; }
    if (!barra) {
      barra = document.createElement('div');
      barra.id = 'turno-barra';
      barra.style.cssText = 'position:fixed;left:50%;bottom:18px;transform:translateX(-50%);z-index:381;' +
        'display:flex;gap:8px;align-items:center;background:rgba(16,23,49,.92);color:#fff;' +
        'border-radius:18px;padding:10px 14px;font:600 14px system-ui;box-shadow:0 12px 40px rgba(0,0,0,.45);' +
        'max-width:94vw;flex-wrap:wrap';
      document.body.appendChild(barra);
    }
    barra.innerHTML = '';
    const tx = document.createElement('div');
    tx.style.cssText = 'flex:1;min-width:150px;font-size:13.5px';
    tx.innerHTML = '🎤 <b>' + esc(t.nome) + '</b> · ' + esc(t.brano.t);
    const pausa = document.createElement('button');
    pausa.className = 'btn small primary';
    pausa.id = 'turno-pausa';
    pausa.textContent = fermo ? '▶ Riprendi' : '⏸ Pausa';
    pausa.onclick = pausaCanzone;
    const stop = document.createElement('button');
    stop.className = 'btn small ghost';
    stop.textContent = '⏹ Stop';
    stop.onclick = stopCanzone;
    const prossimo = document.createElement('button');
    prossimo.className = 'btn small ghost';
    prossimo.textContent = '⏭ Prossimo';
    prossimo.onclick = () => { avanzaTurno(); };
    barra.appendChild(tx);
    barra.appendChild(pausa);
    barra.appendChild(stop);
    barra.appendChild(prossimo);
  }

  function avanzaTurno() {
    if (!TURNO) return;
    TURNO.idx++;
    if (TURNO.idx >= TURNO.seq.length) {
      TURNO = null;
      chiudiOverlayTurno();
      const b = document.getElementById('turno-badge');
      if (b) b.remove();
      const barra = document.getElementById('turno-barra');
      if (barra) barra.remove();
      toast('🎤 Serata conclusa! Bravi tutti!', 4600);
      return;
    }
    const t = TURNO.seq[TURNO.idx];
    /* v90: schermata GRANDE al centro con countdown — poi parte da solo */
    const ov = overlayTurno();
    ov.innerHTML = '';
    const card = document.createElement('div');
    card.style.cssText = 'text-align:center;max-width:min(760px,92vw);padding:20px';
    card.innerHTML =
      '<div style="font-size:clamp(44px,9vw,84px);line-height:1">🎤</div>' +
      '<div style="font:800 clamp(38px,8vw,72px)/1.05 system-ui;letter-spacing:-1px;margin:10px 0 4px;' +
      'background:linear-gradient(90deg,#FF2D95,#FFD400,#00E5FF);-webkit-background-clip:text;background-clip:text;color:transparent">' +
      esc(t.nome) + '</div>' +
      '<div style="font:700 clamp(19px,3.6vw,30px)/1.3 system-ui;opacity:.95;margin-bottom:6px">sta per cantare</div>' +
      '<div style="font:600 clamp(16px,3vw,24px)/1.4 system-ui;opacity:.85">' +
      esc(t.brano.t) + (t.brano.a ? ' · ' + esc(t.brano.a) : '') + '</div>' +
      '<div id="turno-count" style="font:800 clamp(90px,22vw,190px)/1 system-ui;margin:12px 0;' +
      'text-shadow:0 0 60px rgba(255,45,149,.55);transition:transform .25s">3</div>';
    const azioni = document.createElement('div');
    azioni.style.cssText = 'display:flex;gap:10px;justify-content:center;flex-wrap:wrap';
    const subito = document.createElement('button');
    subito.className = 'btn primary';
    subito.textContent = '▶ Parte ora!';
    subito.onclick = () => { if (timerCountdown) { clearInterval(timerCountdown); timerCountdown = null; } partiOra(t); };
    const salta = document.createElement('button');
    salta.className = 'btn ghost';
    salta.textContent = '⏭ Salta';
    salta.onclick = () => { if (timerCountdown) { clearInterval(timerCountdown); timerCountdown = null; } avanzaTurno(); };
    const fine = document.createElement('button');
    fine.className = 'btn ghost';
    fine.textContent = '⏹ Fine serata';
    fine.onclick = () => {
      if (timerCountdown) { clearInterval(timerCountdown); timerCountdown = null; }
      TURNO = null;
      chiudiOverlayTurno();
      const b = document.getElementById('turno-badge');
      if (b) b.remove();
      const barra = document.getElementById('turno-barra');
      if (barra) barra.remove();
    };
    azioni.appendChild(subito);
    azioni.appendChild(salta);
    azioni.appendChild(fine);
    card.appendChild(azioni);
    ov.appendChild(card);
    aggiornaBadgeTurno();

    /* countdown 3 · 2 · 1 · VIA! */
    let n = 3;
    const countEl = () => document.getElementById('turno-count');
    if (timerCountdown) clearInterval(timerCountdown);
    timerCountdown = setInterval(() => {
      n--;
      const el = countEl();
      if (n > 0) {
        if (el) {
          el.textContent = String(n);
          el.style.transform = 'scale(1.18)';
          setTimeout(() => { if (el) el.style.transform = 'scale(1)'; }, 180);
        }
      } else {
        clearInterval(timerCountdown);
        timerCountdown = null;
        if (el) el.textContent = 'VIA!';
        setTimeout(() => partiOra(t), 380);
      }
    }, 1000);
  }

  function partiOra(t) {
    chiudiOverlayTurno();
    avviaBrano(t.brano);
    /* annuncia anche sulla TV collegata */
    try {
      if (window.TELECOM && TELECOM.deveInviare && TELECOM.deveInviare()) {
        TELECOM.inviaCmd('presenta: 🎤 ' + t.nome + ' — ' + t.brano.t);
      }
    } catch (e) { /* noop */ }
    /* e col presentatore, se acceso */
    try { if (window.PRESENTATORE && PRESENTATORE.parla) PRESENTATORE.parla('E adesso tocca a ' + t.nome + '!'); } catch (e) { /* noop */ }
    aggiornaBadgeTurno();
    mostraBarraTurno(false);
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
