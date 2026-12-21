/* ============================================================
 * PALCO — Sottotitoli: parser LRC / SRT / VTT
 * Tutti i formati vengono normalizzati nello stesso formato
 * interno: { meta, lines:[{time, text, chars|null}] }
 *   time  = secondi dall'inizio (prima riga)
 *   chars = timeline parola-per-parola (come LRC avanzato)
 * ============================================================ */
'use strict';

const Subs = (() => {

  const norm = s => String(s == null ? '' : s)
    .replace(/\r\n?/g, '\n')
    .replace(/[\u00A0\u2007\u202F]/g, ' ')
    .replace(/[\u200B-\u200D\uFEFF]/g, '');

  /* ---- decodifica testi con encoding ignoto ----
   * Ogni file può essere UTF-8, ISO-8859-1/Windows-1252 o UTF-16:
   * .text() legge SOLO UTF-8 e sfascia le parole ("staccate o attaccate
   * male"). Qui proviamo UTF-8 rigoroso, poi Windows-1252 (= ISO-8859-1
   * completo), con BOM UTF-16 riconosciuto. */
  function decodifica(ab) {
    const b = ab instanceof Uint8Array ? ab : new Uint8Array(ab);
    if (b.length >= 2 && b[0] === 0xFF && b[1] === 0xFE) return norm(new TextDecoder('utf-16le').decode(b));
    if (b.length >= 2 && b[0] === 0xFE && b[1] === 0xFF) return norm(new TextDecoder('utf-16be').decode(b));
    try {
      return norm(new TextDecoder('utf-8', { fatal: true }).decode(b));
    } catch (e) {
      try {
        return norm(new TextDecoder('windows-1252').decode(b));
      } catch (e2) {
        let s = '';
        for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
        return norm(s);
      }
    }
  }
  async function leggiTesto(fileOrBlob) {
    try {
      const ab = await fileOrBlob.arrayBuffer();
      return decodifica(ab);
    } catch (e) {
      return norm(await fileOrBlob.text());
    }
  }

  /* ---- LRC ---- */
  function fromLrc(text) { return LRC.parse(text); }

  /* ---- numeri ---- */
  function parseStamp(s) {
    s = String(s || '').trim().replace(',', '.');
    if (!s) return null;
    let m = /^(\d{1,2}):(\d{2}):(\d{2})(?:[.:](\d{1,3}))?$/.exec(s);   // h:mm:ss
    if (m) return +m[1] * 3600 + +m[2] * 60 + +m[3] + frac(m[4]);
    m = /^(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?$/.exec(s);                 // m:ss
    if (m) return +m[1] * 60 + +m[2] + frac(m[3]);
    return null;
  }
  const frac = f => f ? parseInt(f, 10) / Math.pow(10, f.length) : 0;

  /* ---- SRT ---- */
  function fromSrt(text) {
    const out = { meta: {}, lines: [] };
    const src = norm(text);
    if (/\uFEFF/.test(src)) out.meta.bom = 1;
    const blocks = src.replace(/\n+$/, '').split(/\n{2,}/);
    for (const b of blocks) {
      const rows = b.split('\n').filter(r => r.trim() !== '');
      if (!rows.length) continue;
      let i = 0;
      if (/^\d+$/.test(rows[0].trim())) i = 1;                 // indice blocco
      // timestamp: 00:00:05,000 --> 00:00:08,000
      const stamp = /-->/.test(rows[i] || '') ? rows[i] : null;
      if (!stamp) continue;
      const se = stamp.split('-->');
      const t0 = parseStamp(se[0]);
      const t1 = se[1] ? parseStamp(se[1]) : null;
      if (t0 == null) continue;
      const body = rows.slice(i + 1)
        .join(' ')                                  // unisce le righe del blocco
        .replace(/<[^>]+>/g, '')                    // tag <i> <b> <font>
        .replace(/\{[^}]*\}/g, '')                  // tag SSA/ASS
        .replace(/\\N/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (!body) continue;
      out.lines.push({ time: t0, text: body, chars: charsFor(t0, t1, body), _end: t1 });
    }
    out.lines.sort((a, b) => a.time - b.time);
    return out;
  }

  /* ---- WebVTT ---- */
  function fromVtt(text) {
    const out = { meta: {}, lines: [] };
    const src = norm(text);
    if (!/^\uFEFF?\s*WEBVTT/i.test(src)) {           // serve l'intestazione
      // prova comunque: se c'è una freccia lo trattiamo come VTT
      if (!src.includes('-->')) return out;
    }
    const body = src.replace(/^\uFEFF\s*WEBVTT[^\n]*\n/, '');
    const blocks = body.split(/\n{2,}/);
    for (const b of blocks) {
      const rows = b.split('\n');
      // NOTE / STYLE / REGION / COMMENT
      if (/^(NOTE|STYLE|REGION|COMMENT)\b/i.test(rows[0].trim())) continue;
      let i = 0;
      if (rows[0].includes('-->')) i = 0;
      else if (rows[1] && rows[1].includes('-->')) i = 1;   // cue identifier
      else continue;
      const stamp = rows[i];
      const se = stamp.split('-->');
      const t0 = parseStamp(se[0]);
      const t1 = se[1] ? parseStamp(se[1].split(/\s+/)[0]) : null;
      if (t0 == null) continue;
      const tx = rows.slice(i + 1)
        .join(' ')
        .replace(/<c\.[^>]+>/gi, '')
        .replace(/<[^>]+>/g, '')
        .replace(/\s+/g, ' ')
        .trim();
      if (!tx) continue;
      out.lines.push({ time: t0, text: tx, chars: charsFor(t0, t1, tx), _end: t1 });
    }
    out.lines.sort((a, b) => a.time - b.time);
    return out;
  }

  /* Distribuisce i caratteri di una riga fra t0 e t1 (se noto):
     così anche SRT/VTT hanno il riempimento parola-per-parola. */
  function charsFor(t0, t1, text) {
    if (t1 == null || !(t1 > t0)) return null;
    const dur = t1 - t0;
    const chars = [];
    let acc = t0;
    const parts = String(text).match(/\S+|\s+/g) || [];
    // pesi: le parole pesano per lunghezza, gli spazi 0.25
    let wsum = 0;
    for (const p of parts) wsum += /\s/.test(p) ? 0.25 : [...p].length;
    if (!wsum) return null;
    for (const p of parts) {
      const w = (/\s/.test(p) ? 0.25 : [...p].length) / wsum;
      chars.push({ t: acc, text: p });
      acc += dur * w;
    }
    return chars;
  }

  /* ---- rilevamento ---- */
  function detect(text) {
    const t = norm(text).slice(0, 4000);
    if (/^\uFEFF?\s*WEBVTT/i.test(t)) return 'vtt';
    if (t.includes('-->')) {
      // SRT: blocchi con indice numerico seguito dal timestamp
      if (/^\s*\d+\s*$/m.test(t)) return 'srt';
      return 'vtt';
    }
    if (/\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]/.test(t)) return 'lrc';
    return '';
  }

  /* ---- API unica ---- */
  function parse(text, hint) {
    const kind = hint || detect(text);
    let r;
    if (kind === 'vtt') r = fromVtt(text);
    else if (kind === 'srt') r = fromSrt(text);
    else r = fromLrc(text);
    if (!r.lines.length && kind !== 'lrc') {
      const l = fromLrc(text);
      if (l.lines.length) r = l;
    }
    return r;
  }

  function estensione(nome) {
    const n = String(nome || '').toLowerCase();
    if (n.endsWith('.lrc')) return 'lrc';
    if (n.endsWith('.srt')) return 'srt';
    if (/\.vtt$/.test(n)) return 'vtt';
    return '';
  }

  /* costruisce l'LRC da esportare da qualunque sorgente */
  function toLrc(parsed, meta) { return LRC.build(parsed.lines, meta); }

  return { parse, detect, fromLrc, fromSrt, fromVtt, estensione, toLrc, parseStamp, decodifica, leggiTesto };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = Subs;
