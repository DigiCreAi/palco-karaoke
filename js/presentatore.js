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
      const femminili = /alice|elsa|giulia|chiara|federica|sara|martina|serena|anna|francesca/i;
      const maschili = /luca|diego|marco|andrea|giorgio|fabio|davide|matteo|pietro|enrico/i;
      let pool = voci;
      if (genere === 'donna') { const f = voci.filter(x => femminili.test(x.name || '')); if (f.length) pool = f; }
      else if (genere === 'uomo') { const m = voci.filter(x => maschili.test(x.name || '')); if (m.length) pool = m; }
      const priorita = [/google/i, /neural/i, /natural/i, /alice|elsa|giulia|luca|diego/i];
      for (const p of priorita) {
        const v = pool.find(x => p.test(x.name || ''));
        if (v) return v;
      }
      return pool[0];
    } catch (e) { return null; }
  }
  if ('speechSynthesis' in window) {
    try { speechSynthesis.onvoiceschanged = () => { voce = scegliVoce(); }; } catch (e) {}
  }

  /* ---------------- parlare ---------------- */
  function parla(testo) {
    if (!acceso) return;
    /* voce online realistica (audio): funziona anche sulle TV senza voci (v95.16) */
    if (window.PALCO_VOCE) { try { window.PALCO_VOCE.parla(testo, { pitch: 0.55, rate: 1.03 }); } catch (e) { /* noop */ } return; }
    if (!('speechSynthesis' in window)) return;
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
    try { if (window.PALCO_VOCE) window.PALCO_VOCE.ferma(); } catch (e) { /* noop */ }
    try { if ('speechSynthesis' in window) speechSynthesis.cancel(); } catch (e) {}
  }

  /* ---------------- frasi infinite (combinatorio) ---------------- */
  const AGG = ['fantastico', 'in grande forma', 'caricatissimo', 'prontissimo', 'leggendario', 'inarrivabile', 'di fama internazionale', 'reduce da un tour mondiale', 'con la voce che fa tremare i vetri', 'la stella piu\' luminosa della serata', 'con il sorriso di chi sa gia\' di aver vinto', 'il preferito del pubblico'];
  const ESA = ['Evviva!', 'Che serata!', 'Si canta!', 'Via con la musica!', 'Battimani!', 'Grande applauso!', 'Finalmente!', 'Che spettacolo!', 'Tutti con noi!', 'Alzate le mani!', 'Questa e\' la nostra serata!', 'Si accendono le luci!', 'Che energia, signori!', 'Preparate i cori!'];
  const INC = ['E adesso', 'Ora tocca a', 'Sul palco sale', 'Accogliete', 'Diamo il benvenuto a', 'Sotto i riflettori', 'E\' il momento di', 'Con un grande applauso accogliamo', 'Non perdetevelo:', 'Ladies and gentlemen,'];
  const PUB = ['pubblico', 'ragazzi', 'amici', 'tutti voi', 'fan del karaoke'];

  const TPL = {
    presentazione: [
      '{inc} {nome} con \xab{titolo}\xbb! {esa}',
      '{inc} {nome}! Si prepara a cantare \xab{titolo}\xbb. {esa}',
      'Un applauso per {nome}, {pub}! Oggi canta \xab{titolo}\xbb \u2014 {agg}!',
      '{nome} \u00e8 {agg}: \xab{titolo}\xbb \u00e8 in arrivo! {esa}',
      '{inc} {nome}, {agg}! Con \xab{titolo}\xbb ci far\u00e0 sognare, {pub}.',
      'Attenzione {pub}: sul palco {nome}! \xab{titolo}\xbb \u2014 {esa}',
      'Signore e signori, {inc} {nome}! \xab{titolo}\xbb: preparate i fazzoletti!',
      'Dritta dal cuore del palco, {nome} ci regala \xab{titolo}\xbb. {esa}',
      'Quando si accendono le luci, arriva {nome} con \xab{titolo}\xbb!',
      '\xab{titolo}\xbb \u00e8 il brano di {nome} stasera. {esa}',
      'La serata si accende, {pub}: {inc} {nome}! \xab{titolo}\xbb sta per partire.',
      'Fate largo, {pub}, che arriva {nome}! \xab{titolo}\xbb \u2014 e cantatelo con noi!'
    ],
    fine: [
      'Complimenti a {nome}! {esa}',
      '{nome}, {agg}! Che performance memorabile!',
      'Battimani per {nome}! {esa}',
      'Grande {nome}! Il pubblico \u00e8 impazzito, {pub}!',
      '{nome} ha fatto faville! {esa}',
      'Non ci sono parole: {nome} ci ha regalato emozioni vere.',
      'Che voce, {nome}! Da brividi, {pub}!',
      'Archiviata una perla di serata: grazie {nome}! {esa}'
    ],
    punteggio: [
      'Intonazione al {punti} per cento \u2014 {agg}!',
      'Il punteggio dice {punti} per cento: complimenti, {pub}!',
      '{punti} per cento di intonazione \u2014 {esa}',
      'Con un {punti} per cento siamo al top: che professionalit\u00e0!',
      'Il misuratore dice {punti} per cento. {esa}',
      '{punti} per cento: quasi da studio di registrazione!'
    ],
    stelle: [
      'Il pubblico ha votato {n} stelle! {esa}',
      '{n} stelle su cinque \u2014 un successo, {pub}!',
      'Il verdetto \u00e8 unanime: {n} stelle! Che serata!',
      'Pioggia di stelle: {n}! {nome} pu\u00f2 inchinarsi.',
      'E il pubblico risponde con {n} stelle: standing ovation!'
    ],
    pausa: [
      'Intanto sorseggiate qualcosa, tra poco si ricanta! {esa}',
      'La musica riparte subito \u2014 restate con noi, {pub}!',
      'Chi vuole cantare la prossima? La coda \u00e8 aperta!',
      'Che bello stare qui con voi stasera. Si continua, {pub}!',
      'La serata \u00e8 appena cominciata \u2014 {esa}',
      'Piccolo respiro, {pub}: la voce si scalda e si ricanta.',
      'Tra un brindisi e l\'altro, preparate la canzone giusta.',
      'Il palco riposa un istante\u2026 ma solo un istante, {pub}!'
    ]
  };

  function scegli(a) { return a[Math.floor(Math.random() * a.length)]; }
  function frase(tipo, dati) {
    function una() {
      const tpl = scegli(TPL[tipo] || TPL.pausa);
      return tpl
        .replace(/{nome}/g, (dati && dati.nome) || 'il nostro campione')
        .replace(/{titolo}/g, (dati && dati.titolo) || 'la prossima canzone')
        .replace(/{punti}/g, (dati && dati.punti) || '100')
        .replace(/{n}/g, (dati && dati.n) || '5')
        .replace(/{agg}/g, scegli(AGG))
        .replace(/{esa}/g, scegli(ESA))
        .replace(/{inc}/g, scegli(INC))
        .replace(/{pub}/g, scegli(PUB));
    }
    let f = una(), guard = 0;
    while (ultime.includes(f) && guard++ < 3) f = una();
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
