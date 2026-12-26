/* ============================================================
 * PALCO — Voce del presentatore (PALCO_VOCE)
 *
 * Su molte TV e browser embedded la sintesi vocale del dispositivo
 * (speechSynthesis) non ha voci italiane: il presentatore resta muto.
 * Qui la frase viene generata da un servizio TTS online e arriva come
 * audio (MP3): si sente su TV, telefono e computer. Se la rete o il
 * servizio non rispondono, si ripiega sulla sintesi del dispositivo.
 * ============================================================ */
(function () {
  'use strict';

  let audioCorr = null;
  let token = 0;

  function pulisci(t) {
    return String(t || '')
      .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function ferma() {
    token++;
    try { if (audioCorr) { audioCorr.pause(); audioCorr = null; } } catch (e) { /* noop */ }
    try { if ('speechSynthesis' in window) speechSynthesis.cancel(); } catch (e) { /* noop */ }
  }

  /* divide il testo in pezzi brevi (il servizio TTS taglia oltre ~200 caratteri) */
  function pezzi(testo) {
    const frasi = String(testo).match(/[^.!?…]+[.!?…]*/g) || [String(testo)];
    const out = [];
    let cur = '';
    const spingi = s => { if (s && s.trim()) out.push(s.trim()); };
    for (const f of frasi) {
      const s = f.trim();
      if (!s) continue;
      if (cur && (cur + ' ' + s).length > 170) { spingi(cur); cur = s; }
      else cur = (cur ? cur + ' ' : '') + s;
      while (cur.length > 170) {
        const taglio = cur.lastIndexOf(' ', 170);
        const fino = taglio > 60 ? taglio : 170;
        spingi(cur.slice(0, fino));
        cur = cur.slice(fino).trim();
      }
    }
    spingi(cur);
    return out.length ? out : [String(testo)];
  }

  function urlTTS(testo) {
    return 'https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=it&q=' + encodeURIComponent(testo);
  }

  /* ripiego: sintesi vocale del dispositivo (voce italiana migliore) */
  function ttsSistema(testo, opts) {
    try {
      if (!('speechSynthesis' in window)) return;
      const t = pulisci(testo);
      if (!t) return;
      const u = new SpeechSynthesisUtterance(t);
      u.lang = 'it-IT';
      u.pitch = (opts && opts.pitch != null) ? opts.pitch : 0.9;
      u.rate = (opts && opts.rate != null) ? opts.rate : 1.03;
      const voci = speechSynthesis.getVoices().filter(v => /^it[-_]/i.test(v.lang || ''));
      if (voci.length) {
        const priori = [/google/i, /natural/i, /neural/i, /alice/i, /luca|giulia|diego|elsa/i];
        let scelta = voci[0];
        for (const p of priori) { const v = voci.find(x => p.test(x.name || '')); if (v) { scelta = v; break; } }
        u.voice = scelta;
      }
      speechSynthesis.cancel();
      speechSynthesis.speak(u);
    } catch (e) { /* noop */ }
  }

  /* parla il testo; opts: {pitch, rate, onend}. Restituisce la durata stimata (ms). */
  function parla(testo, opts) {
    opts = opts || {};
    const t = pulisci(testo);
    if (!t) { if (opts.onend) opts.onend(); return 0; }
    ferma();
    const mio = ++token;
    const stima = Math.max(1500, t.length * 62);
    const lista = pezzi(t).map(urlTTS);
    let i = 0;
    let ripiegato = false;
    function ripiega() {
      if (ripiegato || mio !== token) return;
      ripiegato = true;
      ttsSistema(t, opts);
      if (opts.onend) opts.onend();
    }
    function vai() {
      if (mio !== token) return;
      if (i >= lista.length) { if (opts.onend) opts.onend(); return; }
      let a = null;
      try {
        a = new Audio(lista[i++]);
        audioCorr = a;
        a.onended = () => { if (audioCorr === a) audioCorr = null; vai(); };
        a.onerror = () => { if (audioCorr === a) audioCorr = null; ripiega(); };
        const p = a.play();
        if (p && p.catch) p.catch(() => { if (audioCorr === a) audioCorr = null; ripiega(); });
        /* se la riproduzione si pianta, non restare appesi per sempre */
        setTimeout(() => {
          if (audioCorr === a) { try { a.pause(); } catch (e) { /* noop */ } audioCorr = null; vai(); }
        }, 15000);
      } catch (e) { ripiega(); }
    }
    vai();
    return stima;
  }

  window.PALCO_VOCE = { parla, ferma };
})();
