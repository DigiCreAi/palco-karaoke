/* ============================================================
 * PALCO — Licenza (Free / Pro) e account facoltativo
 *
 * Regole del prodotto:
 *  - Free: un'interfaccia, solo modalità Normale.
 *  - Pro: tutto sbloccato (duetto, sfide, presentatore, temi…).
 *  - Tutti hanno 7 giorni di prova Pro gratuita al primo avvio.
 *  - L'account è FACOLTATIVO: serve solo per tenere in memoria
 *    sfide, canzoni, performance e per portare la Pro su più
 *    dispositivi. Senza account tutto funziona lo stesso.
 *
 * Attivazione Pro: codice (PALCO-XXXX-XXXX-XXXX) rilasciato
 * all'acquisto dal sito; la validazione è offline.
 * ============================================================ */
(function () {
  'use strict';

  const K = 'palco_licenza_v1';
  const GIORNI_TRIAL = 7;
  const SEGRETO = 'palco-codici-2026-v1';   // per il checksum dei codici

  function leggi() {
    try { return JSON.parse(localStorage.getItem(K) || '{}'); } catch (e) { return {}; }
  }
  function scrivi(d) {
    try { localStorage.setItem(K, JSON.stringify(d)); } catch (e) { /* noop */ }
    aggiornaUI();
    document.dispatchEvent(new CustomEvent('palco:licenza'));
  }

  /* ---- stato ---- */
  function stato() {
    const d = leggi();
    const now = Date.now();
    /* trial: parte da solo al primo avvio */
    if (!d.trialFine && !d.proAttiva) {
      d.trialFine = now + GIORNI_TRIAL * 86400000;
      d.trialInizio = now;
      scrivi(d);
    }
    const trialAttivo = d.trialFine && now < d.trialFine;
    const pro = !!(d.proAttiva || trialAttivo);
    const giorniTrial = trialAttivo ? Math.ceil((d.trialFine - now) / 86400000) : 0;
    return {
      pro,
      tipo: d.proAttiva ? 'pro' : (trialAttivo ? 'trial' : 'free'),
      piano: d.piano || '',
      giorniTrial,
      email: d.email || '',
      attivataIl: d.proAttivaIl || 0
    };
  }

  /* Etichette dei piani (v95.37, prezzi confermati 30/12/2026):
     Casa 59 € una tantum (fondatori 39 €), Locale/DJ 149 € una tantum,
     Locale Pro 299 €/anno. pro1/pro3/eventi sono i nomi storici dei
     codici già generati in prova: restano riconosciuti, con etichetta
     aggiornata, per non invalidare nulla. */
  const PIANI = {
    casa: 'Licenza Casa · uso privato, fino a 3 dispositivi',
    'casa-fondatori': 'Licenza Casa fondatori · uso privato, fino a 3 dispositivi',
    locale: 'Licenza Locale / DJ · 1 sede',
    'locale-pro': 'Licenza Locale Pro · 1 sede, annuale',
    pro1: 'Licenza Casa · uso privato',
    pro3: 'Licenza Casa · uso privato, fino a 3 dispositivi',
    eventi: 'Licenza Locale / DJ · uso commerciale'
  };

  /* ---- checksum dei codici (validazione offline) ---- */
  async function sha(s) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
    return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
  }
  function normCodice(c) {
    return String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  }
  async function codiceValido(codice) {
    const c = normCodice(codice);
    if (c.length < 12) return false;
    const base = c.slice(0, -4);
    const check = c.slice(-4);
    const h = await sha(base + '|' + SEGRETO);
    return h.slice(0, 4).toUpperCase() === check;
  }
  /* v95.37 — NESSUN generatore di codici nel client: i codici si
     emettono solo lato server dopo un pagamento verificato.
     Qui resta solo la validazione offline del codice ricevuto. */

  async function attivaPro(codice, piano) {
    const pulito = normCodice(codice);
    if (!pulito) return { ok: false, msg: 'Incolla prima il codice ricevuto via email.' };
    if (pulito.length < 12) return { ok: false, msg: 'Codice troppo corto: copialo per intero, trattini inclusi o esclusi non importa.' };
    if (!(await codiceValido(codice))) {
      return { ok: false, msg: 'Codice non riconosciuto. Controlla di averlo copiato per intero; se il problema resta, scrivi a info@digicreai.com.' };
    }
    const d = leggi();
    d.proAttiva = true;
    d.proAttivaIl = Date.now();
    d.proCodice = normCodice(codice);
    /* Piano dichiarato all'acquisto: arriva da grazie.html (palco_piano_in_attesa)
       o dal parametro attuale. Default: Pro privata 1 dispositivo. */
    try {
      const inAttesa = localStorage.getItem('palco_piano_in_attesa') || '';
      const p = piano || inAttesa || d.piano || 'casa';
      d.piano = PIANI[p] ? p : 'casa';
      if (inAttesa) localStorage.removeItem('palco_piano_in_attesa');
    } catch (e) { d.piano = d.piano || 'casa'; }
    scrivi(d);
    return { ok: true, msg: 'Pro attivata! ' + (PIANI[d.piano] || '') + ' — tutto sbloccato.' };
  }

  function tornaFree() {
    const d = leggi();
    delete d.proAttiva; delete d.proAttivaIl; delete d.proCodice; delete d.piano;
    scrivi(d);
  }

  /* ---- account facoltativo (Supabase Auth, magic link) ---- */
  function sb() {
    try { return (window.ONLINE && window.ONLINE.sb) || (window.supabase && window._palcoSb) || null; } catch (e) { return null; }
  }
  async function accountInviaLink(email) {
    email = String(email || '').trim();
    if (!email || !/@/.test(email)) return { ok: false, msg: 'Inserisci un indirizzo email valido.' };
    try {
      let c = sb();
      if (!c && window.supabase && window.supabase.createClient && window.PALCO_SUPABASE) {
        c = window.supabase.createClient(window.PALCO_SUPABASE.url, window.PALCO_SUPABASE.key);
      }
      if (!c || !c.auth) return { ok: false, msg: 'Servizio account non disponibile in questo momento.' };
      const { error } = await c.auth.signInWithOtp({ email });
      if (error) return { ok: false, msg: error.message };
      const d = leggi(); d.email = email; scrivi(d);
      return { ok: true, msg: 'Ti ho inviato una email con il link di accesso: aprila per entrare.' };
    } catch (e) {
      return { ok: false, msg: 'Servizio account non disponibile in questo momento.' };
    }
  }
  async function accountStato() {
    try {
      const c = sb();
      if (!c || !c.auth) return null;
      const { data } = await c.auth.getUser();
      return data && data.user ? data.user.email : null;
    } catch (e) { return null; }
  }
  async function accountEsci() {
    try {
      const c = sb();
      if (c && c.auth) await c.auth.signOut();
    } catch (e) { /* noop */ }
    const d = leggi(); delete d.email; scrivi(d);
  }

  /* ---- UI nel pannello del menù ---- */
  function aggiornaUI() {
    const s = stato();
    const et = document.getElementById('lic-stato');
    if (et) {
      et.innerHTML = s.tipo === 'pro'
        ? '<b style="color:var(--stage-sung,#8BC34A)">PRO attiva</b> — ' + (PIANI[s.piano] || 'tutto sbloccato')
        : s.tipo === 'trial'
          ? `<b style="color:var(--accent,#4F8EF7)">Trial Pro</b> — ${s.giorniTrial} giorni rimanenti`
          : '<b>Free</b> — interfaccia base, modalità Normale';
    }
    const em = document.getElementById('lic-email');
    if (em) em.textContent = s.email ? ('Account: ' + s.email) : 'Nessun account (facoltativo)';
    /* Pro attiva: il campo del codice non serve più, sparisce (v84) */
    const pro = s.tipo === 'pro';
    ['lic-codice', 'lic-attiva', 'lic-codice2', 'lic-attiva2'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.style.display = pro ? 'none' : '';
    });
  }

  function bindUI() {
    aggiornaUI();
    /* attiva Pro: funziona sia dal pannello del menu' sia dal modale */
    [['lic-attiva', 'lic-codice', 'lic-msg'], ['lic-attiva2', 'lic-codice2', 'lic-msg2']].forEach(ids => {
      const b1 = document.getElementById(ids[0]);
      if (!b1) return;
      b1.addEventListener('click', async () => {
        const inp = document.getElementById(ids[1]);
        const r = await attivaPro(inp && inp.value);
        const out = document.getElementById(ids[2]);
        if (out) { out.setAttribute('role', 'status'); out.setAttribute('aria-live', 'polite'); out.textContent = r.msg; }
        if (r.ok && inp) { inp.value = ''; const m = document.getElementById('modal-licenza'); if (m) m.classList.remove('show'); }
      });
    });
    const b2 = document.getElementById('lic-login');
    if (b2) b2.addEventListener('click', async () => {
      const inp = document.getElementById('lic-email-in');
      const r = await accountInviaLink(inp && inp.value);
      const out = document.getElementById('lic-msg');
      if (out) out.textContent = r.msg;
      if (r.ok) aggiornaUI();
    });
    const b3 = document.getElementById('lic-esci');
    if (b3) b3.addEventListener('click', async () => {
      await accountEsci();
      aggiornaUI();
      const out = document.getElementById('lic-msg');
      if (out) out.textContent = 'Uscito dall\'account.';
    });
  }

  /* ---- gate per le funzioni Pro ----
     Usa richiediPro('nome funzione') nelle parti premium:
     restituisce true se si può procedere, altrimenti mostra
     il pannello e fa partire la richiesta di upgrade. */
  function richiediPro(nomeFunzione) {
    const s = stato();
    if (s.pro) return true;
    const m = document.getElementById('modal-licenza');
    if (m) {
      m.classList.add('show');
      const t = document.getElementById('lic-funzione');
      if (t) t.textContent = '«' + (nomeFunzione || 'questa funzione') + '» è una funzione Pro.';
      aggiornaUI();
    }
    return false;
  }

  window.PALCO_LICENZA = {
    stato, attivaPro, tornaFree, codiceValido,
    accountInviaLink, accountStato, accountEsci, richiediPro, aggiornaUI
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindUI);
  else bindUI();
})();
