/* ============================================================
 * PALCO — stanze online (Supabase)
 * Stanze pubbliche e private con codice d'invito, presenza,
 * chat, voti in tempo reale, videochiamata WebRTC (video
 * facoltativo: si può partecipare anche senza mostrarsi) e
 * modalità di sfida decisa dentro la stanza: squadre, tutti
 * contro tutti o 1 contro 1, con punteggi.
 * Il backend è https://gjcjuqegdpwzbhqyjdwl.supabase.co
 * ============================================================ */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const CFG = window.PALCO_SUPABASE || null;
  const STUN = [{ urls: 'stun:stun.l.google.com:19302' }];
  const MAXPEER = 8;

  const O = {
    sb: null,
    stanza: null,
    canale: null,
    id: 'p' + Math.random().toString(36).slice(2, 9),
    mioPid: null,
    nome: '',
    casa: '',
    video: false,
    stream: null,
    peers: {},
    part: {},
    voti: {},
    chat: [],
    punti: {},
    squadre: [],
    modalita: 'tutti',
    individuale: {},
    _puntiTimer: null,
    ultimoMexId: null,
  };

  const EMOJI = { 5: '\u{2764}\u{FE0F}', 10: '\u{1F525}', 3: '\u{1F44D}', 1: '\u{1F44E}' };

  function TX(m, ms) {
    const api = window.PALCO;
    if (api && api.toast) { api.toast(m, ms); return; }
  }
  function getSb() {
    if (!CFG) return null;
    if (!window.supabase || !window.supabase.createClient) return null;
    if (!O.sb) O.sb = window.supabase.createClient(CFG.url, CFG.key);
    return O.sb;
  }
  function generaCodice() {
    const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let s = '';
    for (let i = 0; i < 6; i++) s += A[Math.floor(Math.random() * A.length)];
    return s;
  }
  function nomeUtente() {
    const inp = $('online-nome');
    const v = inp ? inp.value.trim() : '';
    if (v) { try { localStorage.setItem('palco-nome', v); } catch (e) {} return v; }
    try { return localStorage.getItem('palco-nome') || ''; } catch (e) { return ''; }
  }

  /* ---------------- stanze ---------------- */
  async function listaStanze() {
    const sb = getSb(); if (!sb) return;
    const box = $('online-lista');
    box.innerHTML = '<div class="hint">Caricamento…</div>';
    const { data, error } = await sb.from('palco_stanze')
      .select('*')
      .neq('tipo', 'privata')
      .order('created_at', { ascending: false })
      .limit(30);
    if (error) { box.innerHTML = '<div class="hint">Non riesco a leggere le stanze.</div>'; return; }
    if (!data || !data.length) {
      box.innerHTML = '<div class="hint">Nessuna stanza pubblica aperta. Creane una tu.</div>';
      return;
    }
    box.innerHTML = '';
    data.forEach(st => {
      const row = document.createElement('button');
      row.className = 'online-row';
      const n = (st.max_persone || 20);
      row.innerHTML = '<span class="online-nome"></span>' +
        '<span class="online-tipo">' + (st.tipo === 'privata' ? 'Privata' : 'Pubblica') + '</span>' +
        '<span class="online-meta">' + (st.brano ? ' · ' + st.brano : '') + '</span>';
      row.querySelector('.online-nome').textContent = st.nome || st.codice;
      row.addEventListener('click', () => entra(st.codice, nomeUtente()));
      box.appendChild(row);
    });
  }

  async function creaStanza() {
    const sb = getSb(); if (!sb) return;
    const nome = ($('crea-nome').value || '').trim() || 'Stanza di ' + (nomeUtente() || 'PALCO');
    const segOn = document.querySelector('#crea-tipo .seg-btn.on');
    const tipo = (segOn && segOn.dataset && segOn.dataset.t) ? segOn.dataset.t : 'pubblica';
    const brano = ($('crea-brano').value || '').trim();
    let st = null;
    for (let i = 0; i < 5 && !st; i++) {
      const codice = generaCodice();
      const { data, error } = await sb.from('palco_stanze')
        .insert({ codice: codice, nome: nome, tipo: tipo, brano: brano, proprietario: nomeUtente(), max_persone: 8 })
        .select().single();
      if (data) st = data;
      else if (i === 4) { TX('Non riesco a creare la stanza.', 3000); return; }
    }
    $('modal-crea').classList.remove('show');
    await entra(st.codice, nomeUtente());
  }

  async function entra(codice, nome) {
    const sb = getSb(); if (!sb) return;
    codice = String(codice || '').trim().toUpperCase();
    if (!codice) { TX('Scrivi il codice della stanza.', 2400); return; }
    nome = (nome || nomeUtente() || 'Ospite').slice(0, 18);
    const { data, error } = await sb.from('palco_stanze').select('*').eq('codice', codice).maybeSingle();
    if (error || !data) { TX('Stanza non trovata: controlla il codice.', 3000); return; }
    O.stanza = data;
    O.nome = nome;
    O.casa = '';
    O.voti = {};
    O.chat = [];
    O.punti = {};
    O.individuale = {};
    O.modalita = 'tutti';
    /* partecipante: pulisco i fantasmi e mi inserisco */
    try {
      await sb.from('palco_partecipanti').delete().eq('stanza', data.id)
        .lt('joined_at', new Date(Date.now() - 90000).toISOString());
    } catch (e) { /* noop */ }
    try {
      const { data: riga } = await sb.from('palco_partecipanti')
        .insert({ stanza: data.id, nome: nome, casa: '', video: false })
        .select().single();
      if (riga) O.mioPid = riga.id;
    } catch (e) { /* noop */ }
    const api = window.PALCO;
    if (api && api.showScreen) api.showScreen('room');
    $('room-titolo').textContent = data.nome || ('Stanza ' + data.codice);
    $('room-codice').textContent = 'Codice ' + data.codice + (data.brano ? ' · ' + data.brano : '');
    await apriCanale();
    caricaVoti();
    caricaChat();
    if (data.stato && typeof data.stato === 'object') {
      O.modalita = data.stato.modalita || 'tutti';
      O.punti = data.stato.punti || {};
      O.individuale = data.stato.individuale || {};
      O.squadre = Array.isArray(data.stato.squadre)
        ? data.stato.squadre.map(x => ({ id: x.id, nome: x.nome, colore: x.colore, punti: x.punti || 0 }))
        : [];
    }
    if (O.modalita !== 'tutti' && !O.squadre.length) {
      O.squadre = (O.modalita === 'duello')
        ? [{ id: 'A', nome: 'Cantante A', colore: '#38bdf8', punti: 0 }, { id: 'B', nome: 'Cantante B', colore: '#ff7a9c', punti: 0 }]
        : [{ id: 'S1', nome: 'Squadra 1', colore: '#38bdf8', punti: 0 }, { id: 'S2', nome: 'Squadra 2', colore: '#ff7a9c', punti: 0 }];
      salvaStato();
    }
    renderModalita();
    TX('Sei entrato in «' + (data.nome || data.codice) + '»', 2200);
  }

  async function esci() {
    const sb = getSb();
    if (sb && O.stanza && O.mioPid) {
      try { await sb.from('palco_partecipanti').delete().eq('id', O.mioPid); } catch (e) {}
    }
    try { if (O.canale) { O.canale.unsubscribe(); } } catch (e) {}
    chiudiTuttiIPeer();
    fermaVideo();
    O.stanza = null; O.canale = null; O.part = {};
    const api = window.PALCO;
    if (api && api.showScreen) api.showScreen('online');
    listaStanze();
  }

  /* ---------------- canale ---------------- */
  async function apriCanale() {
    const sb = getSb(); if (!sb || !O.stanza) return;
    O.canale = sb.channel('room:' + O.stanza.codice);
    O.canale.on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'palco_partecipanti', filter: 'stanza=eq.' + O.stanza.id }, r => {
      if (r && r.new) aggiungiPart(r.new);
    });
    O.canale.on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'palco_partecipanti', filter: 'stanza=eq.' + O.stanza.id }, r => {
      if (r && r.old) togliPart(r.old.id);
    });
    O.canale.on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'palco_partecipanti', filter: 'stanza=eq.' + O.stanza.id }, r => {
      if (r && r.new && O.part[r.new.id]) {
        O.part[r.new.id].casa = r.new.casa;
        O.part[r.new.id].video = r.new.video;
        renderPart(); renderSquadre(); renderClassifica();
      }
    });
    O.canale.on('broadcast', { event: 'video' }, e => {
      if (e && e.payload && O.part[e.payload.pid]) { O.part[e.payload.pid].video = e.payload.video; renderPart(); renderSquadre(); renderClassifica(); }
    });
    O.canale.on('broadcast', { event: 'chat' }, e => {
      if (e && e.payload) { O.chat.push(e.payload); renderChat(); }
    });
    O.canale.on('broadcast', { event: 'voto' }, e => {
      if (e && e.payload) { aggiungiVoto(e.payload.e, e.payload.nome); }
    });
    O.canale.on('broadcast', { event: 'stato' }, e => {
      if (e && e.payload) {
        O.modalita = e.payload.modalita || 'tutti';
        O.punti = e.payload.punti || {};
        O.individuale = e.payload.individuale || {};
        if (Array.isArray(e.payload.squadre)) {
          O.squadre = e.payload.squadre.map(x => ({ id: x.id, nome: x.nome, colore: x.colore, punti: x.punti || 0 }));
        }
        renderModalita();
      }
    });
    O.canale.on('broadcast', { event: 'segnale' }, e => { if (e && e.payload) segnale(e.payload); });
    O.canale.on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'palco_voti', filter: 'stanza=eq.' + O.stanza.id }, r => {
      if (r && r.new && r.new.token !== O.id) aggiungiVoto(r.new.emoji, r.new.token || '');
    });
    O.canale.on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'palco_messaggi', filter: 'stanza=eq.' + O.stanza.id }, r => {
      if (r && r.new && r.new.id !== O.ultimoMexId) { O.chat.push({ nome: r.new.nome, testo: r.new.testo, ts: r.new.created_at }); renderChat(); }
    });
    O.canale.subscribe((status, err) => {
      if (window.PALCO_DEBUG) console.log('[palco] canale', status, err || '');
    });
    caricaPartecipanti();
    setInterval(() => heartbeat(), 45000);
  }

  async function caricaPartecipanti() {
    const sb = getSb(); if (!sb || !O.stanza) return;
    const { data } = await sb.from('palco_partecipanti').select('*').eq('stanza', O.stanza.id).limit(100);
    O.part = {};
    (data || []).forEach(r => { O.part[r.id] = { pid: r.id, nome: r.nome, casa: r.casa, video: r.video }; });
    renderPart(); renderSquadre(); renderClassifica();
    if (O.video) {
      Object.keys(O.part).forEach(pid => { if (String(pid) !== String(O.mioPid)) creaPeer(pid); });
    }
  }
  function aggiungiPart(r) {
    if (!r) return;
    if (r.id === O.mioPid) return;
    O.part[r.id] = { pid: r.id, nome: r.nome, casa: r.casa, video: r.video };
    renderPart(); renderSquadre(); renderClassifica();
    if (O.video && !O.peers[r.id]) creaPeer(r.id);
  }
  function togliPart(pid) {
    if (O.part[pid]) delete O.part[pid];
    try { if (O.peers[pid]) { O.peers[pid].pc.close(); delete O.peers[pid]; } } catch (e) {}
    const v = $('video-' + pid); if (v && v.closest('.video-cell')) v.closest('.video-cell').remove();
    renderPart(); renderSquadre(); renderClassifica();
  }
  async function heartbeat() {
    const sb = getSb(); if (!sb || !O.stanza || !O.mioPid) return;
    try { await sb.from('palco_partecipanti').update({ joined_at: new Date().toISOString() }).eq('id', O.mioPid); } catch (e) {}
  }

  function renderPart() {
    const box = $('room-partecipanti');
    const lista = Object.keys(O.part).map(k => O.part[k]);
    $('room-n').textContent = String(lista.length);
    if (!lista.length) { box.innerHTML = '<div class="hint">Solo tu, per ora.</div>'; renderSquadre(); renderClassifica(); return; }
    box.innerHTML = '';
    lista.forEach(m => {
      const row = document.createElement('div');
      row.className = 'room-row';
      let badge = '';
      if (m.casa && trovaSquadra(m.casa)) {
        const sq = trovaSquadra(m.casa);
        badge = '<span class="casa-badge" style="background:' + sq.colore + '22;color:' + sq.colore + '">' + (sq.nome || m.casa) + '</span>';
      }
      const cam = m.video ? '<span class="cam-on" title="Video accesa">●</span>' : '<span class="cam-off" title="Senza video">○</span>';
      row.innerHTML = '<span class="room-nome"></span>' + badge + cam;
      row.querySelector('.room-nome').textContent = m.nome + (m.pid === O.mioPid ? ' (tu)' : '');
      box.appendChild(row);
    });
    renderSquadre();
  }

  /* ---------------- voti ---------------- */
  async function caricaVoti() {
    const sb = getSb(); if (!sb || !O.stanza) return;
    const { data } = await sb.from('palco_voti').select('emoji').eq('stanza', O.stanza.id).limit(2000);
    O.voti = {};
    (data || []).forEach(v => { O.voti[v.emoji] = (O.voti[v.emoji] || 0) + 1; });
    renderVoti();
  }
  function aggiungiVoto(e, nome) {
    e = Number(e);
    if (!EMOJI[e]) return;
    O.voti[e] = (O.voti[e] || 0) + 1;
    renderVoti();
    if (nome) TX(nome + ' ha votato ' + (EMOJI[e] || e), 1800);
  }
  function renderVoti() {
    const box = $('room-voti');
    const parti = [];
    [5, 10, 3, 1].forEach(e => {
      const n = O.voti[e] || 0;
      if (n) parti.push('<span class="voto-chip">' + EMOJI[e] + ' ' + n + '</span>');
    });
    let bottoni = '<div class="voto-btns">';
    const VOTI = [5, 10, 3, 1];
    VOTI.forEach(e => bottoni += '<button class="voto-btn" data-e="' + e + '">' + (EMOJI[e] || e) + '</button>');
    bottoni += '</div>';
    box.innerHTML = bottoni + (parti.length ? parti.join('') : "<div class=\"hint\">Tocca un'emoji per votare.</div>");
  }
  async function inviaVoto(e) {
    const sb = getSb(); if (!sb || !O.stanza) return;
    try {
      await sb.from('palco_voti').insert({ stanza: O.stanza.id, brano: O.stanza.brano || '', emoji: Number(e), token: O.id });
      aggiungiVoto(e, '');
    } catch (err) { TX('Voto non inviato.', 2200); }
  }

  /* ---------------- chat ---------------- */
  async function caricaChat() {
    const sb = getSb(); if (!sb || !O.stanza) return;
    const { data } = await sb.from('palco_messaggi').select('*').eq('stanza', O.stanza.id)
      .order('created_at', { ascending: false }).limit(50);
    O.chat = (data || []).reverse();
    renderChat();
  }
  function renderChat() {
    const box = $('room-chat');
    if (!box) return;
    box.innerHTML = '';
    O.chat.slice(-50).forEach(m => {
      const row = document.createElement('div');
      row.className = 'mex';
      row.innerHTML = '<b></b><span></span>';
      row.querySelector('b').textContent = (m.nome || 'Ospite') + ':';
      row.querySelector('span').textContent = m.testo;
      box.appendChild(row);
    });
    box.scrollTop = box.scrollHeight;
  }
  async function inviaMessaggio() {
    const inp = $('room-mex');
    const t = inp ? inp.value.trim() : '';
    if (!t) return;
    const sb = getSb(); if (!sb || !O.stanza) return;
    if (inp) inp.value = '';
    try {
      const { data: mex } = await sb.from('palco_messaggi').insert({ stanza: O.stanza.id, nome: O.nome, testo: t.slice(0, 140) }).select().single();
      if (mex) O.ultimoMexId = mex.id;
      O.chat.push({ nome: O.nome, testo: t.slice(0, 140) });
      renderChat();
    } catch (e) { TX('Messaggio non inviato.', 2200); }
  }

  /* ---------------- squadre ---------------- */
  const COLORI_SQUADRA = ['#38bdf8', '#ff7a9c', '#ffd166', '#7CFC9A', '#b98cff', '#ff9f6e', '#5eead4', '#f472b6'];
  function contaSquadra(id) {
    return Object.keys(O.part).filter(k => O.part[k].casa === id).length;
  }
  function trovaSquadra(id) {
    return O.squadre.find(s => s.id === id) || null;
  }
  /* ---------------- modalità di sfida ----------------
     Si decide DENTRO la stanza: squadre, tutti contro tutti o 1 contro 1.
     Il conduttore (e tutti gli altri) possono cambiarla quando vogliono. */
  const MODALITA = { squadre: 'Squadre', tutti: 'Tutti contro tutti', duello: '1 contro 1' };
  function nomeModalita(m) { return MODALITA[m] || MODALITA.tutti; }
  async function salvaStato() {
    const sb = getSb(); if (!sb || !O.stanza) return;
    const stato = {
      modalita: O.modalita || 'tutti',
      punti: O.punti || {},
      individuale: O.individuale || {},
      squadre: (O.squadre || []).map(s => ({ id: s.id, nome: s.nome, colore: s.colore, punti: s.punti || 0 })),
    };
    try { await sb.from('palco_stanze').update({ stato: stato }).eq('id', O.stanza.id); } catch (e) {}
    if (O.canale) O.canale.send({ type: 'broadcast', event: 'stato', payload: stato });
  }
  async function impostaModalita(m) {
    if (!MODALITA[m]) m = 'tutti';
    O.modalita = m;
    if (m !== 'tutti' && !O.squadre.length) {
      O.squadre = (m === 'duello')
        ? [{ id: 'A', nome: 'Cantante A', colore: '#38bdf8', punti: 0 }, { id: 'B', nome: 'Cantante B', colore: '#ff7a9c', punti: 0 }]
        : [{ id: 'S1', nome: 'Squadra 1', colore: '#38bdf8', punti: 0 }, { id: 'S2', nome: 'Squadra 2', colore: '#ff7a9c', punti: 0 }];
    }
    if (m === 'duello' && O.squadre.length > 2) O.squadre = O.squadre.slice(0, 2);
    renderModalita();
    salvaStato();
    TX('Modalità della sfida: ' + nomeModalita(m), 2200);
  }
  function renderModalita() {
    const m = O.modalita || 'tutti';
    document.querySelectorAll('#room-mode .seg-btn').forEach(b => b.classList.toggle('on', b.dataset.m === m));
    const cardCase = $('room-case-card');
    const cardCl = $('room-classifica');
    if (cardCase) cardCase.hidden = (m !== 'squadre' && m !== 'duello');
    if (cardCl) cardCl.hidden = (m !== 'tutti');
    const riga = $('squadra-crea-riga');
    if (riga) riga.style.display = (m === 'duello') ? 'none' : '';
    const tit = $('room-case-title');
    if (tit) tit.textContent = (m === 'duello') ? 'I due cantanti' : 'Squadre';
    renderSquadre();
    renderClassifica();
  }
  function renderClassifica() {
    const box = $('room-classifica-list');
    if (!box) return;
    const lista = Object.keys(O.part).map(pid => ({
      pid: pid, nome: O.part[pid].nome, punti: O.individuale[pid] || 0,
      io: String(pid) === String(O.mioPid),
    }));
    lista.sort((a, b) => b.punti - a.punti);
    if (!lista.length) { box.innerHTML = '<div class="hint">Ancora nessun punto.</div>'; return; }
    box.innerHTML = '';
    lista.forEach((x, i) => {
      const row = document.createElement('div');
      row.className = 'class-row';
      row.innerHTML = '<span class="class-pos"></span><span class="class-nome"></span><b></b>';
      row.querySelector('.class-pos').textContent = String(i + 1);
      row.querySelector('.class-nome').textContent = x.nome + (x.io ? ' (tu)' : '');
      row.querySelector('b').textContent = String(x.punti);
      box.appendChild(row);
    });
  }
  function renderSquadre() {
    const box = $('room-squadre');
    if (!box) return;
    box.innerHTML = '';
    O.squadre.forEach(sq => {
      const b = document.createElement('button');
      b.className = 'squadra-btn' + (O.casa === sq.id ? ' on' : '');
      b.style.borderColor = sq.colore;
      const n = contaSquadra(sq.id);
      b.innerHTML = '<span class="squadra-nome"></span><b></b><i>' + n + (n === 1 ? ' persona' : ' persone') + '</i>';
      b.querySelector('.squadra-nome').textContent = sq.nome;
      b.querySelector('b').textContent = String(sq.punti || 0);
      b.addEventListener('click', () => schieraSquadra(sq.id));
      box.appendChild(b);
    });
    if (!O.squadre.length) box.innerHTML = '<div class="hint">Crea la prima squadra.</div>';
  }
  async function creaSquadra() {
    const inp = $('squadra-nome');
    const nome = inp ? inp.value.trim() : '';
    if (!nome) { TX('Scrivi un nome per la squadra.', 2200); return; }
    if (O.modalita === 'duello') { TX('In 1 contro 1 ci sono solo i due cantanti.', 2400); return; }
    if (O.squadre.length >= 8) { TX('Massimo 8 squadre.', 2200); return; }
    const id = 'S' + (O.squadre.length + 1);
    if (trovaSquadra(id)) { TX('Rinomina o togli una squadra prima.', 2200); return; }
    O.squadre.push({ id: id, nome: nome.slice(0, 14), colore: COLORI_SQUADRA[O.squadre.length % COLORI_SQUADRA.length], punti: 0 });
    if (inp) inp.value = '';
    renderSquadre();
    salvaStato();
    TX('Squadra «' + nome + '» creata', 1800);
  }
  async function schieraSquadra(id) {
    O.casa = id;
    if (O.part[O.mioPid]) O.part[O.mioPid].casa = id;
    const sb = getSb();
    if (sb && O.mioPid) { try { await sb.from('palco_partecipanti').update({ casa: id }).eq('id', O.mioPid); } catch (e) {} }
    renderSquadre();
    const sq = trovaSquadra(id);
    TX('Ora sei in ' + (sq ? sq.nome : id), 1800);
  }
  function impostaVideoDB(v) {
    const sb = getSb();
    if (sb && O.mioPid) { try { sb.from('palco_partecipanti').update({ video: v }).eq('id', O.mioPid); } catch (e) {} }
    if (O.canale) O.canale.send({ type: 'broadcast', event: 'video', payload: { pid: O.mioPid, video: v } });
  }
  async function inviaPunti(squadraId, punti) {
    if (!O.stanza) return;
    if (O.modalita !== 'squadre' && O.modalita !== 'duello') return;
    const sq = trovaSquadra(squadraId);
    if (!sq) return;
    sq.punti = (sq.punti || 0) + Number(punti || 0);
    O.punti[squadraId] = sq.punti;
    renderSquadre();
    const sb = getSb();
    if (sb) {
      clearTimeout(O._puntiTimer);
      O._puntiTimer = setTimeout(salvaStato, 700);
    }
  }
  function inviaMioPunteggio(punti) {
    if (!O.stanza) return;
    const n = Number(punti || 0);
    if (O.modalita === 'tutti') {
      if (!O.mioPid) return;
      O.individuale[O.mioPid] = (O.individuale[O.mioPid] || 0) + n;
      renderClassifica();
      clearTimeout(O._puntiTimer);
      O._puntiTimer = setTimeout(salvaStato, 700);
      return;
    }
    if (!O.casa) { TX('Schierati in una squadra.', 2200); return; }
    inviaPunti(O.casa, n);
  }

  /* ---------------- videochiamata WebRTC ---------------- */
  async function attivaVideo() {
    if (O.video) { fermaVideo(); return; }
    try {
      O.stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 } }, audio: true });
    } catch (e) {
      TX('Fotocamera non disponibile: puoi restare senza video.', 3000);
      return;
    }
    O.video = true;
    mostraVideo('io', O.stream);
    impostaVideoDB(true);
    Object.keys(O.part).forEach(pid => { if (String(pid) !== String(O.mioPid) && !O.peers[pid]) creaPeer(pid); });
    $('btn-room-video').textContent = 'Video: attiva';
    TX('La tua video è attiva', 2000);
  }
  function fermaVideo() {
    if (O.stream) { try { O.stream.getTracks().forEach(t => t.stop()); } catch (e) {} }
    O.stream = null; O.video = false;
    const io = $('video-io'); if (io) io.srcObject = null;
    impostaVideoDB(false);
    $('btn-room-video').textContent = 'Video';
  }
  function chiudiTuttiIPeer() {
    Object.keys(O.peers).forEach(id => {
      try { O.peers[id].pc.close(); } catch (e) {}
      const v = $('video-' + id); if (v) v.remove();
    });
    O.peers = {};
  }
  function mostraVideo(id, stream) {
    const box = $('room-video');
    if (!box) return;
    const hint = box.querySelector('.hint'); if (hint) hint.remove();
    let v = $('video-' + id);
    if (!v) {
      v = document.createElement('video');
      v.id = 'video-' + id;
      v.autoplay = true; v.playsInline = true; v.muted = (id === 'io');
      const lab = document.createElement('div');
      lab.className = 'video-label';
      lab.textContent = id === 'io' ? 'Tu' : (O.part[id] ? O.part[id].nome : id);
      const wrap = document.createElement('div');
      wrap.className = 'video-cell';
      wrap.appendChild(v); wrap.appendChild(lab);
      box.appendChild(wrap);
    }
    v.srcObject = stream;
  }
  function creaPeer(id) {
    if (O.peers[id]) return O.peers[id];
    if (Object.keys(O.peers).length >= MAXPEER) return null;
    const pc = new RTCPeerConnection({ iceServers: STUN });
    const P = { pc: pc, polite: String(O.mioPid) < String(id), makingOffer: false };
    if (O.stream) O.stream.getTracks().forEach(t => { try { pc.addTrack(t, O.stream); } catch (e) {} });
    pc.onnegotiationneeded = async () => {
      try {
        P.makingOffer = true;
        await pc.setLocalDescription();
        inviaSegnale({ kind: 'offer', to: id, data: pc.localDescription });
      } catch (e) { /* noop */ } finally { P.makingOffer = false; }
    };
    pc.onicecandidate = e => { if (e.candidate) inviaSegnale({ kind: 'ice', to: id, data: e.candidate }); };
    pc.ontrack = e => { if (window.PALCO_DEBUG) console.log('[palco] ontrack', id); if (e.streams && e.streams[0]) mostraVideo(id, e.streams[0]); };
    pc.oniceconnectionstatechange = () => {
      if (window.PALCO_DEBUG) console.log('[palco] ice', id, pc.iceConnectionState);
      if (pc.iceConnectionState === 'failed') { try { pc.restartIce(); } catch (e) {} }
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        try { pc.close(); } catch (e) {}
        delete O.peers[id];
        const v = $('video-' + id); if (v) v.closest('.video-cell').remove();
      }
    };
    if (window.PALCO_DEBUG) console.log('[palco] creaPeer', id, 'polite=' + P.polite, 'stream=' + !!O.stream);
    O.peers[id] = P;
    return P;
  }
  function inviaSegnale(m) {
    if (!O.canale) return;
    if (window.PALCO_DEBUG) console.log('[palco] tx', m.kind, m.to);
    O.canale.send({ type: 'broadcast', event: 'segnale', payload: Object.assign({ from: O.mioPid }, m) });
  }
  async function segnale(m) {
    if (!m || !m.from || String(m.from) === String(O.mioPid)) return;
    if (m.to && String(m.to) !== String(O.mioPid)) return;
    const id = m.from;
    if (window.PALCO_DEBUG) console.log('[palco] rx', m.kind, id);
    let P = O.peers[id];
    if (!P) { P = creaPeer(id); if (!P) return; }
    const pc = P.pc;
    try {
      if (m.kind === 'offer') {
        if (pc.signalingState !== 'stable') {
          if (!P.polite) return;                       // chi non è «polite» ignora l'offerta in collisione
          try { await pc.setLocalDescription({ type: 'rollback' }); } catch (e) {}
        }
        await pc.setRemoteDescription(m.data);
        await pc.setLocalDescription();
        inviaSegnale({ kind: 'answer', to: id, data: pc.localDescription });
      } else if (m.kind === 'answer') {
        if (pc.signalingState === 'have-local-offer') await pc.setRemoteDescription(m.data);
      } else if (m.kind === 'ice') {
        try { await pc.addIceCandidate(m.data); } catch (e) { /* noop */ }
      }
    } catch (e) { console.error(e); }
  }

  /* ---------------- invito ---------------- */
  function urlStanza() {
    return location.origin + location.pathname + '?stanza=' + (O.stanza ? O.stanza.codice : '');
  }
  function apriInvito() {
    if (!O.stanza) return;
    const url = urlStanza();
    const canvas = $('invito-qr');
    if (canvas && window.QRCode) {
      const code = window.QRCode.encode(url);
      window.QRCode.draw(canvas.getContext('2d'), code, 0, 0, canvas.width, '#050811', '#FFFFFF');
    }
    $('invito-url').value = url;
    $('invito-codice').textContent = O.stanza.codice;
    $('modal-invito').classList.add('show');
  }

  /* ---------------- bind ---------------- */
  function bind() {
    const bh = $('btn-online-home');
    if (bh) bh.addEventListener('click', () => { const api = window.PALCO; if (api && api.showScreen) api.showScreen('online'); listaStanze(); });
    const to = $('tab-online');
    if (to) to.addEventListener('click', () => { const api = window.PALCO; if (api && api.showScreen) api.showScreen('online'); listaStanze(); });
    const bc = $('btn-online-chiudi');
    if (bc) bc.addEventListener('click', () => { const api = window.PALCO; if (api && api.showScreen) api.showScreen('home'); });
    const bcr = $('btn-online-crea');
    if (bcr) bcr.addEventListener('click', () => $('modal-crea').classList.add('show'));
    const bco = $('btn-online-entra');
    if (bco) bco.addEventListener('click', () => entra($('online-codice').value, nomeUtente()));
    const ic = $('online-codice');
    if (ic) ic.addEventListener('keydown', e => { if (e.key === 'Enter') entra(ic.value, nomeUtente()); });

    document.querySelectorAll('#crea-tipo .seg-btn').forEach(b => {
      b.addEventListener('click', () => {
        document.querySelectorAll('#crea-tipo .seg-btn').forEach(x => x.classList.toggle('on', x === b));
      });
    });
    const ca = $('btn-crea-annulla');
    if (ca) ca.addEventListener('click', () => $('modal-crea').classList.remove('show'));
    const co = $('btn-crea-ok');
    if (co) co.addEventListener('click', creaStanza);
    ['modal-crea', 'modal-invito'].forEach(id => {
      const m = $(id);
      if (m) m.addEventListener('click', e => { if (e.target === m) m.classList.remove('show'); });
    });

    const bi = $('btn-room-invita');
    if (bi) bi.addEventListener('click', apriInvito);
    const bv = $('btn-room-video');
    if (bv) bv.addEventListener('click', attivaVideo);
    const be = $('btn-room-esci');
    if (be) be.addEventListener('click', esci);
    const bm = $('btn-room-mex');
    if (bm) bm.addEventListener('click', inviaMessaggio);
    const im = $('room-mex');
    if (im) im.addEventListener('keydown', e => { if (e.key === 'Enter') inviaMessaggio(); });
    const bic = $('btn-invito-copia');
    if (bic) bic.addEventListener('click', () => {
      const inp = $('invito-url');
      if (!inp) return;
      inp.select();
      const f = () => TX('Link copiato', 1800);
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(inp.value).then(f, f);
      else { try { document.execCommand('copy'); } catch (e) {} f(); }
    });
    const bic2 = $('btn-invito-chiudi');
    if (bic2) bic2.addEventListener('click', () => $('modal-invito').classList.remove('show'));
    const bcond = $('btn-invito-condividi');
    if (bcond) bcond.addEventListener('click', async () => {
      const url = $('invito-url').value;
      const nome = O.stanza ? (O.stanza.nome || 'PALCO') : 'PALCO';
      if (navigator.share) {
        try { await navigator.share({ title: 'PALCO — ' + nome, text: 'Vieni a cantare con me in «' + nome + '»', url: url }); return; } catch (e) { /* annullato */ }
      }
      if (url) { try { navigator.clipboard && navigator.clipboard.writeText(url); } catch (e) {} TX('Link copiato', 1800); }
    });

    /* voti rapidi della stanza */
    const rv = $('room-voti');
    if (rv) rv.addEventListener('click', e => {
      const b = e.target.closest && e.target.closest('.voto-btn');
      if (b) inviaVoto(Number(b.dataset.e));
    });
    document.querySelectorAll('#room-mode .seg-btn').forEach(b => {
      b.addEventListener('click', () => impostaModalita(b.dataset.m || 'tutti'));
    });
    const bns = $('btn-squadra-nuova');
    if (bns) bns.addEventListener('click', creaSquadra);
    const isn = $('squadra-nome');
    if (isn) isn.addEventListener('keydown', e => { if (e.key === 'Enter') creaSquadra(); });
  }

  /* ---------------- avvio ---------------- */
  let fatto = false;
  function avvia() {
    if (fatto) return; fatto = true;
    if (!CFG || !window.supabase) {
      const l = $('online-lista');
      if (l) l.innerHTML = '<div class="hint">Modalità online non configurata.</div>';
      return;
    }
    getSb();
    bind();
    const q = new URLSearchParams(location.search);
    const cod = q.get('stanza');
    if (cod) setTimeout(() => entra(cod, nomeUtente()), 800);
    /* il tab online è gestito dal tabbar */
    const api = window.PALCO;
    if (api && api.showScreen && new URLSearchParams(location.search).get('stanza')) { /* entra sopra */ }
  }
  if (document.body) avvia();
  else if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', avvia);
  else avvia();

  window.ONLINE = {
    entra: entra, esci: esci, inviaPunti: inviaPunti, inviaMioPunteggio: inviaMioPunteggio,
    schieraSquadra: schieraSquadra, creaSquadra: creaSquadra, inviaVoto: inviaVoto, apriInvito: apriInvito,
    impostaModalita: impostaModalita, nomeModalita: nomeModalita,
    stato: O,
  };
})();
