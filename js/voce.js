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
  /* v95.20 — il TTS passa dal proxy EdgeFunction del progetto PALCO:
     dal browser la URL diretta di Google arriva spesso come pagina HTML
     (niente audio), dal proxy arriva l'MP3 con CORS libero */
  function urlTTSProxy(testo) {
    return 'https://gjcjuqegdpwzbhqyjdwl.supabase.co/functions/v1/tts-voce?q=' + encodeURIComponent(testo) + '&tl=it';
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

  /* contesto audio condiviso con l'app (stesso motore dei beep):
     l'MP3 della voce passa da WebAudio, cosi' su TV bypassa i blocchi
     all'elemento <audio> che su molti browser TV lo rendono muto */
  function contestoAudio() {
    try { if (window.PALCO && window.PALCO.ensureCtx) return window.PALCO.ensureCtx(); } catch (e) { /* noop */ }
    return null;
  }
  function destinazioneAudio(ctx) {
    try { const S = window.PALCO && window.PALCO.S; if (S && S.master) return S.master; } catch (e) { /* noop */ }
    return ctx.destination;
  }
  function decodifica(ctx, ab) {
    return new Promise((res, rej) => {
      let fatto = false;
      const ok = b => { if (!fatto) { fatto = true; res(b); } };
      const ko = e => { if (!fatto) { fatto = true; rej(e || new Error('decode')); } };
      try {
        const p = ctx.decodeAudioData(ab, ok, ko);
        if (p && p.catch) p.catch(ko);
      } catch (e) {
        try { ctx.decodeAudioData(ab).then(ok, ko); } catch (e2) { ko(e2); }
      }
    });
  }
  /* scarica e suona un mp3 via WebAudio; false se il token e' cambiato */
  async function suonaUrlCtx(ctx, dest, url, mio) {
    const r = await fetch(url);
    if (!r.ok) throw new Error('audio HTTP ' + r.status);
    const ab = await r.arrayBuffer();
    if (mio !== token) return false;
    const buf = await decodifica(ctx, ab);
    if (mio !== token) return false;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(dest);
    await new Promise((res, rej) => {
      const t = setTimeout(() => { try { src.stop(); } catch (e) { /* noop */ } }, buf.duration * 1000 + 5000);
      src.onended = () => { clearTimeout(t); res(); };
      try { src.start(); } catch (e) { clearTimeout(t); rej(e); }
    });
    return true;
  }
  /* suona un mp3 qualsiasi (frasi registrate DJ-Fx): WebAudio, poi elemento */
  function playUrl(url, onend, onerr) {
    ferma();
    const mio = ++token;
    (async () => {
      try {
        const ctx = contestoAudio();
        if (ctx) { const ok = await suonaUrlCtx(ctx, destinazioneAudio(ctx), url, mio); if (ok) { if (onend) onend(); return; } if (mio !== token) return; }
      } catch (e) { if (mio !== token) return; }
      try {
        const a = new Audio(url);
        audioCorr = a;
        a.onended = () => { if (audioCorr === a) audioCorr = null; if (mio === token && onend) onend(); };
        a.onerror = () => { if (audioCorr === a) audioCorr = null; if (mio === token && onerr) onerr(); else if (mio === token && onend) onend(); };
        const p = a.play();
        if (p && p.catch) p.catch(() => { if (audioCorr === a) audioCorr = null; if (mio === token && onerr) onerr(); else if (mio === token && onend) onend(); });
      } catch (e) { if (mio === token && onerr) onerr(); else if (mio === token && onend) onend(); }
    })();
    return true;
  }

  /* parla il testo; opts: {pitch, rate, onend}. Restituisce la durata stimata (ms). */
  function parla(testo, opts) {
    opts = opts || {};
    const t = pulisci(testo);
    if (!t) { if (opts.onend) opts.onend(); return 0; }
    ferma();
    const mio = ++token;
    const stima = Math.max(1500, t.length * 62);
    const lista = pezzi(t);
    let i = 0;
    let ripiegato = false;
    function ripiega() {
      if (ripiegato || mio !== token) return;
      ripiegato = true;
      ttsSistema(t, opts);
      if (opts.onend) opts.onend();
    }
    async function vai() {
      if (mio !== token) return;
      if (i >= lista.length) { if (opts.onend) opts.onend(); return; }
      const testoChunk = lista[i++];
      /* 1) WebAudio dal proxy TTS: e' la strada che suona anche su TV */
      try {
        const ctx = contestoAudio();
        if (ctx) {
          const ok = await suonaUrlCtx(ctx, destinazioneAudio(ctx), urlTTSProxy(testoChunk), mio);
          if (ok) { vai(); return; }
          if (mio !== token) return;
        }
      } catch (e) { if (mio !== token) return; }
      /* 2) elemento audio classico sulla URL diretta, poi sintesi */
      let a = null;
      try {
        a = new Audio(urlTTS(testoChunk));
        audioCorr = a;
        a.onended = () => { if (audioCorr === a) audioCorr = null; vai(); };
        a.onerror = () => { if (audioCorr === a) audioCorr = null; ripiega(); };
        const p = a.play();
        if (p && p.catch) p.catch(() => { if (audioCorr === a) audioCorr = null; ripiega(); });
        setTimeout(() => {
          if (audioCorr === a) { try { a.pause(); } catch (e) { /* noop */ } audioCorr = null; vai(); }
        }, 15000);
      } catch (e) { ripiega(); }
    }
    vai();
    return stima;
  }

  window.PALCO_VOCE = { parla, ferma, playUrl };
})();
