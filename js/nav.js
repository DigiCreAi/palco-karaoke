/* ============================================================
 * PALCO — navigazione: barra in basso (Home · Lab · Gioca · Menù),
 * menù laterale e tendina di gioco.
 * Serve prima di app.js così i bottoni hanno sempre una funzione.
 * ============================================================ */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);

  function toast(msg, ms) {
    const api = window.PALCO;
    if (api && api.toast) { api.toast(msg, ms); return; }
    const t = $('toast');
    if (t) { t.textContent = msg; t.classList.add('show'); }
  }

  /* ---------------- menù laterale ---------------- */
  function apriMenu() {
    const m = $('menu');
    if (m) { m.hidden = false; m.classList.add('show'); }
    const g = $('gioca');
    if (g) { g.hidden = true; }
    segnaAttivo('menu');
  }
  function chiudiMenu() {
    const m = $('menu');
    if (m) { m.hidden = true; m.classList.remove('show'); }
    segnaAttivo('');
  }

  /* ---------------- tendina Gioca ---------------- */
  function apriGioca() {
    const g = $('gioca');
    if (g) { g.hidden = false; g.classList.add('show'); }
    /* v95.38 telecomando/tastiera: focus sulla prima scelta */
    setTimeout(() => { const f = document.querySelector('#gioca .gioca-item'); if (f) f.focus(); }, 30);
    const m = $('menu');
    if (m) { m.hidden = true; m.classList.remove('show'); }
    const c = $('gioca-codice');
    if (c) c.value = '';
    segnaAttivo('gioca');
  }
  function chiudiGioca() {
    const g = $('gioca');
    if (g) { g.hidden = true; g.classList.remove('show'); }
    segnaAttivo('');
  }

  /* ---------------- segna il tab attivo ---------------- */
  function segnaAttivo(quale) {
    document.querySelectorAll('#tabbar .tab').forEach(t => {
      t.classList.toggle('on', t.id === quale);
    });
  }

  /* ---------------- modalità di sfida (locale) ---------------- */
  const MODALITA_NOMI = {
    normale: 'Normale',
    tutti: 'Tutti contro tutti',
    duello: '1 contro 1',
    squadre: 'A squadre',
  };
  /* I punti li tiene GARA (tutti giudici); il menù non li duplica. */
  const SFIDA = {
    modalita: 'normale',
    punti: {},          // usato solo se GARA non è ancora caricato
    get(m) { if (m) this.modalita = m; return this.modalita; },
    set(m) {
      if (!MODALITA_NOMI[m]) m = 'normale';
      this.modalita = m;
      renderModalita();
      toast('Modalità: ' + MODALITA_NOMI[m], 2200);
    },
    addPunti(id, pt) {
      const g = gara();
      if (g) { g.punti[id] = (g.punti[id] || 0) + (pt || 0); }
      else { this.punti[id] = (this.punti[id] || 0) + (pt || 0); }
      renderClassifica();
    },
    azzera() {
      const g = gara();
      if (g && window.EXTRA && window.EXTRA.azzeraPunti) {
        window.EXTRA.azzeraPunti();   /* azzera anche i giudici e ritorna la classifica */
      } else if (g) {
        g.punti = {}; g.giudici = {};
      } else { this.punti = {}; }
      renderClassifica();
      toast('Punti della sfida azzerati', 2000);
    },
  };
  function gara() { return (window.EXTRA && window.EXTRA.GARA) || null; }
  /* funzioni per l'esterno: così non serve leggere SFIDA da un'altra parte */
  function impostaSfida(mode, cantanti) {
    if (MODALITA_NOMI[mode]) SFIDA.modalita = mode;
    if (Array.isArray(cantanti)) SFIDA.cantanti = cantanti.slice();
    renderModalita();
  }
  function nomiSfida() {
    return Array.isArray(SFIDA.cantanti) && SFIDA.cantanti.length ? SFIDA.cantanti.slice() : [];
  }
  function puntiSorgente() {
    const g = gara();
    return g ? g.punti : SFIDA.punti;
  }

  function renderModalita() {
    document.querySelectorAll('#sfida-modalita .seg-btn').forEach(b => {
      b.classList.toggle('on', b.dataset.sf === SFIDA.modalita);
    });
    renderClassifica();
  }
  function renderClassifica() {
    const classBox = $('sfida-class');
    if (!classBox) return;
    const pts = puntiSorgente();
    const ids = Object.keys(pts).sort((a, b) => (pts[b] || 0) - (pts[a] || 0));
    if (!ids.length) { classBox.innerHTML = '<div class="hint">Ancora nessun punto.</div>'; return; }
    classBox.innerHTML = '';
    ids.forEach((id, i) => {
      const row = document.createElement('div');
      row.className = 'class-row';
      const nome = document.createElement('span');
      nome.className = 'class-nome';
      nome.textContent = (i + 1) + '. ' + id;
      const pt = document.createElement('span');
      pt.className = 'class-punti';
      pt.textContent = pts[id] || 0;
      row.appendChild(nome); row.appendChild(pt);
      classBox.appendChild(row);
    });
  }

  /* ---------------- online ---------------- */
  function onlineAttivo() {
    return !!(window.ONLINE);
  }
  function apriOnline() {
    const api = window.PALCO;
    if (api && api.showScreen) api.showScreen('online');
    chiudiGioca();
  }
  async function entraCodice() {
    const c = $('gioca-codice');
    const cod = c ? c.value.trim() : '';
    if (!cod) { toast('Scrivi il codice della stanza.', 2200); return; }
    if (window.ONLINE) await window.ONLINE.entra(cod, '');
    chiudiGioca();
  }

  /* Accende/spegne la gara dal livello di nav: il cambio deve arrivare
     anche ai listener di gara.js (che ascoltano l'evento change). */
  function impostaGara(on) {
    const cg = $('ctl-gara');
    if (!cg) return;
    cg.checked = !!on;
    cg.dispatchEvent(new Event('change', { bubbles: true }));
  }

  /* ---------------- bind ---------------- */
  function bind() {
    /* tabbar */
    document.querySelectorAll('#tabbar .tab').forEach(t => {
      t.addEventListener('click', () => {
        const id = t.id;
        if (id === 'tab-home') {
          const api = window.PALCO;
          if (api && api.showScreen) api.showScreen('home');
          segnaAttivo('tab-home');
          return;
        }
        if (id === 'tab-lab') {
          const api = window.PALCO;
          if (api && api.showScreen) api.showScreen('sync');
          segnaAttivo('tab-lab');
          return;
        }
        if (id === 'tab-gioca') { apriGioca(); return; }
        if (id === 'tab-menu') { apriMenu(); return; }
      });
    });

    /* home: menù, tendina, temi */
    const bm = $('btn-menu');
    if (bm) bm.addEventListener('click', apriMenu);
    const bg = $('btn-gioca');
    if (bg) bg.addEventListener('click', apriGioca);
    const bt = $('btn-temi');
    if (bt) bt.addEventListener('click', () => { const api = window.PALCO; if (api && api.apriTemi) api.apriTemi(); });

    /* palco: menù */
    const bmp = $('btn-menu-palco');
    if (bmp) bmp.addEventListener('click', apriMenu);

    /* menù: chiusura */
    const bmc = $('btn-menu-chiudi');
    if (bmc) bmc.addEventListener('click', chiudiMenu);
    const bmb = $('menu-backdrop');
    if (bmb) bmb.addEventListener('click', chiudiMenu);

    /* menù: palco */
    const rec = $('mn-rec');
    if (rec) rec.addEventListener('click', () => { chiudiMenu(); const api = window.PALCO; if (api && api.toggleRec) api.toggleRec(); });
    const foto = $('mn-foto');
    if (foto) foto.addEventListener('click', () => { chiudiMenu(); const api = window.PALCO; if (api && api.scattaFoto) api.scattaFoto(); });
    const cast = $('mn-cast');
    if (cast) cast.addEventListener('click', () => {
      chiudiMenu();
      const m = $('modal-cast');
      if (m) m.classList.add('show');
      const api = window.PALCO_CAST;
      if (api && api.azione) api.azione();
    });
    const cam = $('mn-camera');
    if (cam) cam.addEventListener('click', () => {
      chiudiMenu();
      const api = window.PALCO;
      if (api && api.toggleCamera) api.toggleCamera();
    });
    const full = $('mn-full');
    if (full) full.addEventListener('click', () => {
      chiudiMenu();
      const el = document.documentElement;
      if (document.fullscreenElement) document.exitFullscreen && document.exitFullscreen();
      else el.requestFullscreen && el.requestFullscreen().catch(() => toast('Schermo intero non disponibile.'));
    });

    /* menù: sfida */
    document.querySelectorAll('#sfida-modalita .seg-btn').forEach(b => {
      b.addEventListener('click', () => SFIDA.set(b.dataset.sf));
    });
    const az = $('btn-sfida-azzera');
    if (az) az.addEventListener('click', () => SFIDA.azzera());

    /* menù: voci applicazione */
    const ms = $('mn-serata');
    if (ms) ms.addEventListener('click', () => {
      chiudiMenu();
      if (window.EXTRA && window.EXTRA.apriSerata) window.EXTRA.apriSerata();
    });
    const mt2 = $('mn-temi');
    if (mt2) mt2.addEventListener('click', () => {
      chiudiMenu();
      const api = window.PALCO;
      if (api && api.apriTemi) api.apriTemi();
    });
    const mf2 = $('mn-font');
    if (mf2) mf2.addEventListener('click', () => {
      chiudiMenu();
      const api = window.PALCO;
      if (api && api.apriFont) api.apriFont();
    });
    const ma = $('mn-agg');
    if (ma) ma.addEventListener('click', () => {
      const api = window.PALCO;
      if (api && api.aggiornaApp) api.aggiornaApp();
      else toast('Versione ' + ((window.PALCO && window.PALCO.VERSIONE) || ''), 2000);
    });

    /* tendina Gioca */
    const gbc = $('gioca-backdrop');
    if (gbc) gbc.addEventListener('click', chiudiGioca);
    const gcc = $('gioca-chiudi');
    if (gcc) gcc.addEventListener('click', chiudiGioca);

    document.querySelectorAll('#gioca .gioca-item[data-locale]').forEach(b => {
      b.addEventListener('click', () => {
        const m = b.dataset.locale;
        chiudiGioca();
        /* apre la pagina «Prepara la serata»: lì si decide la modalità,
           il catalogo e chi canta */
        if (window.PALCO_SETUP && window.PALCO_SETUP.apriSetup) window.PALCO_SETUP.apriSetup(m);
        else { SFIDA.set(m); impostaGara(m !== 'normale'); }
      });
    });
    document.querySelectorAll('#gioca .gioca-item[data-online]').forEach(b => {
      b.addEventListener('click', () => {
        if (!onlineAttivo()) { toast('Modalità online non configurata.', 2600); return; }
        const tipo = b.dataset.online;   /* pubblica | privata */
        document.querySelectorAll('#crea-tipo .seg-btn').forEach(x => {
          x.classList.toggle('on', x.dataset.t === tipo);
        });
        chiudiGioca();
        const api = window.PALCO;
        if (api && api.showScreen) api.showScreen('online');
        setTimeout(() => {
          const mc = $('modal-crea');
          if (mc) mc.classList.add('show');
        }, 260);
      });
    });
    /* v95.38: frecce + Esc nel menu Gioca */
    const gp = document.querySelector('#gioca .gioca-panel');
    if (gp) gp.addEventListener('keydown', e => {
      if (e.key === 'Escape') { chiudiGioca(); return; }
      if (!['ArrowDown','ArrowUp','ArrowRight','ArrowLeft'].includes(e.key)) return;
      const els = Array.from(gp.querySelectorAll('button:not([hidden]), input:not([type="checkbox"]), .gioca-opt')).filter(el => el.offsetParent !== null);
      const i = els.indexOf(document.activeElement.closest ? document.activeElement.closest('button,input,.gioca-opt') : document.activeElement);
      if (i < 0) return;
      e.preventDefault();
      const d = (e.key === 'ArrowDown' || e.key === 'ArrowRight') ? 1 : -1;
      const nx = els[(i + d + els.length) % els.length];
      const target = nx.matches('input,button') ? nx : (nx.querySelector('input') || nx);
      target.focus();
    });
    const ge = $('gioca-entra');
    if (ge) ge.addEventListener('click', entraCodice);
    const gc = $('gioca-codice');
    if (gc) gc.addEventListener('keydown', e => { if (e.key === 'Enter') entraCodice(); });
  }

  /* ---------------- avvio ---------------- */
  function aggiornaBadge() {
    /* V39 fix: prima il fallback era la stringa 'v36' e restava visibile anche
       quando l'app era già la versione nuova — il badge si aggiorna solo quando
       window.PALCO è pronto, altrimenti ritenta. */
    const P = window.PALCO;
    const hv = $('hero-vers');
    const ma = $('mn-agg');
    if (!P || !P.VERSIONE) {
      if (hv && !hv.dataset.pronto) hv.textContent = '···';
      return false;
    }
    const v = String(P.VERSIONE).replace(/^v/i, 'v');
    if (hv) { hv.textContent = v; hv.dataset.pronto = '1'; }
    if (ma) ma.textContent = 'Aggiorna · ' + v;
    return true;
  }
  function avvia() {
    bind();
    if (!aggiornaBadge()) {
      let tentativi = 0;
      const t = setInterval(() => {
        if (aggiornaBadge() || ++tentativi > 50) clearInterval(t);
      }, 200);
    }
    renderModalita();
    const s = (function () {
      try { return JSON.parse(localStorage.getItem('palco-sfida') || 'null'); } catch (e) { return null; }
    })();
    if (s && MODALITA_NOMI[s.modalita]) SFIDA.modalita = s.modalita;
    renderModalita();
    setInterval(() => {
      try { localStorage.setItem('palco-sfida', JSON.stringify({ modalita: SFIDA.modalita })); } catch (e) {}
    }, 1000);
  }
  if (document.body) avvia();
  else document.addEventListener('DOMContentLoaded', avvia);

  window.PALCO_NAV = { apriMenu, chiudiMenu, apriGioca, chiudiGioca, SFIDA, MODALITA_NOMI, renderModalita, renderClassifica, segnaAttivo, impostaGara, impostaSfida, nomiSfida };
})();
