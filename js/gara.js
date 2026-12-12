/* ============================================================
 * PALCO — modalità gara, giudici, verdetto, invito con QR e
 * voto emoji dell'amico (pagina ?vota=…).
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
  }
  const EMOJI = ['', '\u{1F622}', '\u{1F62E}', '\u{1F610}', '\u{1F60D}', '\u{1F60E}'];

  /* ---------------- stato gara ---------------- */
  const GARA = {
    attivo: false,
    giudici: [null, null, null],
    voti: {},                 // emoji -> numero
    token: '',
    bus: null,
  };

  function carica() {
    const s = LS.get('palco-gara', null);
    if (s && Array.isArray(s.giudici)) GARA.giudici = s.giudici.slice(0, 3);
    if (s && s.voti && typeof s.voti === 'object') GARA.voti = s.voti;
  }
  function salva() {
    LS.set('palco-gara', { giudici: GARA.giudici, voti: GARA.voti });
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
          aggiungiVoto(d.e, { silenzioso: false });
        };
      }
    } catch (e) { GARA.bus = null; }
    window.addEventListener('palco:voto', ev => {
      if (ev && ev.detail) aggiungiVoto(ev.detail.e, { silenzioso: false });
    });
  }
  function busInvia(d) {
    try { if (GARA.bus) GARA.bus.postMessage(d); } catch (e) { /* noop */ }
    try { window.dispatchEvent(new CustomEvent('palco:voto', { detail: d })); } catch (e) { /* noop */ }
  }

  function aggiungiVoto(e, opts) {
    const k = String(e);
    GARA.voti[k] = (GARA.voti[k] || 0) + 1;
    salva();
    if (!opts || !opts.silenzioso) TX('Voto ricevuto: ' + (EMOJI[e] || k), 2200);
    const tot = $('gara-pubblico');
    if (tot) tot.textContent = riepilogoVoti();
  }
  function riepilogoVoti() {
    const parti = [];
    for (let e = 1; e <= 5; e++) {
      const n = GARA.voti[String(e)] || 0;
      if (n) parti.push(EMOJI[e] + ' ' + n);
    }
    return parti.length ? parti.join('   ') : 'nessun voto del pubblico';
  }

  /* ---------------- giudici ---------------- */
  let giudiceAperto = 0;
  function apriGiudice(i) {
    giudiceAperto = i;
    const t = $('giudice-titolo');
    if (t) t.textContent = 'Giudice ' + (i + 1) + ' — il tuo voto';
    document.querySelectorAll('#giudice-voti .vota-btn').forEach(b => {
      b.classList.toggle('on', Number(b.dataset.v) === GARA.giudici[i]);
    });
    $('modal-giudice').classList.add('show');
  }
  function assegnaGiudice(i, v) {
    GARA.giudici[i] = v;
    salva();
    const b = document.querySelector('.giudice[data-g="' + i + '"]');
    if (b) b.textContent = 'Giudice ' + (i + 1) + (v ? ' · ' + v : '');
    TX('Giudice ' + (i + 1) + ': ' + v, 1800);
  }
  function aggiornaGiudici() {
    document.querySelectorAll('.giudice').forEach(b => {
      const i = Number(b.dataset.g) - 1;
      const v = GARA.giudici[i];
      b.textContent = 'Giudice ' + (i + 1) + (v ? ' · ' + v : '');
      b.classList.toggle('on', !!v);
    });
  }

  function verdetto() {
    const dati = GARA.giudici.filter(v => typeof v === 'number');
    if (!dati.length) return { media: null, mancanti: 3 - dati.length };
    const media = dati.reduce((s, v) => s + v, 0) / dati.length;
    return { media: media, mancanti: 3 - dati.length, voti: dati };
  }

  function mostraVerdetto() {
    const box = $('verdetto-corpo');
    const v = verdetto();
    let html = '<div class="verdetto-giudici">';
    for (let i = 0; i < 3; i++) {
      const val = GARA.giudici[i];
      html += '<div class="verdetto-riga"><span>Giudice ' + (i + 1) + '</span><b>' +
        (val ? val + ' / 10' : '—') + '</b></div>';
    }
    html += '</div>';
    if (v.media == null) {
      html += '<p class="hint">Assegna almeno un voto per avere il verdetto.</p>';
    } else {
      html += '<div class="verdetto-media"><span>Verdetto</span><b>' + v.media.toFixed(1) + ' / 10</b></div>';
      if (v.mancanti) html += '<p class="hint">Mancano ' + v.mancanti + ' giudici: la media è su ' +
        v.voti.length + ' voti.</p>';
    }
    html += '<div class="verdetto-pubblico"><span>Voti del pubblico</span><b>' + riepilogoVoti() + '</b></div>';
    box.innerHTML = html;
    $('modal-verdetto').classList.add('show');
  }

  function salvaVerdetto() {
    const v = verdetto();
    if (v.media == null) { TX('Serve almeno un voto in gara.', 2400); return; }
    const api = window.PALCO;
    const S = api && api.S;
    if (window.EXTRA && window.EXTRA.CLASS) {
      window.EXTRA.CLASS.add({
        nome: 'Giudicato',
        brano: S && S.song ? S.song.title : '',
        punti: Math.round(v.media * 10),
        stelle: v.media >= 8 ? 3 : v.media >= 5 ? 2 : 1,
        data: new Date().toISOString().slice(0, 10),
        voti: 0,
      });
      TX('Verdetto in classifica', 2400);
    }
    $('modal-verdetto').classList.remove('show');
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
    $('modal-qr').classList.add('show');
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
    /* solo la schermata del voto: niente tabbar né palco */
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

  function registraVoto(e) {
    const info = modalitaVoto();
    const token = (info && info.token) || 'VOTA';
    const dati = LS.get('palco-voti', {});
    const precedente = dati[token];
    dati[token] = { e: e, ts: Date.now() };
    LS.set('palco-voti', dati);
    /* messaggio al presente: stessa pagina o altra scheda dello stesso browser */
    busInvia({ tipo: 'voto', e: e, token: token });
    const ok = $('vota-ok');
    if (ok) {
      ok.hidden = false;
      const em = $('vota-emoji');
      if (em) em.hidden = true;
      const big = $('vota-big');
      if (big) big.textContent = EMOJI[e] || ' ';
      const cod = $('vota-codice');
      if (cod) cod.textContent = (token + '-' + e).toUpperCase();
    }
    if (precedente && precedente.e === e) TX('Hai già votato così: ' + (EMOJI[e] || e), 2200);
    else TX('Voto registrato: ' + (EMOJI[e] || e), 2200);
  }

  /* ---------------- bind ---------------- */
  function bind() {
    const cg = $('ctl-gara');
    if (cg) {
      cg.addEventListener('change', () => {
        GARA.attivo = cg.checked;
        const box = $('gara-box');
        if (box) box.hidden = !cg.checked;
        aggiornaGiudici();
        const tot = $('gara-pubblico');
        if (tot) tot.textContent = riepilogoVoti();
        TX(cg.checked ? 'Modalità gara attiva: tre giudici e verdetto' : 'Modalità gara spenta', 2200);
      });
      if (cg.checked) { const box = $('gara-box'); if (box) box.hidden = false; }
    }
    document.querySelectorAll('.giudice').forEach(b => {
      b.addEventListener('click', () => apriGiudice(Number(b.dataset.g) - 1));
    });
    document.querySelectorAll('#giudice-voti .vota-btn').forEach(b => {
      b.addEventListener('click', () => { assegnaGiudice(giudiceAperto, Number(b.dataset.v)); apriGiudice(giudiceAperto); });
    });
    const az = $('btn-giudice-azzera');
    if (az) az.addEventListener('click', () => { assegnaGiudice(giudiceAperto, null); apriGiudice(giudiceAperto); });
    const gc = $('btn-giudice-chiudi');
    if (gc) gc.addEventListener('click', () => $('modal-giudice').classList.remove('show'));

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
    if (bq) bq.addEventListener('click', () => $('modal-qr').classList.remove('show'));

    const bc2 = $('btn-gara-codice');
    if (bc2) bc2.addEventListener('click', () => {
      const inp = $('gara-codice');
      const v = inp ? inp.value.trim().toUpperCase() : '';
      const m = v.match(/-(\d)$/);
      if (!m) { TX('Codice non valido: deve finire con -1 … -5.', 2600); return; }
      const e = Math.max(1, Math.min(5, Number(m[1])));
      aggiungiVoto(e, { silenzioso: false });
      if (inp) inp.value = '';
      TX('Voto amico registrato: ' + (EMOJI[e] || e), 2200);
    });

    const bv = $('btn-gara-verdetto');
    if (bv) bv.addEventListener('click', mostraVerdetto);
    const bs = $('btn-verdetto-salva');
    if (bs) bs.addEventListener('click', salvaVerdetto);
    const bvc = $('btn-verdetto-chiudi');
    if (bvc) bvc.addEventListener('click', () => $('modal-verdetto').classList.remove('show'));

    ['modal-giudice', 'modal-qr', 'modal-verdetto'].forEach(id => {
      const m = $(id);
      if (m) m.addEventListener('click', e => { if (e.target === m) m.classList.remove('show'); });
    });

    document.querySelectorAll('#vota-emoji .vota-btn').forEach(b => {
      b.addEventListener('click', () => registraVoto(Number(b.dataset.e)));
    });
    const br = $('btn-vota-ricarica');
    if (br) br.addEventListener('click', () => {
      const info = modalitaVoto();
      if (info) busInvia({ tipo: 'voto', e: (LS.get('palco-voti', {})[info.token] || {}).e, token: info.token });
      TX('Voto inviato di nuovo', 1800);
    });

    /* la TV che mostra il palco raccoglie i voti del pubblico */
    busConnetti();
  }

  carica();
  window.GARA = GARA;
  window.EXTRA = window.EXTRA || {};
  window.EXTRA.GARA = GARA;
  window.EXTRA.apriQR = apriQR;
  window.EXTRA.verdetto = mostraVerdetto;

  let fatto = false;
  function avvia() {
    if (fatto) return;
    fatto = true;
    try {
      avviaVoto();                    // imposta la schermata se ?vota=…
      bind();                         // collega anche i bottoni del voto
    } catch (e) { console.error(e); }
  }
  if (document.body) avvia();
  else if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', avvia);
  else avvia();
})();
