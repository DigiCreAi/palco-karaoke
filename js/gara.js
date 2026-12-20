/* ============================================================
 * PALCO — modalità gara: TUTTI sono giudici.
 * Voti: cuore 5, fuoco 10, yes 3, pollice giù 1.
 * Il conduttore apre il giudice, sceglie il cantante (A/B) e tocca un
 * simbolo; i punti vanno al cantante scelto. Alla fine: vincitore in
 * gigante con fuochi d'artificio e classifica finale.
 * Il collegamento tra telefono e TV avviene via BroadcastChannel
 * (stesso browser/origine); il codice voto serve se la TV è
 * su un altro dispositivo.
 * ============================================================ */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const LS = {
    get(k, def) { try { const v = localStorage.getItem(k); return v == null ? def : JSON.parse(v); } catch (e) { return def; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* noop */ } },
  };
  function TX(msg, ms) {
    const api = window.PALCO;
    if (api && api.toast) { api.toast(msg, ms); return; }
    const t = $('toast');
    if (t) { t.textContent = msg; t.classList.add('show'); }
  }
  /* i controlli gara vivono nel menù: prima di aprire una scheda o un
     premio il menù si chiude, altrimenti resterebbe sopra e bloccherebbe
     i clic (il pannello ha un indice molto alto). */
  function lasciaIlMenu() {
    const n = window.PALCO_NAV;
    if (n && n.chiudiMenu) { try { n.chiudiMenu(); } catch (e) { /* noop */ } }
  }
  const VOTI = [
    { e: 5, sim: '\u{2764}\u{FE0F}', nome: 'mi piace' },
    { e: 10, sim: '\u{1F525}', nome: 'tantissimo' },
    { e: 3, sim: '\u{1F44D}', nome: 'va bene' },
    { e: 1, sim: '\u{1F44E}', nome: 'non mi piace' },
    { e: -2, sim: '\u{1F4A9}', nome: 'fa schifo' },   /* v90: voto negativo -2 */
  ];
  function votoDaE(e) {
    for (let i = 0; i < VOTI.length; i++) if (VOTI[i].e === e) return VOTI[i];
    return null;
  }

  /* ---------------- stato gara ---------------- */
  const GARA = {
    attivo: false,
    punti: {},          // 'A' / 'B' / squadre -> punti
    giudici: {},        // nome giudice -> { per, e }
    votoPubblico: {},   // e -> numero
    token: '',
    bus: null,
  };

  function carica() {
    const s = LS.get('palco-gara', null);
    if (s && s.punti && typeof s.punti === 'object') GARA.punti = s.punti;
    if (s && s.giudici && typeof s.giudici === 'object') GARA.giudici = s.giudici;
    if (s && s.votoPubblico && typeof s.votoPubblico === 'object') GARA.votoPubblico = s.votoPubblico;
    if (s && s.token) GARA.token = s.token;
  }
  function salva() {
    LS.set('palco-gara', {
      punti: GARA.punti,
      giudici: GARA.giudici,
      votoPubblico: GARA.votoPubblico,
      token: GARA.token,
    });
  }

  /* ---------------- bus condiviso ---------------- */
  function busConnetti() {
    if (GARA.bus) return;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        GARA.bus = new BroadcastChannel('palco-gara');
        GARA.bus.onmessage = ev => {
          const d = ev.data;
          if (!d || d.tipo !== 'voto') return;
          registraVoto(Number(d.e), { silenzioso: false, dalBus: true });
        };
      }
    } catch (e) { GARA.bus = null; }
    window.addEventListener('palco:voto', ev => {
      if (ev && ev.detail) registraVoto(Number(ev.detail.e), { silenzioso: false, dalBus: true });
    });
  }
  function busInvia(d) {
    try { if (GARA.bus) GARA.bus.postMessage(d); } catch (e) { /* noop */ }
    try { window.dispatchEvent(new CustomEvent('palco:voto', { detail: d })); } catch (e) { /* noop */ }
  }

  /* ---------------- punti ---------------- */
  function addPunti(per, e) {
    if (!per) return 0;
    const v = votoDaE(e);
    if (!v) return 0;
    GARA.punti[per] = (GARA.punti[per] || 0) + v.e;
    salva();
    renderPunti();
    return v.e;
  }
  function azzeraPunti() {
    GARA.punti = {};
    GARA.giudici = {};
    salva();
    renderPunti();
    renderGiudici();
    TX('Punti e voti azzerati', 2000);
  }
  function classifica() {
    return Object.keys(GARA.punti)
      .map(k => ({ nome: k, punti: GARA.punti[k] || 0 }))
      .sort((a, b) => b.punti - a.punti);
  }
  function vincitore() {
    const c = classifica();
    if (!c.length || !c[0].punti) return null;
    const max = c[0].punti;
    const primi = c.filter(x => x.punti === max);
    return { nomi: primi.map(x => x.nome), punti: max, pareggio: primi.length > 1 };
  }

  /* ---------------- giudice ---------------- */
  let giudiceAperto = null;   // 'A' | 'B' | squadra | null
  function apriGiudice(per) {
    giudiceAperto = per;
    const t = $('giudice-titolo');
    if (t) t.textContent = 'Vota per ' + (per || '—');
    document.querySelectorAll('#giudice-per .seg-btn').forEach(b => {
      b.classList.toggle('on', b.dataset.per === per);
    });
    aggiornaGiudiceUI();
    lasciaIlMenu();
    const m = $('modal-giudice');
    if (m) m.classList.add('show');
  }
  function aggiornaGiudiceUI() {
    document.querySelectorAll('#giudice-voti .vota-btn').forEach(b => {
      const e = Number(b.dataset.v);
      const v = GARA.giudici[giudiceAperto];
      b.classList.toggle('on', !!v && v.e === e);
    });
    const tot = $('giudice-total');
    if (tot) {
      const v = GARA.giudici[giudiceAperto];
      const g = Object.keys(GARA.giudici).length;
      tot.textContent = v
        ? 'Hai votato ' + v.sim + ' (' + v.e + ' punti) per ' + giudiceAperto + ' · giudici: ' + g
        : 'Nessun voto ancora · giudici: ' + g;
    }
  }
  function assegnaGiudice(per, e) {
    if (!per) return;
    if (e == null) {
      delete GARA.giudici[per];
      TX('Voto di ' + per + ' tolto', 1800);
    } else {
      const v = votoDaE(e);
      if (!v) return;
      GARA.giudici[per] = { e: v.e, sim: v.sim };
      addPunti(per, e);
      TX(v.sim + ' ' + v.e + ' punti a ' + per, 2000);
    }
    salva();
    renderGiudici();
    aggiornaGiudiceUI();
  }
  function renderPunti() {
    const n = window.PALCO_NAV;
    if (n && n.renderClassifica) n.renderClassifica();
    const box = $('gara-class');
    if (box) {
      const c = classifica();
      box.innerHTML = '';
      if (!c.length) { box.innerHTML = '<div class="hint">Ancora nessun punto.</div>'; }
      else c.forEach((r, i) => {
        const row = document.createElement('div');
        row.className = 'class-row';
        const nm = document.createElement('span');
        nm.className = 'class-nome';
        nm.textContent = (i + 1) + '. ' + r.nome;
        const pt = document.createElement('span');
        pt.className = 'class-punti';
        pt.textContent = r.punti;
        row.appendChild(nm); row.appendChild(pt);
        box.appendChild(row);
      });
    }
  }
  function renderGiudici() {
    document.querySelectorAll('.giudice').forEach(b => {
      const g = b.dataset.g;
      const v = GARA.giudici[g];
      b.textContent = g + (v ? ' · ' + v.sim + ' ' + v.e : '');
      b.classList.toggle('on', !!v);
    });
  }

  /* ---------------- nomi dei cantanti/squadre ----------------
     La pagina «Prepara la serata» decide chi canta: i bottoni dei
     giudici e la scelta del voto si costruiscono da questi nomi. */
  function nomiCantanti() {
    const n = window.PALCO_NAV;
    let arr = null;
    if (n && typeof n.nomiSfida === 'function') arr = n.nomiSfida();
    else if (n && n['SFIDA'] && Array.isArray(n['SFIDA'].cantanti)) arr = n['SFIDA'].cantanti;
    if (!arr || !arr.length) arr = ['Cantante A', 'Cantante B'];
    return arr.map(x => String(x)).filter(Boolean);
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  }
  function renderNomi() {
    const nomi = nomiCantanti();
    const gb = $('giudici-box');
    if (gb) {
      gb.innerHTML = nomi.map(n =>
        '<button class="btn small giudice" data-g="' + esc(n) + '">' + esc(n) + '</button>').join('');
    }
    const gp = $('giudice-per');
    if (gp) {
      gp.innerHTML = nomi.map((n, i) =>
        '<button class="seg-btn' + (i === 0 ? ' on' : '') + '" data-per="' + esc(n) + '">' + esc(n) + '</button>').join('');
      giudiceAperto = nomi[0];
    }
    aggiornaGiudiceUI();
  }

  /* ---------------- voti del pubblico ---------------- */
  function aggiungiVoto(e, opts) {
    const v = votoDaE(e);
    if (!v) return;
    GARA.votoPubblico[v.e] = (GARA.votoPubblico[v.e] || 0) + 1;
    salva();
    if (!opts || !opts.silenzioso) TX('Voto ricevuto: ' + v.sim + ' ' + v.e, 2000);
    const tot = $('gara-pubblico');
    if (tot) tot.textContent = riepilogoVoti();
  }
  function riepilogoVoti() {
    const parti = [];
    VOTI.forEach(v => {
      const n = GARA.votoPubblico[v.e] || 0;
      if (n) parti.push(v.sim + ' ' + n);
    });
    return parti.length ? parti.join('   ') : 'nessun voto del pubblico';
  }

  /* ---------------- premiazione ---------------- */
  let fuochiTimer = null;
  function lanciaFuochi(canvas) {
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const W = canvas.width = canvas.offsetWidth || 800;
    const H = canvas.height = canvas.offsetHeight || 600;
    const pezzi = [];
    function scoppia() {
      const x = Math.random() * W;
      const y = H * (0.25 + Math.random() * 0.5);
      const colore = 'hsl(' + Math.floor(Math.random() * 360) + ', 95%, 62%)';
      for (let i = 0; i < 46; i++) {
        const a = Math.random() * Math.PI * 2;
        const sp = 1.2 + Math.random() * 4.2;
        pezzi.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, v: 1, c: colore });
      }
    }
    let volte = 0;
    clearInterval(fuochiTimer);
    fuochiTimer = setInterval(() => {
      if (volte < 9) { scoppia(); volte++; }
      ctx.clearRect(0, 0, W, H);
      for (let i = pezzi.length - 1; i >= 0; i--) {
        const p = pezzi[i];
        p.x += p.vx; p.y += p.vy; p.vy += 0.09; p.v -= 0.014;
        if (p.v <= 0) { pezzi.splice(i, 1); continue; }
        ctx.globalAlpha = Math.max(0, p.v);
        ctx.fillStyle = p.c;
        ctx.fillRect(p.x, p.y, 3, 3);
      }
      ctx.globalAlpha = 1;
      if (!pezzi.length && volte >= 9) {
        clearInterval(fuochiTimer);
        fuochiTimer = null;
      }
    }, 33);
  }
  function chiudiPremio() {
    const p = $('premiazione');
    if (p) p.hidden = true;
    if (fuochiTimer) { clearInterval(fuochiTimer); fuochiTimer = null; }
  }
  function premia() {
    const v = vincitore();
    const box = $('premio-nome');
    const cl = $('premio-class');
    if (!box || !cl) { TX('Assegna almeno un voto per premiare.', 2400); return; }
    if (!v) { box.textContent = 'Nessun voto'; cl.innerHTML = '<div class="hint">Assegna almeno un voto.</div>'; }
    else {
      box.textContent = v.pareggio ? v.nomi.join(' e ') : v.nomi[0];
      cl.innerHTML = '';
      classifica().forEach((r, i) => {
        const row = document.createElement('div');
        row.className = 'premio-riga' + (i === 0 ? ' top' : '');
        const n = document.createElement('span');
        n.textContent = (i + 1) + '. ' + r.nome;
        const p = document.createElement('b');
        p.textContent = r.punti + ' punti';
        row.appendChild(n); row.appendChild(p);
        cl.appendChild(row);
      });
    }
    lasciaIlMenu();
    const p = $('premiazione');
    if (p) {
      p.hidden = false;
      setTimeout(() => lanciaFuochi($('fuochi')), 120);
    }
    salvaVerdetto(v);
  }
  function salvaVerdetto(v) {
    const api = window.PALCO;
    const S = api && api.S;
    if (!v) return;
    const nomi = v.nomi.join(' e ');
    if (window.EXTRA && window.EXTRA.CLASS) {
      window.EXTRA.CLASS.add({
        nome: v.pareggio ? nomi : nomi,
        brano: S && S.song ? S.song.title : '',
        punti: v.punti,
        stelle: v.punti >= 20 ? 3 : v.punti >= 10 ? 2 : 1,
        data: new Date().toISOString().slice(0, 10),
        voti: Object.keys(GARA.giudici).length,
      });
    }
  }

  /* ---------------- QR invito ---------------- */
  function generaToken() {
    if (!GARA.token) GARA.token = 'V' + Date.now().toString(36).toUpperCase();
    return GARA.token;
  }
  function urlInvito() {
    const api = window.PALCO;
    const S = api && api.S;
    const slug = S && S.song && S.song.slug ? S.song.slug : '';
    const tit = S && S.song ? S.song.title : '';
    let u = location.origin + location.pathname + '?vota=' + generaToken();
    if (slug) u += '&b=' + encodeURIComponent(slug);
    if (tit) u += '&t=' + encodeURIComponent(tit);
    return u;
  }
  function apriQR() {
    const url = urlInvito();
    const canvas = $('qr-canvas');
    if (canvas && window.QRCode) {
      const ctx = canvas.getContext('2d');
      const size = canvas.width;
      const code = window.QRCode.encode(url);
      if (code) window.QRCode.draw(ctx, code, 0, 0, size, '#050811', '#FFFFFF');
      else { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, size, size); }
    }
    const inp = $('qr-url');
    if (inp) inp.value = url;
    lasciaIlMenu();
    const m = $('modal-qr');
    if (m) m.classList.add('show');
  }

  /* ---------------- pagina voto ---------------- */
  function modalitaVoto() {
    const q = new URLSearchParams(location.search);
    if (!q.has('vota')) return null;
    const token = q.get('vota') || '';
    let titolo = q.get('t') || '';
    if (!titolo && q.get('b')) {
      const api = window.PALCO;
      const items = api && api.S && api.S.catalog && api.S.catalog.items;
      if (items) {
        const trov = items.find(x => x.slug === q.get('b'));
        if (trov) titolo = trov.t;
      }
    }
    return { token: token, titolo: titolo };
  }

  function avviaVoto() {
    const info = modalitaVoto();
    if (!info) return false;
    busConnetti();
    document.body.classList.add('vota-mode');
    ['home', 'player', 'sync', 'catalog'].forEach(n => {
      const el = $('screen-' + n);
      if (el) el.classList.remove('active');
    });
    const sc = $('screen-vota');
    if (sc) sc.classList.add('active');
    const t = $('vota-brano');
    if (t) t.textContent = info.titolo || 'La performance di questa sera';
    const ok = $('vota-ok');
    if (ok) ok.hidden = true;
    const em = $('vota-emoji');
    if (em) em.hidden = false;
    window.PALCO_VOTO = info.token;
    return true;
  }

  function registraVoto(e, opts) {
    const info = modalitaVoto();
    const token = (info && info.token) || 'VOTA';
    const dati = LS.get('palco-voti', {});
    const precedente = dati[token];
    dati[token] = { e: e, ts: Date.now() };
    LS.set('palco-voti', dati);
    busInvia({ tipo: 'voto', e: e, token: token });
    if (!info) return;
    const ok = $('vota-ok');
    if (ok) {
      ok.hidden = false;
      const em = $('vota-emoji');
      if (em) em.hidden = true;
      const big = $('vota-big');
      const v = votoDaE(e);
      if (big) big.textContent = v ? v.sim : '\u{1F60A}';
      const cod = $('vota-codice');
      if (cod) cod.textContent = (token + '-' + e).toUpperCase();
    }
    if (precedente && precedente.e === e) TX('Hai già votato così: ' + (votoDaE(e) || {}).sim, 2200);
    else TX('Voto registrato: ' + (votoDaE(e) || {}).sim, 2200);
  }

  /* ---------------- bind ---------------- */
  function bind() {
    /* gara accesa/spenta: i tre giudici sono A/B/squadra, tutti votano */
    const cg = $('ctl-gara');
    if (cg) {
      cg.addEventListener('change', () => {
        GARA.attivo = cg.checked;
        const box = $('gara-box');
        if (box) box.hidden = !cg.checked;
        renderGiudici();
        const tot = $('gara-pubblico');
        if (tot) tot.textContent = riepilogoVoti();
        TX(cg.checked ? 'Modalità gara attiva: tutti votano' : 'Modalità gara spenta', 2200);
      });
      if (cg.checked) { const box = $('gara-box'); if (box) box.hidden = false; }
    }
    /* i nomi dei giudici sono dinamici (li decide «Prepara la serata»):
       uso la delegazione così i bottoni ricostruiti restano attivi */
    const gb = $('giudici-box');
    if (gb) gb.addEventListener('click', e => {
      const b = e.target.closest('.giudice');
      if (b) apriGiudice(b.dataset.g);
    });
    const gp = $('giudice-per');
    if (gp) gp.addEventListener('click', e => {
      const b = e.target.closest('.seg-btn');
      if (!b) return;
      giudiceAperto = b.dataset.per;
      aggiornaGiudiceUI();
    });
    document.querySelectorAll('#giudice-voti .vota-btn').forEach(b => {
      b.addEventListener('click', () => {
        if (!giudiceAperto) return;
        assegnaGiudice(giudiceAperto, Number(b.dataset.v));
      });
    });
    const az = $('btn-giudice-azzera');
    if (az) az.addEventListener('click', () => {
      if (giudiceAperto) { assegnaGiudice(giudiceAperto, null); aggiornaGiudiceUI(); }
      else { azzeraPunti(); }
    });
    const gc = $('btn-giudice-chiudi');
    if (gc) gc.addEventListener('click', () => { const m = $('modal-giudice'); if (m) m.classList.remove('show'); });
    const gm = $('modal-giudice');
    if (gm) gm.addEventListener('click', e => { if (e.target === gm) gm.classList.remove('show'); });

    /* il pulsante giudice singolo (se esiste) apre A */
    const bg = $('btn-giudice');
    if (bg) bg.addEventListener('click', () => apriGiudice('A'));

    const bi = $('btn-gara-invita');
    if (bi) bi.addEventListener('click', apriQR);
    const bc = $('btn-qr-copia');
    if (bc) bc.addEventListener('click', () => {
      const inp = $('qr-url');
      if (!inp) return;
      inp.select();
      const f = () => TX('Link copiato', 1800);
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(inp.value).then(f, f);
      else { try { document.execCommand('copy'); } catch (e) { /* noop */ } f(); }
    });
    const bq = $('btn-qr-chiudi');
    if (bq) bq.addEventListener('click', () => { const m = $('modal-qr'); if (m) m.classList.remove('show'); });

    /* voto con codice (se la TV è su un altro dispositivo) */
    const bc2 = $('btn-gara-codice');
    if (bc2) bc2.addEventListener('click', () => {
      const inp = $('gara-codice');
      const v = inp ? inp.value.trim().toUpperCase() : '';
      const m = v.match(/-(\d+)$/);
      const vv = m ? Number(m[1]) : NaN;
      if (!votoDaE(vv)) { TX('Codice non valido: deve finire con -5, -10, -3 o -1.', 2600); return; }
      aggiungiVoto(vv, { silenzioso: false });
      if (inp) inp.value = '';
      TX('Voto amico registrato: ' + votoDaE(vv).sim + ' ' + vv, 2200);
    });

    /* vincitore e classifica finale */
    const bp = $('btn-premiazione');
    if (bp) bp.addEventListener('click', premia);
    const bpv = $('btn-gara-verdetto');
    if (bpv) bpv.addEventListener('click', premia);
    const baz = $('btn-gara-azzera');
    if (baz) baz.addEventListener('click', azzeraPunti);
    const bpc = $('btn-premio-chiudi');
    if (bpc) bpc.addEventListener('click', chiudiPremio);
    const pp = $('premiazione');
    if (pp) pp.addEventListener('click', e => { if (e.target === pp) chiudiPremio(); });

    ['modal-qr'].forEach(id => {
      const m = $(id);
      if (m) m.addEventListener('click', e => { if (e.target === m) m.classList.remove('show'); });
    });

    /* voti pubblici 4 simboli */
    document.querySelectorAll('#vota-emoji .vota-btn').forEach(b => {
      b.addEventListener('click', () => registraVoto(Number(b.dataset.e)));
    });
    const br = $('btn-vota-ricarica');
    if (br) br.addEventListener('click', () => {
      const info = modalitaVoto();
      if (info) busInvia({ tipo: 'voto', e: (LS.get('palco-voti', {})[info.token] || {}).e, token: info.token });
      TX('Voto inviato di nuovo', 1800);
    });

    /* voti rapidi in menù (se esistono) */
    document.querySelectorAll('#vota-emoji .vota-btn').forEach(() => {});
    /* v90: le emoji dei voti si trascinano dove vuoi (posizione salvata) */
    abiliTaDragEmoji();

  /* v90 — drag & drop delle emoji voto: tap = vota, trascina = posiziona */
  function abiliTaDragEmoji() {
    const box = document.getElementById('vota-emoji');
    if (!box) return;
    const salvataggio = 'palco-voti-pos';
    let pos = {};
    try { pos = JSON.parse(localStorage.getItem(salvataggio) || '{}'); } catch (e) { pos = {}; }
    box.querySelectorAll('.vota-btn').forEach(btn => {
      const chiave = btn.getAttribute('data-e') || btn.textContent.trim();
      const p = pos[chiave];
      if (p) {
        btn.classList.add('trascinata');
        btn.style.left = p.x + 'px';
        btn.style.top = p.y + 'px';
      }
      let sx = 0, sy = 0, ox = 0, oy = 0, dragging = false, mosso = false;
      btn.addEventListener('pointerdown', ev => {
        dragging = true; mosso = false;
        sx = ev.clientX; sy = ev.clientY;
        const r = btn.getBoundingClientRect();
        const br = box.getBoundingClientRect();
        ox = r.left - br.left; oy = r.top - br.top;
        if (!btn.classList.contains('trascinata')) {
          btn.classList.add('trascinata');
          btn.style.left = ox + 'px';
          btn.style.top = oy + 'px';
        }
        btn.setPointerCapture(ev.pointerId);
      });
      btn.addEventListener('pointermove', ev => {
        if (!dragging) return;
        const dx = ev.clientX - sx, dy = ev.clientY - sy;
        if (Math.abs(dx) > 6 || Math.abs(dy) > 6) mosso = true;
        if (!mosso) return;
        btn.style.left = Math.max(-20, ox + dx) + 'px';
        btn.style.top = Math.max(-20, oy + dy) + 'px';
      });
      btn.addEventListener('pointerup', ev => {
        if (!dragging) return;
        dragging = false;
        if (mosso) {
          ev.preventDefault();
          ev.stopPropagation();
          pos[chiave] = { x: parseFloat(btn.style.left), y: parseFloat(btn.style.top) };
          try { localStorage.setItem(salvataggio, JSON.stringify(pos)); } catch (e) { /* noop */ }
        }
      }, true);
    });
  }
    const box = $('gara-voti');
    if (box) box.addEventListener('click', e => {
      const b = e.target.closest && e.target.closest('.vota-btn');
      if (b) aggiungiVoto(Number(b.dataset.e));
    });

    busConnetti();
  }

  /* ---------------- avvio ---------------- */
  carica();
  window.GARA = GARA;
  window.EXTRA = window.EXTRA || {};
  window.EXTRA.GARA = GARA;
  window.EXTRA.apriQR = apriQR;
  window.EXTRA.premia = premia;
  window.EXTRA.azzeraPunti = azzeraPunti;
  GARA.renderNomi = renderNomi;

  let fatto = false;
  function avvia() {
    if (fatto) return;
    fatto = true;
    try {
      avviaVoto();
      bind();
      renderNomi();
      renderGiudici();
      renderPunti();
      const tot = $('gara-pubblico');
      if (tot) tot.textContent = riepilogoVoti();
    } catch (e) { console.error(e); }
  }
  if (document.body) avvia();
  else if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', avvia);
})();
