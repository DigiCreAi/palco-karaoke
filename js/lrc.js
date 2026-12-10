/* ============================================================
 * PALCO — LRC parser / builder
 * Supporta LRC standard ([mm:ss.xx]testo) e avanzato con
 * timestamp per carattere/parola (<mm:ss.xx>).
 * ============================================================ */
'use strict';

const LRC = (() => {

  function parseTime(tag) {
    const m = /^(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?$/.exec(tag.trim());
    if (!m) return null;
    const frac = m[3] ? parseInt(m[3], 10) / Math.pow(10, m[3].length) : 0;
    return parseInt(m[1], 10) * 60 + parseInt(m[2], 10) + frac;
  }

  function formatTime(t) {
    const mm = Math.floor(t / 60);
    const ss = Math.floor(t % 60);
    const cs = Math.round((t - Math.floor(t)) * 100);
    // gestisce il ritrapping dei centesimi (es. 59.999 -> 60.00)
    if (cs === 100) return formatTime(Math.floor(t) + 1);
    return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
  }

  function escapeXml(s) {
    return s.replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  /* Estrae i segmenti <mm:ss.xx>testo da una riga avanzata */
  function parseCharTimes(text) {
    const re = /<(\d{1,3}:\d{2}(?:[.:]\d{1,3})?)>/g;
    const marks = [];
    let m;
    while ((m = re.exec(text))) {
      const t = parseTime(m[1]);
      if (t != null) marks.push({ t, i: m.index, len: m[0].length });
    }
    if (!marks.length) return null;
    const chars = [];
    for (let k = 0; k < marks.length; k++) {
      const start = marks[k].i + marks[k].len;
      const end = k + 1 < marks.length ? marks[k + 1].i : text.length;
      const chunk = text.slice(start, end);
      if (chunk.length) chars.push({ t: marks[k].t, text: chunk });
    }
    return chars.length ? chars : null;
  }

  /* parse(text) -> { meta, lines:[{time, text, chars|null}] } */
  function parse(text) {
    const meta = {};
    const lines = [];
    for (const raw of String(text).split(/\r?\n/)) {
      if (!raw.trim()) continue;
      let rest = raw;
      const timeTags = [];
      // solo i tag iniziali contano (tempo / metadati)
      while (rest.startsWith('[')) {
        const close = rest.indexOf(']');
        if (close < 0) break;
        const tag = rest.slice(1, close);
        rest = rest.slice(close + 1);
        const t = parseTime(tag);
        if (t != null) timeTags.push(t);
        else {
          const mm = /^([A-Za-z#]+)\s*:\s*(.*)$/.exec(tag);
          if (mm) meta[mm[1].toLowerCase()] = mm[2].trim();
        }
      }
      if (!timeTags.length) continue;
      let body = rest.trim();
      if (!body) continue;
      const chars = parseCharTimes(body);
      if (chars) body = chars.map(c => c.text).join('');
      for (const t of timeTags) lines.push({ time: t, text: body, chars });
    }
    let offset = 0;
    if (meta.offset != null && isFinite(parseInt(meta.offset, 10))) {
      offset = parseInt(meta.offset, 10) / 1000; // [offset:] è in ms
    }
    lines.sort((a, b) => a.time - b.time);
    const dedup = [];
    for (const l of lines) {
      const p = dedup[dedup.length - 1];
      if (p && Math.abs(p.time - l.time) < 1e-6 && p.text === l.text) continue;
      dedup.push(l);
    }
    if (offset) dedup.forEach(l => { l.time -= offset; });
    return { meta, lines: dedup };
  }

  /* build(lines, meta) -> testo .lrc (con timestamp avanzati se presenti) */
  function build(lines, meta = {}) {
    const out = [];
    if (meta.title)  out.push(`[ti:${meta.title}]`);
    if (meta.artist) out.push(`[ar:${meta.artist}]`);
    for (const l of lines) {
      const tag = `[${formatTime(Math.max(0, l.time))}]`;
      if (l.chars && l.chars.length) {
        let s = tag;
        for (const c of l.chars) s += `<${formatTime(Math.max(0, c.t))}>${escapeXml(c.text)}`;
        out.push(s);
      } else {
        out.push(tag + l.text);
      }
    }
    return out.join('\n') + '\n';
  }

  return { parse, build, formatTime };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = LRC;
