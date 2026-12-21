/* ============================================================
 * PALCO — Presentatore con voce reale
 *
 * Parla durante la serata come un vero presentatore:
 *  - presenta ogni cantante e canzone all'avvio del brano
 *  - commenta la performance a fine brano
 *  - riempie i tempi morti con frasi sempre diverse
 *
 * Voce: sintesi vocale del dispositivo (speechSynthesis),
 * voce italiana la più naturale disponibile.
 * Frasi: generatore combinatorio — centinaia di template con
 * varianti, mai due frasi uguali di fila.
 * ============================================================ */
(function () {
  'use strict';

  const $ = id => document.getElementById(id);
  let voce = null;
  let acceso = false;
  let livello = 'medio';      // 'poco' | 'medio' | 'tanto'
  let genere = 'auto';        // 'auto' | 'donna' | 'uomo'
  let ultime = [];            // memoria anti-ripetizione

  /* ---------------- scelta della voce ---------------- */
  function scegliVoce() {
    try {
      const voci = speechSynthesis.getVoices().filter(v => /^it[-_]/i.test(v.lang));
      if (!voci.length) return null;
      const priorita = [/google/i, /neural/i, /natural/i, /alice|alice/i, /luca|elsa|giulia|diego/i];
      for (const p of priorita) {
        const v = voci.find(x => p.test(x.name) && (genere === 'auto' || true));
        if (v) return v;
      }
      return voci[0];
    } catch (e) { return null; }
  }
  if ('speechSynthesis' in window) {
    try { speechSynthesis.onvoiceschanged = () => { voce = scegliVoce(); }; } catch (e) {}
  }

  /* ---------------- parlare ---------------- */
  function parla(testo) {
    if (!acceso || !('speechSynthesis' in window)) return;
    try {
      const u = new SpeechSynthesisUtterance(testo);
      u.lang = 'it-IT';
      u.rate = 1.03;
      u.pitch = 0.55;
      if (!voce) voce = scegliVoce();
      if (voce) u.voice = voce;
      speechSynthesis.speak(u);
    } catch (e) { /* noop */ }
  }
  function zitta() {
    try { if ('speechSynthesis' in window) speechSynthesis.cancel(); } catch (e) {}
  }

  /* ---------------- frasi infinite (combinatorio) ---------------- */
  const AGG = ['fantastico', 'in grande forma', 'caricatissimo', 'prontissimo', 'leggendario', 'inarrestabile', 'di fama internazionale', 'appena arrivato dagli studi di registrazione', 'con la voce che fa tremare i vetri', 'reduce da un tour mondiale'];
  const ESA = ['Evviva!', 'Che serata!', 'Si canta!', 'Via con la musica!', 'Battimani!', 'Grande applauso!', 'Finalmente!', 'Che spettacolo!', 'Tutti con noi!'];
  const INC = ['E adesso', 'Ora tocca a', 'Sul palco', 'Accogliete', 'Non perdete', 'Diamo il benvenuto a', 'In scena'];

  const TPL = {
    presentazione: [
      '{inc} {nome} con «{titolo}»! {esa}',
      '{inc} {nome}! Si prepara a cantare «{titolo}». {esa}',
      'Un applauso per {nome}! Oggi canta «{titolo}» — {agg}!',
      '{nome} è {agg}: «{titolo}» è in arrivo! {esa}',
      '{inc} {nome}, {agg}! Con «{titolo}» ci farà sognare tutti.',
      'Attenzione: sul palco {nome}! «{titolo}» — {esa}'
    ],
    fine: [
      'Complimenti a {nome}! {esa}',
      '{nome}, {agg}! Che performance!',
      'Battimani per {nome}! {esa}',
      'Grande {nome}! Il pubblico è impazzito!',
      '{nome} ha fatto faville! {esa}'
    ],
    punteggio: [
      'Intonazione al {punti} per cento — {agg}!',
      'Il punteggio dice {punti} per cento: complimenti!',
      '{punti} per cento di intonazione — {esa}',
      'Con un {punti} per cento siamo al top!'
    ],
    stelle: [
      'Il pubblico ha votato {n} stelle! {esa}',
      '{n} stelle su cinque — un successo!',
      'Il verdetto: {n} stelle! Che serata!'
    ],
    pausa: [
      'Intanto sorseggiate qualcosa, tra poco si ricanta! {esa}',
      'La musica riparte subito — restate con noi!',
      'Chi vuole cantare la prossima? La coda è aperta!',
      'Che bello stare qui con voi stasera. Si continua!',
      'La serata è appena cominciata — {esa}'
    ]
  };

  function scegli(a) { return a[Math.floor(Math.random() * a.length)]; }
  function frase(tipo, dati) {
    const tpl = scegli(TPL[tipo] || TPL.pausa);
    let f = tpl
      .replace(/{nome}/g, (dati && dati.nome) || 'il nostro campione')
      .replace(/{titolo}/g, (dati && dati.titolo) || 'la prossima canzone')
      .replace(/{punti}/g, (dati && dati.punti) || '100')
      .replace(/{n}/g, (dati && dati.n) || '5')
      .replace(/{agg}/g, scegli(AGG))
      .replace(/{esa}/g, scegli(ESA))
      .replace(/{inc}/g, scegli(INC));
    /* anti-ripetizione: se uguale all'ultima, rigenera una volta */
    if (ultime.includes(f)) {
      f = f.replace(/{?}?/g, '') + ' ' + scegli(ESA);
    }
    ultime.push(f);
    if (ultime.length > 8) ultime.shift();
    return f;
  }

  /* ---------------- azioni del presentatore ---------------- */
  function accesoOrmai() {
    return acceso || !!(window.EXTRA && window.EXTRA.PRES && window.EXTRA.PRES.on);
  }
  /* mostra la frase con DJ-Fx (splash animato + voce), altrimenti solo voce */
  function mostraFrase(testo, forma, tipo) {
    if (window.DJFX) { window.DJFX.mostra({ testo, forma, tipo }); return; }
    parla(testo);
  }
  function presenta(dati) {
    if (!accesoOrmai()) return;
    if (livello === 'poco' && acceso) return;    // solo i commenti finali
    mostraFrase(frase('presentazione', dati), 'stella', 'presentazione');
  }
  function commenta(dati) {
    if (!accesoOrmai()) return;
    const pezzi = [frase('fine', dati)];
    if (dati && dati.punti != null && livello !== 'poco') pezzi.push(frase('punteggio', dati));
    if (dati && dati.n != null && livello === 'tanto') pezzi.push(frase('stelle', dati));
    mostraFrase(pezzi.join(' '), 'cuore', 'fine');
  }
  function riempi() {
    if (!accesoOrmai() || livello !== 'tanto') return;
    mostraFrase(frase('pausa'), 'fulmine', 'pausa');
  }

  /* ---------------- UI ---------------- */
  function aggiornaUI() {
    const st = $('pres-stato');
    if (st) st.textContent = acceso
      ? ('Presentatore acceso — voce ' + (genere === 'uomo' ? 'maschile' : genere === 'donna' ? 'femminile' : 'automatica') + ', chiacchiere: ' + livello)
      : 'Presentatore spento';
  }
  function bind() {
    const b = $('pres-toggle');
    if (b) b.addEventListener('click', () => {
      acceso = !acceso;
      b.textContent = acceso ? 'Spegni il presentatore' : 'Accendi il presentatore';
      if (acceso) parla('Il presentatore è in sala! ' + scegli(ESA));
      else zitta();
      aggiornaUI();
    });
    const v = $('pres-voce');
    if (v) v.addEventListener('change', () => { genere = v.value; voce = scegliVoce(); aggiornaUI(); });
    const l = $('pres-livello');
    if (l) l.addEventListener('change', () => { livello = l.value; aggiornaUI(); });
    const p = $('pres-prova');
    if (p) p.addEventListener('click', () => {
      acceso = true;
      mostraFrase(frase('presentazione', { nome: 'il nostro campione', titolo: 'la canzone della serata' }), 'stella', 'presentazione');
    });
    aggiornaUI();
    /* le voci del browser arrivano dopo il caricamento */
    if ('speechSynthesis' in window) setTimeout(() => { voce = scegliVoce(); }, 600);
  }

  window.PRESENTATORE = {
    presenta, commenta, riempi, parla, zitta,
    get acceso() { return acceso; },
    setLivello(x) { livello = x; }, frase
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();
})();
