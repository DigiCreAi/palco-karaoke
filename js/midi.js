/* ============================================================
 * PALCO — MIDI / .kar
 *  - parse(): legge file .kar/.mid (testo sincronizzato, note, tempo)
 *  - buildKar(): crea un file .kar (MIDI con testo karaoke + melodia)
 * ============================================================ */
'use strict';

const MIDI = (() => {

  function varlenBytes(v) {
    const b = [v & 0x7F];
    v >>= 7;
    while (v > 0) { b.unshift((v & 0x7F) | 0x80); v >>= 7; }
    return b;
  }

  /* ---------------- lettura ---------------- */

  function parse(arrayBuffer) {
    const dv = new DataView(arrayBuffer);
    let pos = 0;

    const readStr = (len) => {
      let s = '';
      for (let i = 0; i < len; i++) s += String.fromCharCode(dv.getUint8(pos++));
      return s;
    };
    /* testi KAR/lyric: ogni file ha il suo encoding (UTF-8, ISO-8859-1,
       Windows-1252, UTF-16). Proviamo UTF-8 rigoroso, poi Windows-1252. */
    const readTextSmart = (len) => {
      const u8 = new Uint8Array(arrayBuffer, pos, len);
      pos += len;
      try {
        return new TextDecoder('utf-8', { fatal: true }).decode(u8);
      } catch (e) {
        try {
          return new TextDecoder('windows-1252').decode(u8);
        } catch (e2) {
          let s = '';
          for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
          return s;
        }
      }
    };
    const readU16 = () => { const v = dv.getUint16(pos); pos += 2; return v; };
    const readU32 = () => { const v = dv.getUint32(pos); pos += 4; return v; };
    const readVar = () => {
      let v = 0, b;
      do {
        if (pos >= dv.byteLength) throw new Error('MIDI troncato');
        b = dv.getUint8(pos++);
        v = (v << 7) | (b & 0x7F);
      } while (b & 0x80);
      return v;
    };

    if (readStr(4) !== 'MThd') throw new Error('Non è un file MIDI (.kar/.mid)');
    const hlen = readU32();
    const format = readU16();
    const ntracks = readU16();
    const division = readU16();
    if (division & 0x8000) throw new Error('MIDI con divisione SMPTE (non supportata)');
    const ppq = division || 480;
    pos += Math.max(0, hlen - 6);

    const tempoMap = [];          // {tick, usq}
    let rawText = [];           // {tick, text} — eventi testo (type 0x01)
    const trackNames = [];        // nomi delle tracce (es. CANTO = voce 1)
    const rawNotes = [];          // {t0, t1, midi, vel, ch}
    const programs = new Array(16).fill(null);   // programma GM per canale
    const progChanges = [];       // {tick, ch, bank, prog} — strumento nel tempo
    const ccEvents = [];          // {tick, ch, cc, val} — volume/espressione/pan/sustain/riverbero
    const bendEvents = [];        // {tick, ch, val} — pitch bend (-8192…8191)
    const bendRangeEv = [];       // {tick, ch, range} — RPN 0 (semibraccio in semitoni)
    const bankMsb = new Array(16).fill(0);
    const rpn = new Array(16).fill(127);        // RPN attivo per canale
    const rpnVal = new Array(16).fill(0);
    const bankLsb = new Array(16).fill(0);
    let trackName = '';

    for (let t = 0; t < ntracks; t++) {
      if (pos + 8 > dv.byteLength) break;   // v95.2 — fine file
      if (readStr(4) !== 'MTrk') {
        if (t === 0) throw new Error('Traccia MIDI non valida');
        break;   // v95 — allineamento perso dopo una traccia malformata: teniamo i dati letti
      }
      const len = readU32();
      const end = Math.min(pos + len, dv.byteLength);   // v95 — clamp: lunghe dichiarate non devono uscire dal file
      let tick = 0, status = 0;
      const open = new Map();
      try { while (pos < end) {
        tick += readVar();
        let b = dv.getUint8(pos);
        if (b < 0x80) b = status;              // running status
        else pos++;
        if (b === 0xFF) {
          const type = dv.getUint8(pos++);
          const l = readVar();
          const dstart = pos;
          let data = null;
          if (type === 0x51 && l >= 3) {
            data = (dv.getUint8(dstart) << 16) | (dv.getUint8(dstart + 1) << 8) | dv.getUint8(dstart + 2);
          } else if (type === 0x58 && l >= 2) {
            data = [dv.getUint8(dstart), dv.getUint8(dstart + 1)];
          } else if ([0x01, 0x03, 0x05, 0x06, 0x07].includes(type)) {
            data = readTextSmart(l);
          }
          pos = dstart + l;
          if (type === 0x51 && data != null) tempoMap.push({ tick, usq: data });
          else if (type === 0x03) { trackName = data || trackName; if (data) trackNames.push(data); }
          else if (type === 0x01 || type === 0x05) {
            // 0x01 = text event (KAR), 0x05 = lyric event (molti .kar/loot)
            rawText.push({ tick, text: String(data || ''), tr: t });   // v95 — id traccia per dedup
          }
        } else if (b === 0xF0 || b === 0xF7) {
          const sl = readVar();                // sysex: salta (due statement: pos += readVar() perde 1 byte!)
          pos += sl;
          if (pos < end && dv.getUint8(pos) === 0xF7) pos++;  // consuma F7 finale
        } else {
          status = b;
          const kind = b & 0xF0;
          const ch = b & 0x0F;
          if (kind === 0xC0) {
            const pr = dv.getUint8(pos++);     // program change (strumento GM)
            programs[ch] = pr;
            progChanges.push({ tick, ch, bank: (bankMsb[ch] << 7) | bankLsb[ch], prog: pr });
          } else if (kind === 0xD0) {
            pos++;                             // aftertouch
          } else {
            const d1 = dv.getUint8(pos++);
            const d2 = pos < end ? dv.getUint8(pos++) : 0;
            if (kind === 0xB0) {               // bank select (CC0 / CC32)
              if (d1 === 0) bankMsb[ch] = d2;
              else if (d1 === 32) bankLsb[ch] = d2;
              /* volume (7), expressione (11) e panorama (10): senza questi
                 valori tutti i canali escono alla stessa forza e il mix
                 diventa confuso (la melodia sepolta dagli altri strumenti) */
              /* oltre a volume/espressione/pan teniamo anche:
                 1 = modulazione (vibrato), 64 = pedale sustain,
                 91 = riverbero, 93 = coro — sono gli «effetti» che danno
                 il suono pieno ai player MIDI classici */
              if (d1 === 1 || d1 === 7 || d1 === 10 || d1 === 11 || d1 === 64 || d1 === 91 || d1 === 93) {
                ccEvents.push({ tick, ch, cc: d1, val: d2 });
              }
              /* RPN: 100/101 scelgono il parametro, 6/38 ne danno il valore.
                 Il primo RPN che interessa è lo 0 = ampiezza del pitch bend. */
              if (d1 === 101) rpn[ch] = (rpn[ch] & 0x7F) | (d2 << 7);
              else if (d1 === 100) rpn[ch] = (rpn[ch] & 0x3F80) | d2;
              else if (d1 === 6) { rpnVal[ch] = (rpnVal[ch] & 0x7F) | (d2 << 7); }
              else if (d1 === 38) {
                rpnVal[ch] = (rpnVal[ch] & 0x3F80) | d2;
                if (rpn[ch] === 0) {
                  bendRangeEv.push({ tick, ch, range: (rpnVal[ch] >> 7) + (rpnVal[ch] & 0x7F) / 100 });
                }
              }
            }
            if (kind === 0xE0) {               // pitch bend
              const v = (d2 << 7 | d1) - 8192;
              bendEvents.push({ tick, ch, val: v });
            }
            if (kind === 0x90 && d2 > 0) {
              open.set(ch * 128 + d1, { tick, vel: d2 });
            } else if (kind === 0x80 || (kind === 0x90 && d2 === 0)) {
              const o = open.get(ch * 128 + d1);
              if (o) {
                rawNotes.push({ t0: o.tick, t1: tick, midi: d1, vel: o.vel, ch });
                open.delete(ch * 128 + d1);
              }
            }
          }
        }
      } } catch (e) { /* v95 — evento malformato: interrompiamo la traccia, i dati già letti restano */ }
      pos = end;
    }

    // mappa tempo -> secondi
    tempoMap.sort((a, b) => a.tick - b.tick);
    if (!tempoMap.length) tempoMap.push({ tick: 0, usq: 500000 });

    const buildSegs = () => {
      const segs = [];
      let prevTick = 0, prevSec = 0, us = tempoMap[0].usq;
      for (const c of tempoMap) {
        if (c.tick > prevTick) segs.push({ t0: prevTick, t1: c.tick, s0: prevSec, us });
        prevSec += (c.tick - prevTick) * us / (ppq * 1e6);
        prevTick = c.tick;
        us = c.usq;
      }
      segs.push({ t0: prevTick, t1: Infinity, s0: prevSec, us });
      return segs;
    };
    let segs = buildSegs();

    const tickToSec = (tick) => {
      for (const s of segs) {
        if (tick >= s.t0 && tick < s.t1) return s.s0 + (tick - s.t0) * s.us / (ppq * 1e6);
      }
      const last = segs[segs.length - 1];
      return last.s0 + (tick - last.t0) * last.us / (ppq * 1e6);
    };

    /* --- pulizia delle tracce "Words" duplicate ---
       Alcuni .kar fmt1 hanno una seconda traccia testo con i tick molto più
       grandi delle note (es. 4.000.000 invece di 170.000): quei eventi vanno
       scartati, altrimenti le parole finiscono dopo la fine del brano. */
    let noteMin = Infinity, noteMax = 0;
    for (const n of rawNotes) { if (n.t0 < noteMin) noteMin = n.t0; if (n.t1 > noteMax) noteMax = n.t1; }
    if (rawNotes.length && noteMax > 0) {
      const limit = noteMax * 2.5;
      rawText = rawText.filter(ev => ev.tick <= limit);
    }

    /* --- normalizzazione del silenzio iniziale ---
       Diversi file hanno tutti gli eventi (note e testo) traslati di decine o
       centinaia di secondi: il brano parte "dopo 1:30 di silenzio". Se il
       primo evento è oltre 20 s, lo portiamo a zero. */
    let startTick = Infinity;
    if (rawNotes.length) startTick = noteMin;
    else for (const ev of rawText) if (ev.tick < startTick) startTick = ev.tick;
    let startOffset = 0;
    if (isFinite(startTick) && tickToSec(startTick) > 20) {
      startOffset = tickToSec(startTick);
      for (const c of tempoMap) c.tick = Math.max(0, c.tick - startTick);
      for (const ev of rawText) ev.tick = Math.max(0, ev.tick - startTick);
      for (const n of rawNotes) { n.t0 = Math.max(0, n.t0 - startTick); n.t1 = Math.max(0, n.t1 - startTick); }
      for (const pc of progChanges) pc.tick = Math.max(0, pc.tick - startTick);
      segs = buildSegs();
    }

    /* --- decodifica del testo KAR ---
       Convenzioni supportate (variano a seconda dell'autore del file):
       - "/" , "\" , "<"  : inizio nuova riga
       - "%"               : accordo (es. %A7 , %Dmaj7) — non è testo
       - lo spazio iniziale separa la parola; senza spazio è una sillaba
       - senza marcatori, una pausa lunga (>= 2x gap mediano) = nuovo verso */
    let title = '', artist = '', language = '', version = '';
    /* v95.4 — eventi "accordo" (C, D, G, Am...) mischiati alle sillabe:
       alcuni .kar scrivono ogni accordo come evento di testo. Con l'ordine
       cronologico finivano DENTRO le parole ("giardiG no"). Si tolgono solo se
       sono un gruppo (>= 8): una parola isolata comune non viene toccata. */
    {
      const CHORD_EV = /^\s*[A-G](#|b|♯|♭)?(m|maj|min|sus|dim|aug|add)?\d*(\/[A-G](#|b)?)?\s*$/;
      const cand = rawText.filter(ev => CHORD_EV.test(ev.text) && ev.text.trim().length <= 5);
      if (cand.length >= 8) {
        const kill = new Set(cand);
        rawText = rawText.filter(ev => !kill.has(ev));
      }
    }
    /* v95 — tracce testo DUPLICATE: molti .kar storici (EasyKar95, "syncro")
       portano lo stesso testo su due tracce parallele; mettendo tutto insieme
       le righe venivano doppie ("Tut Tutti ti mi mi di dice"). Due tracce con
       quasi le stesse parole sono lo stesso testo replicato: si tiene la più
       ricca e si scarta l'altra. */
    {
      const byTr = new Map();
      for (let i = 0; i < rawText.length; i++) {
        const ev = rawText[i];
        if (ev.text.trim().startsWith('@')) continue;
        if (!byTr.has(ev.tr)) byTr.set(ev.tr, []);
        byTr.get(ev.tr).push(i);
      }
      const tracks = [...byTr.entries()].sort((a, b) => b[1].length - a[1].length);
      const insiemi = tracks.map(([, idx]) => {
        const set = new Set();
        for (const i of idx) for (const w of rawText[i].text.toLowerCase().split(/[^a-zà-ÿ']+/)) if (w.length >= 2) set.add(w);
        return set;
      });
      const scartate = new Set();
      for (let a = 0; a < tracks.length; a++) {
        if (scartate.has(a)) continue;
        for (let b = a + 1; b < tracks.length; b++) {
          if (scartate.has(b)) continue;
          let inter = 0;
          for (const w of insiemi[b]) if (insiemi[a].has(w)) inter++;
          const jac = inter / Math.max(1, Math.min(insiemi[a].size, insiemi[b].size));
          if (jac >= 0.6) scartate.add(b);
        }
      }
      const idxKill = new Set();
      tracks.forEach(([, idx], k) => { if (scartate.has(k)) for (const i of idx) idxKill.add(i); });
      if (idxKill.size) rawText = rawText.filter((_, i) => !idxKill.has(i));
    }
    /* v95 — ordine cronologico (eventi da più tracce: righe fuori sequenza) */
    rawText.sort((a, b) => a.tick - b.tick);
    const lyricEvents = [];       // {tick, text, nl}
    /* v93 — \r e \n sono MARCATORI DI RIGA come \ e /: molti file AMKAR
       mettono un evento "\r" da solo tra un verso e l'altro. Prima li
       cancellavamo e i versi si incollavano in un'unica riga fusa. */
    const TAG_CRED = /^(by\s|kar\s+by)|https?:|www\.|karaoke\b/i;
    let pendingNL = false;
    for (const ev of rawText) {
      const txt = ev.text.replace(/_/g, ' ').replace(/\r\n/g, '\n').replace(/\r/g, '\n');   // v95.2 — '_' = separatore di parola
      const segs = txt.split('\n');
      for (let si = 0; si < segs.length; si++) {
        const trimmed = segs[si].trim();
        if (!trimmed) continue;
        if (trimmed.startsWith('@')) {
          const tag = trimmed[1];
          const val = trimmed.slice(2).trim();
          if (tag === 'T' && !TAG_CRED.test(val)) { if (!title) title = val; else if (!artist) artist = val; }
          else if (tag === 'K' || tag === 'A') { if (val && !/karaoke|file|by |midi/i.test(val)) artist = val; }
          else if (tag === 'L') language = val;
          else if (tag === 'V') version = val;
          continue;
        }
        if (/^(reset|controller)\b/i.test(trimmed)) continue;   // marker di controllo MIDI
        const line = segs[si];
        let buf = '', nl = pendingNL || si > 0;
        pendingNL = false;
        const flush = () => {
          const lead = /^\s/.test(buf);
          const trail = /\s$/.test(buf);      // v43 — lo spazio finale SEPARA le parole
          const c = buf.replace(/\s+/g, ' ').trim();
          buf = '';
          if (!c) return;
          lyricEvents.push({ tick: ev.tick, text: (lead ? ' ' : '') + c + (trail ? ' ' : ''), nl });
          nl = false;
        };
        for (let i = 0; i < line.length; i++) {
          const ch = line[i];
          if (ch === '/' || ch === '\\' || ch === '<') { flush(); nl = true; continue; }
          if (ch === '%') {                                  // accordo: salta
            flush();
            i++;
            while (i < line.length && !/[\s\\/<%]/.test(line[i])) i++;
            i--;
            continue;
          }
          buf += ch;
        }
        flush();
        if (nl) pendingNL = true;     // l'evento finisce con un marcatore di riga
      }
      if (txt.endsWith('\n')) pendingNL = true;
    }

    // gap mediano tra eventi (in secondi)
    const gaps = [];
    for (let i = 1; i < lyricEvents.length; i++) {
      const g = tickToSec(lyricEvents[i].tick) - tickToSec(lyricEvents[i - 1].tick);
      if (g > 0.01) gaps.push(g);
    }
    gaps.sort((a, b) => a - b);
    const medGap = gaps.length ? gaps[Math.floor(gaps.length / 2)] : 0.5;
    const gapTh = Math.max(0.85, medGap * 2.0);

    const karaokeLines = [];      // {tick, chunks:[{t, text}]}
    let curLine = null;
    let prevT = -Infinity;
    for (const ev of lyricEvents) {
      const tSec = tickToSec(ev.tick);
      if (ev.nl) curLine = null;
      /* v93 — la pausa lunga spezza la riga SOLO su confine di parola:
         prima "margari|ta", "sei un mi|to" diventavano due righe */
      else if (curLine && (tSec - prevT) > gapTh && /^\s/.test(ev.text)) curLine = null;
      prevT = tSec;
      const lead = /^\s/.test(ev.text) ? ' ' : '';
      const trail = /\s$/.test(ev.text) ? ' ' : '';   // v43 — spazio finale = separa parole
      let content = lead + ev.text.replace(/\s+/g, ' ').trim() + trail;
      if (!content.trim()) continue;
      if (!curLine) { curLine = { tick: ev.tick, chunks: [] }; karaokeLines.push(curLine); }
      curLine.chunks.push({ t: ev.tick, text: content });
    }
    const lyrics = [];
    for (let i = 0; i < karaokeLines.length; i++) {
      const kl = karaokeLines[i];
      const nextTick = i + 1 < karaokeLines.length ? karaokeLines[i + 1].tick : kl.tick + 240;
      const text = kl.chunks.map(c => c.text).join('').replace(/\s+/g, ' ').trim();
      if (!text) continue;
      const chars = [];
      if (kl.chunks.length <= 1) {
        const a = tickToSec(kl.tick), b = tickToSec(nextTick);
        [...text].forEach((ch, ci) => chars.push({ t: a + (ci / Math.max(1, text.length)) * (b - a), text: ch }));
      } else {
        kl.chunks.forEach((c, ci) => {
          const a = tickToSec(c.t);
          const b = ci + 1 < kl.chunks.length ? tickToSec(kl.chunks[ci + 1].t) : tickToSec(nextTick);
          const span = Math.max(0.03, b - a);
          [...c.text].forEach((ch, k) => chars.push({ t: a + (k / Math.max(1, c.text.length)) * span, text: ch }));
        });
      }
      lyrics.push({
        t: tickToSec(kl.tick), text, chars,
        // chunk originali (sillabe KAR) con i loro tempi: servono per
        // colorare le parole seguendo le note e non a tempo uniforme
        chunks: kl.chunks.map(c => ({ t: tickToSec(c.t), text: c.text })),
      });
    }

    let lyricsNettole = lyrics.filter(l => !/^(reset|controller)\b/i.test(l.text));

    /* --- spaziatura del testo ---
       Molti file .kar contengono il testo "fuso" (Affidaunalacrimaalvento).
       Le righi che arrivano qui sono già sincronizzati: ridistribuiamo
       proporzionalmente i caratteri sulle nuove posizioni. */
    for (const lg of lyricsNettole) {
      if (!testoFuso(lg.text)) continue;
      const nuovo = riempiSpazi(lg.text);
      if (!nuovo || nuovo === lg.text) continue;
      lg.text = nuovo;
      lg.chars = ridistribuisciChars(lg);
    }

    const notes = rawNotes
      .map(n => ({ t: tickToSec(n.t0), dur: Math.max(0.05, tickToSec(n.t1) - tickToSec(n.t0)), midi: n.midi, vel: n.vel, ch: n.ch }))
      .sort((a, b) => a.t - b.t);

    /* v95.3 — traccia pitch per guida melodica e punteggio: la VOCE, non la batteria.
       La vecchia "nota più alta per slot" includeva il canale 9 (percussioni): in
       cumuli.kar l'85% delle note-pitch erano colpi di batteria, la guida fischiettava
       i tamburi e il punteggio giudicava sulle percussioni. Ora si sceglie il canale
       con note monofoniche allineate agli inizi delle sillabe (la firma dei karaoke
       veri: in cumuli.kar canale 5 = 72% note su sillaba) e se ne estrae la linea;
       se nessun canale è credibile si ripiega sulle note non-batteria come prima. */
    const silT = [];
    for (const lg of lyricsNettole) for (const c of (lg.chars || [])) silT.push(c.t);
    silT.sort((a, b) => a - b);
    const vicinoSillaba = (t) => {
      let lo = 0, hi = silT.length - 1;
      while (lo <= hi) {
        const m = (lo + hi) >> 1, d = silT[m] - t;
        if (Math.abs(d) < 0.09) return true;
        if (d < -0.09) lo = m + 1; else hi = m - 1;
      }
      return false;
    };
    const perCanale = new Map();
    for (const n of notes) {
      if (n.ch === 9) continue;
      if (!perCanale.has(n.ch)) perCanale.set(n.ch, []);
      perCanale.get(n.ch).push(n);
    }
    let chMel = null, punteggioCh = -Infinity;
    for (const [ch, ns] of perCanale) {
      if (ns.length < 8) continue;
      const ord = ns.slice().sort((a, b) => a.t - b.t);
      let sovrapp = 0;
      for (let i = 1; i < ord.length; i++) if (ord[i].t < ord[i - 1].t + ord[i - 1].dur - 0.02) sovrapp++;
      const mono = 1 - sovrapp / ord.length;
      let allin = 0;
      for (const n of ord) if (vicinoSillaba(n.t)) allin++;
      const ali = allin / ord.length;
      const media = ord.reduce((s, n) => s + n.midi, 0) / ord.length;
      const tess = (media >= 50 && media <= 78) ? 0.5 : -1;
      const score = ali * 6 + mono * 1.2 + tess;
      if (score > punteggioCh) { punteggioCh = score; chMel = ch; }
    }
    const sorgentePitch = (chMel !== null && punteggioCh >= 2.2)
      ? notes.filter(n => n.ch === chMel)
      : notes.filter(n => n.ch !== 9);
    const byStart = [];
    for (const n of sorgentePitch) {
      const key = Math.round(n.t * 20);
      if (!byStart[key] || n.midi > byStart[key].midi) byStart[key] = { s: n.t, e: n.t + n.dur, midi: n.midi };
    }
    const pitch = byStart
      .filter(Boolean)
      .sort((a, b) => a.s - b.s)
      .map(x => ({ s: x.s, e: x.e, midi: x.midi }));

    /* v95.4 — rileva la melodia SEGNAPOSTO: linee generate meccanicamente
       (una nota per sillaba, durate uniformi sulla griglia) che NON sono la
       melodia vera del brano (es. cumuli.kar: 98% note da 1s esatto, 3 durate
       distinte in tutta la linea). Per questi file guida melodica e punteggio
       seguirebbero note sbagliate: l'app li disattiva e suona base + testo. */
    let melodiaSegnaposto = false;
    if (pitch.length >= 40) {
      let uni = 0;
      for (const n of pitch) {
        const d = n.e - n.s;
        if (Math.abs(d - 1.0) < 0.02 || Math.abs(d - 0.5) < 0.02 || Math.abs(d - 1.5) < 0.02) uni++;
      }
      const dursSegnaposto = new Set(pitch.map(n => (n.e - n.s).toFixed(2)));
      melodiaSegnaposto = (uni / pitch.length >= 0.85) && dursSegnaposto.size <= 4;
    }

    /* pulizia minima delle righe: copyright, crediti e accordi non sono testo */
    const CREDITI = /(^\s*\*)|(\(c\)|copyright|all\s*rights?\s*reserved|general\s*midi|midi songs|edizioni|publishing|international midi|ed\. universo|\bsrl\b|sincro|synchro|sequenced by|musica midi|\*?the end\*?|karaokemania|this file comes from|gm\/gs|set-?up|by [a-z0-9]{2,}\b|kar by|amkar)/i;
    const TECNICI = ['melodia', 'melody', 'batteria', 'program', 'trump', 'brass', 'sys ex', 'gtr', 'drums', 'synth', 'archi', 'chitarra', 'tastiera', 'violin', 'viola', 'cello', 'flute', 'oboe', 'horn', 'piano', 'jazz', 'dr', 'str', 'celesta', 'organ', 'choir', 'strings', 'backing', 'karaoke', 'edizioni', 'publishing', 'copyright', 'channel', 'patch', 'distortion', 'steel', 'sweep', 'pizzicat', 'pizz', 'rev cymbal', 'mute', 'tapping', 'harmonics', 'arpegg', 'setup'];
    const isCopyright = l => CREDITI.test(l.text);
    const isTecnica = l => {
      const t = l.text.toLowerCase();
      let n = 0;
      for (const w of TECNICI) if (t.includes(w)) n++;
      return n >= 3;
    };
    const isAccordo = l => {
      const t = l.text.trim();
      if (t.length > 120) return false;
      const parole = t.split(/\s+/).filter(Boolean);
      if (parole.length === 1 && t.length >= 8 && /^[A-Ga-g0-9#b♯♭]+$/.test(t)) return true;
      if (parole.length < 2) return false;
      if (/^[A-Ga-g0-9\s#b♯♭\/]+$/.test(t)) return true;   // solo note/accordi
      const chord = /^[A-Ga-g](?:#|b|♯|♭)?(?:m|maj|min|sus|dim|aug|add)?\d*(?:\/[A-Ga-g])?$/;
      const n = parole.filter(w => chord.test(w)).length;
      return n / parole.length >= 0.7;
    };
    // etichette tecniche: "CH1: Bass", "Box Midi Messages", titoli tra virgolette, note tra parentesi
    const isEtichetta = (l) => {
      const t = l.text.trim();
      if (/^ch[\s.]*\d+\s*:?/i.test(t)) return true;        // "Ch.01 GS", "Ch 2 Bass"
      if (/^(box|word)\b/i.test(t)) return true;
      if (/^wordbox|word\s*box/i.test(t)) return true;
      if (/^seq[-\s]?\d*$/i.test(t)) return true;             // "Seq-1"
      if (/midifile/i.test(t)) return true;                    // "883Midifile"
      if (/^[\w\-.']+\.(mid|kar|midi|txt)$/i.test(t)) return true; // nomi file ("SENZAVER.MID")
      if (/^durata\b/i.test(t)) return true;
      if (/^instrumental\w*$/i.test(t)) return true;
      if (/^sys[\s.]*ex|midi[\s.]*ex|^exclusive\b/i.test(t)) return true;
      if (/^(served|rights?|reserved)\b/i.test(t)) return true;
      if (/kar\s*ao\s*k?e?\s*file|created?\s*with|easy\s*kar/i.test(t)) return true;   // "Ka ra ok e File crea tedwith Easy KAR"
      if (/^gs\s*[a-z]{0,3}$/i.test(t)) return true;
      if (/^[\d\s/.:\-]{1,12}$/.test(t) && /\d/.test(t)) return true;   // date/numeri ("4", "4/3/43")                                      // "GS U", "GS"
      if (/^["'].*["']$/.test(t)) return true;
      if (/^\(.*\)$/.test(t)) return true;
      if (/^midi\b/i.test(t)) return true;
      return false;
    };
    /* v95 — watermark di copyright INCASTRATI nella riga ("GRAZIE MI All right
       sreserv ed", "...ragnoGeneral Midi - G.Siviero 1993"): si taglia il
       watermark (non è testo cantato) e si tiene il verso vero */
    {
      const WM = /\b(all\s*rights?|rightsserved|sreserv|served|reserved|general\s*midi|g\.siviero|©|\(c\)\s*\d{4})/i;
      for (const l of lyricsNettole) {
        const m = WM.exec(l.text);
        if (!m) continue;
        const cut = m.index;
        if (cut <= 0) { l.text = ''; l.chars = []; continue; }
        l.text = l.text.slice(0, cut).replace(/[\s,;:.!]+$/, '');
        if (l.chars && l.chars.length > l.text.length) l.chars = l.chars.slice(0, Math.max(1, l.text.length));
      }
      lyricsNettole = lyricsNettole.filter(l => l.text.trim());
    }
    /* v95 — etichette di traccia come righe ("Bass", "Overd.Gt", "Clean gt",
       "Santur", "12 StrGt"): compaiono in gruppo (la "mappa strumenti" dei
       vecchi .kar). Si eliminano solo se le candidate sono >= 3 nel file, così
       una parola isolata comune (es. "Canto") non viene mai toccata. */
    {
      const PAROLE_TEC = new Set(['bass','basso','muted','clean','dist','dist.gt','gt','gtr','guitar','ac.guitar','melody','melodia','strings','string','slow','st','organ','organo','overd','overd.gt','overdgt','drum','drums','sax','brass','santur','folk','choir','cori','coro','synth','syn','atmosph','atmosphere','atmosphe','fretnois','fret','noise','slowstrn','piano','pno','tastiera','chitarra','archi','violin','viola','cello','flute','fl','oboe','horn','trump','trumpet','program','perc','pad','jazz','rock','voice','voices','vocoder','harpsi','harpsichord','celesta','ac','str','strgt','str1','str2','sys','exclusive','gs','lead','slap','batteria','backing','pluck','bowed','metallic','halo','sweep','timpani','square','saw','calliope','chiff','koto','kalimba','bagpipe','fiddle','shanai','agogo','taiko','tom','steel','mel','cho','brs','drms','gt1','gt2','bass1','bass2','canto','voce','choir','mg','cg','gm','nylon','delay','solo','amp','hall','room','chorus','flanger','phaser','ref','euphonium','trombone','tuba','banjo','sitar','shamisen','tinkle','castanet','shaku','whistle','ocarina','charang','fifths','basslead','newage','warm','polysynth','goblins','echoes','sci','crystal','brightness','rain','soundtrack','tringle','rev','mute','tap','slap','arp','arpegg','pizz','pizzicat']);
      const isEtichettaParola = (l) => {
        const parole = l.text.toLowerCase().split(/[^a-z0-9'.]+/).filter(Boolean).map(w => w.replace(/^\.+|\.+$/g, ''));
        if (!parole.length || parole.length > 3) return false;
        if (l.text.trim().length > 16) return false;
        return parole.every(w => PAROLE_TEC.has(w));
      };
      const candidati = lyricsNettole.filter(isEtichettaParola);
      if (candidati.length >= 3) {
        const kill = new Set(candidati);
        lyricsNettole = lyricsNettole.filter(l => !kill.has(l));
      }
    }
    /* v95 — righe "rumore" (dati binari finiti nei meta, sigle di sequencer):
       molte parole lunghe e quasi nessuna parola del dizionario */
    {
      const hasW = (x) => {
        const y = x.toLowerCase();
        return DICT.has(y) || (DICT_GRANDE && (DICT_GRANDE.has(y) || (DICT_GRANDE_N && DICT_GRANDE_N.has(y))));
      };
      for (const l of lyricsNettole) {
        const parole = [...new Set(l.text.split(/[^A-Za-zÀ-ÿ']+/).filter(w => w.length >= 3).map(w => w.toLowerCase()))];
        if (parole.length < 7) continue;
        const hits = parole.filter(hasW).length;
        if (hits / parole.length < 0.45) l.text = '';   // v95.1 — quasi tutte parole inesistenti = rumore
      }
      lyricsNettole = lyricsNettole.filter(l => l.text.trim());
    }
    if (!title) {
      const q = lyricsNettole.find(l => /^["']\s*[^"']{3,}/.test(l.text.trim()));
      if (q) {
        const m = q.text.trim().match(/^["']\s*([^"']{3,}?)/);
        if (m) title = m[1].trim();
      }
    }
    let lyricsPulite = lyricsNettole.filter(l => !isCopyright(l) && !isAccordo(l) && !isTecnica(l) && !isEtichetta(l));
    /* v93 — eventi "titolo" prima dell'header kar (es. "Hanno uc" di
       WinKaraoke Creator): sono testatine, non versi cantati */
    const titoloPref = (title || '').toLowerCase().trim();
    if (titoloPref.length >= 6) {
      lyricsPulite = lyricsPulite.filter(l => {
        const t = l.text.toLowerCase().trim();
        if (l.t >= 6 || t.length < 4) return true;
        return !(titoloPref.startsWith(t) || t.startsWith(titoloPref));
      });
    }
    for (const l of lyricsPulite) {
      /* v93 — parole incollate parziali ("trafficoda", "glistop"): anche
         quando la riga ha gli spazi, le parole lunghe sospette vengono
         riprovate col dizionario; poi si uniscono le parole spezzate */
      try {
        const partiW = l.text.split(/(\s+)/);
        let cambiato = false;
        for (let pi = 0; pi < partiW.length; pi++) {
          const w = partiW[pi];
          if (w.length > 10 && !/^\s+$/.test(w) && /[a-zA-Z\u00C0-\u017F]/.test(w)) {
            const nuovo = riempiSpazi(w, null, true);
            /* accettiamo SOLO split in esattamente 2 parole vere del
               dizionario: "trafficoda" -> "traffico da" ok, ma
               "appuntamento" -> "app un tamento" NO */
            if (nuovo && nuovo !== w) {
              const pp = nuovo.split(' ').filter(Boolean);
              const normW = (x) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
              const has = (x) => DICT_GRANDE && (DICT_GRANDE.has(x) || DICT_GRANDE.has(normW(x)) ||
                            (typeof DICT_GRANDE_N !== 'undefined' && DICT_GRANDE_N && (DICT_GRANDE_N.has(x) || DICT_GRANDE_N.has(normW(x)))));
              if (pp.length === 2 && pp[0].length >= 2 && pp[1].length >= 2 && pp.every(has)) {
                partiW[pi] = nuovo; cambiato = true;
              }
            }
          }
        }
        if (cambiato) { l.text = partiW.join(''); l.chars = ridistribuisciChars(l); }
        l.text = unisciParole(l.text);
      } catch (e) { /* noop */ }
      const t = normalizzaAccenti(l.text);
      if (t !== l.text) {
        l.text = t;
        if (l.chars) for (let i = 0; i < t.length; i++) if (l.chars[i]) l.chars[i].text = t[i];
      }
      /* anche i chunk (sillabe) vanno normalizzati, altrimenti il
         conteggio dei caratteri non corrisponde al testo della riga */
      if (l.chunks) for (const c of l.chunks) c.text = normalizzaAccenti(c.text);
    }

    let duration = 0;
    if (notes.length) duration = Math.max(...notes.map(n => n.t + n.dur));
    if (lyricsPulite.length) duration = Math.max(duration, lyricsPulite[lyricsPulite.length - 1].t + 2);

    /* v54 — alcuni MIDI hanno note senza note-off, eventi sporchi o
       testo con tempi assurdi: la durata risultante e' gigantesca (ore).
       Strategia: taglia le note con durata implausibile (>20 s), prendi
       la fine «vera» della musica (98° percentile delle note sane) e
       tieni il testo solo fino a poco dopo quella fine. */
    if (rawNotes.length) {
      const maxNoteTick = rawNotes.reduce((m, n) => Math.max(m, n.t1), 0);
      const secByNote = tickToSec(maxNoteTick);   // v93 — rispetta i cambi di tempo in corsa
      if (secByNote > 30 && secByNote < duration) duration = secByNote;
    }
    if (duration > 900) {
      for (const n of notes) {
        if (n.dur > 20) n.dur = 20;
        if (n.t < 0) n.t = 0;
      }
      /* v55 — la musica vera finisce dove comincia il «gran silenzio»:
         un gap di oltre 20 s tra una nota e la successiva significa che
         quel che resta sono eventi sparsi/sporchi, non la canzone. */
      notes.sort((a, b) => a.t - b.t);
      let fineNote = 0;
      for (let i = 0; i < notes.length; i++) {
        if (i > 0 && notes[i].t - notes[i - 1].t > 20) break;
        fineNote = Math.max(fineNote, notes[i].t + notes[i].dur);
      }
      /* stesso criterio per il testo */
      let fineTesto = 0;
      for (let i = 0; i < lyricsPulite.length; i++) {
        if (i > 0 && lyricsPulite[i].t - lyricsPulite[i - 1].t > 20) break;
        fineTesto = Math.max(fineTesto, lyricsPulite[i].t);
      }
      let fine = fineNote;
      if (fineTesto > 30) fine = Math.max(fine, Math.min(fineTesto + 3, fineNote * 1.2 + 10));
      if (fine > 30) {
        duration = fine;
        for (const n of notes) {
          if (n.t > duration) n.t = Math.max(0, duration - 0.1);
          if (n.t + n.dur > duration) n.dur = Math.max(0.1, duration - n.t);
        }
        while (lyricsPulite.length && lyricsPulite[lyricsPulite.length - 1].t > duration + 2) lyricsPulite.pop();
      }
    }

    const progChangesSec = progChanges
      .map(pc => ({ t: tickToSec(pc.tick), ch: pc.ch, bank: pc.bank, prog: pc.prog }))
      .sort((a, b) => a.t - b.t);

    /* --- alcuni file hanno i "program change" in una traccia di setup
       posizionata alla fine (es. tick 15444): senza questa correzione i
       primi minuti suonano tutti come piano (programma 0). Se un canale ha
       un unico cambio di strumento e arriva dopo la sua prima nota, lo
       anticipiamo alla prima nota. */
    const firstNoteAt = new Array(16).fill(Infinity);
    for (const n of notes) if (n.t < firstNoteAt[n.ch]) firstNoteAt[n.ch] = n.t;
    const countByCh = new Array(16).fill(0);
    for (const pc of progChangesSec) countByCh[pc.ch]++;
    for (const pc of progChangesSec) {
      if (countByCh[pc.ch] !== 1) continue;
      const fn = firstNoteAt[pc.ch];
      if (isFinite(fn) && pc.t > fn + 2) pc.t = Math.max(0, fn);
    }
    progChangesSec.sort((a, b) => a.t - b.t);

    /* i controlli vengono dati in secondi, come le note e i program change */
    const ccSec = ccEvents
      .map(e => ({ t: tickToSec(e.tick), ch: e.ch, cc: e.cc, val: e.val }))
      .sort((a, b) => a.t - b.t);
    const bendSec = bendEvents
      .map(e => ({ t: tickToSec(e.tick), ch: e.ch, val: e.val }))
      .sort((a, b) => a.t - b.t);
    const bendRangeSec = bendRangeEv
      .map(e => ({ t: tickToSec(e.tick), ch: e.ch, range: e.range }))
      .sort((a, b) => a.t - b.t);

    return {
      format, ppq, title, artist, language, version, trackName,
      lyrics: lyricsPulite, notes, pitch, melodiaSegnaposto, melodiaCh: (chMel !== null && punteggioCh >= 2.2) ? chMel : -1, duration, programs, progChanges: progChangesSec,
      cc: ccSec, bend: bendSec, bendRange: bendRangeSec, trackNames,
      startOffset,
    };
  }

  /* ---------------- spaziatura automatica ----------------
     Molti .kar hanno il testo fuso ("Affidaunalacrimaalvento").
     Lo ridividiamo in parole con un dizionario italiano e un'euristica
     sulle sequenze consonantiche. */

  // articoli, preposizioni (semplici e articolate), pronomi, avverbi, verbi e
  // aggettivi italiani frequenti — serve a riconoscere le parole brevi
  const PAROLE = (`il lo la i gli le un uno una
del dello della dei degli delle
al allo alla ai agli alle
dal dallo dalla dai dagli dalle
sul sullo sulla sui sugli sulle
nel nello nella nei negli nelle
col coi ccol
pel poi
di a da in con su per tra fra
che chi cui quale quali quanto quanta quanti quante
dove quando come perché poiché siccome affinché
e o ma se pure neppure nemmeno neanche
anche solo proprio davvero certo sicuro
non si mi ti ci vi ne
io tu egli ella esso essa noi voi essi esse
me te sé ci vi
questo questa questi queste quello quella quelli quelle
mio mia miei mie tuo tua tuoi tue suo sua suoi sue
nostro nostra nostri nostre vostro vostra vostri vostre loro
ogni tutto tutta tutti tutte alcuni alcune nessuno nessuna nessun
altro altra altri altre stesso stessa stessi stesse
medesimo medesima tale tali certo certa certi certe
stato stata stati state
sono sei era eri eravamo eravate siamo siete sia siate
ho hai ha abbiamo avete
posso può possiamo potete
devo devi dobbiamo dovete
voglio vuoi vuole vogliamo volete
so sai sa sappiamo sapete
sto stai sta stiamo state
vado vai va andiamo andate
faccio fai fa facciamo fate
dico dici dice diciamo dite
vado vengo vieni viene veniamo venite
dò dai dà diamo date
do dà diamo date
bene male meglio peggio
sempre mai spesso insieme ancora già
forse adesso allora intanto mentre dopo prima durante
sopra sotto davanti dietro vicino lontano dentro fuori
contro verso presso lungo attraverso accanto
perciò quindi dunque infatti cioè ossia
ora ieri oggi domani
più meno molto poco troppo tanto
sì no
amore cuore vita anima tempo notte giorno sole luna cielo mare vento pioggia
strada casa porta occhi mani bocca labbra voce silenzio sogno sogni ricordo
passione dolcezza gioia pena tristezza felicità libertà verità
canto canzone musica ritmo melodia armonia nota accordo strumento chitarra
batteria basso tastiera orchestra coro
piccolo grande lungo corto alto basso forte bello brutto chiaro scuro
bianco nero rosso blu verde giallo
verde prato albero fiore foglia radice frutto seme
sangue pelle ossa carne respiro battito
donna uomo ragazza ragazzo bambino bambina madre padre figlio figlia
fratello sorella nonno nonna amico amica
città paese montagna collina valle fiume lago oceano spiaggia
stella stelle nuvola pioggia neve ghiaccio temporale
mattina sera mezzanotte mezzogiorno alba tramonto
primavera estate autunno inverno
luce ombra colore forma linea punto spazio
mondo terra
tutto niente nulla qualcosa qualcuno
l' un' dell' all' dall' sull' nell' coll' po'
d' c' s' n' m' t' v' quest'
a e i o u
io te
cosa
già più però perciò così qua quì lì là sù giù città virtù
`).toLowerCase().split(/[^a-zàèéìòù']+/)
  .filter(w => w.length >= 3 || new Set(['di', 'da', 'in', 'un', 'il', 'lo', 'la', 'ma', 'se', 'tu', 'io', 'ci', 'ne', 'mi', 'ti', 'vi', 'si', 'che', 'chi', 'cui']).has(w));

  const DICT = new Set(PAROLE);

  // dizionario esteso (data/dizionario.txt) caricato in background dall'app
  let DICT_GRANDE = null;
  let DICT_GRANDE_N = null;   // stesso dizionario senza accenti
  let _dictPromise = null;
  async function caricaDizionario(url) {
    if (!_dictPromise) {
      _dictPromise = (async () => {
        try {
          const r = await fetch(url || 'data/dizionario.txt');
          if (!r.ok) return false;
          const txt = await r.text();
          const parole = txt.split(/\r?\n/).map(w => w.trim().toLowerCase()).filter(Boolean);
          DICT_GRANDE = new Set(parole);
          DICT_GRANDE_N = new Set(parole.map(w => w.normalize('NFD').replace(/[\u0300-\u036f]/g, '')));
          return true;
        } catch (e) { return false; }
      })();
    }
    return _dictPromise;
  }

  function haVocale(s) { return /[aeiouàèéìòù]/i.test(s); }
  // sequenze consonantiche improbabili in italiano
  const CONS_LUNGA = /[bcdfghjklmnpqrstvwxyz]{5,}/i;   // 5+ consonanti consecutive
  const CONS_TRIPLA = /([bcdfghjklmnpqrstvwxyz])\1{3,}/i; // 4+ consonanti uguali
  // onsets iniziali validi in italiano
  const ONSET = new Set(['br', 'cr', 'cl', 'dr', 'fr', 'fl', 'gr', 'gl', 'pr', 'pl',
    'tr', 'sp', 'st', 'sc', 'sf', 'sv', 'sl', 'sm', 'sn', 'sr', 'sgr', 'sch', 'sci',
    'squ', 'str', 'spr', 'scr', 'gn', 'ps', 'pt', 'cn']);

  function parolaCosto(p, dict) {
    const q = p.toLowerCase();
    if (!q) return 1;
    const D = dict || DICT_GRANDE || DICT;
    const qn = q.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    // parole con apostrofo finale: "citta'" -> "citta" (elisione/troncamento)
    const q2 = q.endsWith("'") ? q.slice(0, -1) : q;
    const q2n = q2 !== q ? q2.normalize('NFD').replace(/[\u0300-\u036f]/g, '') : qn;
    let c = 0.35;                       // costo fisso per ogni confine di parola
    const okN = DICT_GRANDE_N ? (DICT_GRANDE_N.has(qn) || (q2 !== q && DICT_GRANDE_N.has(q2n))) : false;
    if (D.has(q) || D.has(qn) || okN || (q2 && q2 !== q && (D.has(q2) || D.has(q2n)))) {
      c -= 0.25;
      if (q.length <= 2) c += 0.20;          // preferisci parole più lunghe
    } else {
      if (q.length === 1) c += /[aeiouàèéìòù]/i.test(q) ? 1.2 : 6;
      if (!haVocale(q)) c += 5;
      c += q.length * 0.25;
      if (CONS_LUNGA.test(q)) c += 5;
      if (CONS_TRIPLA.test(q)) c += 4;
      if (q.length > 10) c += 1;
      // inizio con un gruppo che non esiste in italiano
      const m = q.match(/^[bcdfghjklmnpqrstvwxyz]{2,}/);
      if (m && !ONSET.has(m[0])) c += 2.5;
    }
    return Math.max(0.05, c);
  }

  // sequenze di consonanti che in italiano possono stare all'inizio di parola
  const ONSET_OK = new Set(['br', 'cr', 'cl', 'dr', 'fr', 'fl', 'gr', 'gl', 'pr', 'pl', 'tr', 'dr', 'sp', 'st', 'sc', 'sf', 'sv', 'sl', 'sm', 'sn', 'sr', 'sgr', 'sch', 'sci', 'squ', 'str', 'spr', 'scr', 'gn', 'ps', 'pt', 'cn', 'tm', 'zm']);

  function normalizzaAccenti(s) {
    const map = { a: 'à', e: 'è', i: 'ì', o: 'ò', u: 'ù', A: 'À', E: 'È', I: 'Ì', O: 'Ò', U: 'Ù' };
    return String(s).replace(/([aeiouAEIOU])`/g, (m, c) => map[c] || (c + '`'));
  }

  function riempiSpazi(raw, dict, forza) {
    const D = dict || DICT_GRANDE || DICT;
    const s = normalizzaAccenti(String(raw)).trim();
    if (!s) return s;
    if (!forza && !testoFuso(s)) return s;
    // rimuovo gli spazi: il testo è "fuso"
    const src = s;
    const idxMap = [];
    let senza = '';
    for (let i = 0; i < src.length; i++) if (src[i] !== ' ') { senza += src[i]; idxMap.push(i); }
    const n = senza.length;
    if (n < 4) return s;
    // confini forzati: maiuscola interna dopo minuscola
    const forzati = new Set();
    for (let i = 1; i < n; i++) {
      const c = senza[i], p = senza[i - 1];
      if (c >= 'A' && c <= 'Z' && p >= 'a' && p <= 'z') forzati.add(i);
    }
    const INF = 1e18;
    const cost = new Array(n + 1).fill(INF);
    const prev = new Array(n + 1).fill(-1);
    cost[0] = 0;
    for (let i = 1; i <= n; i++) {
      const maxLen = Math.min(24, i);
      for (let L = 1; L <= maxLen; L++) {
        const j = i - L;
        // non spezzare una parola forzata: se i è un confine forzato, va bene solo
        // se la parola inizia in j (j può essere confine forzato o inizio)
        const parola = senza.slice(j, i);
        let c = parolaCosto(parola, D);
        // una parola non può contenere un confine forzato interno
        let interna = false;
        for (let k = j + 1; k < i; k++) if (forzati.has(k)) { interna = true; break; }
        if (interna) c += 50;
        if (cost[j] + c < cost[i]) { cost[i] = cost[j] + c; prev[i] = j; }
      }
    }
    const parole = [];
    let i = n;
    while (i > 0) { const j = prev[i]; if (j < 0) return s; parole.push(senza.slice(j, i)); i = j; }
    parole.reverse();
    let out = parole.join(' ');
    // apostrofo: niente spazio prima, spazio dopo
    out = out.replace(/\s*'\s*/g, "'");      // elisioni: l'altra , c'è , un'amica
    out = out.replace(/ {2,}/g, ' ').replace(/ ([,.;:!?])/g, '$1').trim();
    // correggo le preposizioni articolate scisse dal DP: "la mico" -> "la mico" (non correggiamo)
    return out;
  }

  /* Corregge le parole spezzate per errore ("accan to" -> "accanto"):
     unisce due parole adiacenti solo se ENTRAMBE non sono nel dizionario
     e la parola unita invece c'è. Così non tocca i testi in inglese
     ("And I", "got to") né le coppie di parole italiane legittime. */
  function unisciParole(s) {
    const D = DICT_GRANDE;
    if (!D) return s;
    const N = DICT_GRANDE_N || D;
    const has = (w) => {
      if (!w) return false;
      const n = w.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      return D.has(w) || D.has(n) || N.has(w) || N.has(n);
    };
    const parti = String(s).split(/(\s+)/);
    const out = [];
    for (let i = 0; i < parti.length; i++) {
      const p = parti[i];
      if (!p || /^\s+$/.test(p)) { out.push(p); continue; }
      const q = parti[i + 2];
      if (q && !/^\s+$/.test(q)) {
        const a = p.toLowerCase(), b = q.toLowerCase(), u = (p + q).toLowerCase();
        /* v43 — unire solo se l'unita' e' una parola nota e lunga almeno 5:
           «re member» -> «remember» si unisce, «I re» -> «Ire» no */
        if (has(u) && u.length >= 5 && (!has(a) || !has(b))) { out.push(p + q); i += 2; continue; }
      }
      out.push(p);
    }
    return out.join('');
  }

  /* ============================================================
     Testo giusto da rete + tempi del file MIDI
     ------------------------------------------------------------
     I file .kar contengono spesso un testo "fuso" o trascritto male
     (es. "con gli occhineri eiltuosapor" invece di "con gli occhi neri
     e il tuo sapor"). Qui alliniamo un testo pulito (da rete) ai tempi
     delle sillabe del file: così le parole sono quelle giuste e restano
     sincronizzate con la musica.
     ============================================================ */
  function normAllineamento(s) {
    return String(s == null ? '' : s)
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9']/g, '');
  }

  /* righeMidi: [{t, text, chars?}]  ·  testoWeb: testo multilinea
     Ritorna [{time, text, chars}] oppure null se l'allineamento non è
     abbastanza sicuro (testo diverso, rete assente…). */
  function allineaLyrics(righeMidi, testoWeb) {
    if (!righeMidi || !righeMidi.length || !testoWeb) return null;

    /* --- 1. sorgente: ogni carattere del file con il suo tempo --- */
    const src = [];
    for (let i = 0; i < righeMidi.length; i++) {
      const r = righeMidi[i];
      const next = i + 1 < righeMidi.length ? righeMidi[i + 1].t : r.t + 2.5;
      const testo = String(r.text || '');
      if (r.chars && r.chars.length) {
        for (const c of r.chars) {
          const nc = normAllineamento(c.text);
          if (!nc) continue;
          for (let k = 0; k < nc.length; k++) src.push({ c: nc[k], t: c.t });
        }
      } else {
        const tot = Math.max(0.2, next - r.t);
        let q = 0;
        const ns = [...testo].filter(ch => !/\s/.test(ch)).length || 1;
        for (const ch of testo) {
          if (/\s/.test(ch)) continue;
          const nc = normAllineamento(ch);
          const t = r.t + (q / ns) * tot;
          for (let k = 0; k < nc.length; k++) src.push({ c: nc[k], t });
          q++;
        }
      }
    }
    if (src.length < 12) return null;

    /* --- 2. destinazione: il testo da rete, riga per riga --- */
    const righeWeb = String(testoWeb).split(/\r?\n/);
    const dst = [];                       // {c, orig, riga}
    righeWeb.forEach((r, ri) => {
      for (const ch of String(r)) {
        const nc = normAllineamento(ch);
        if (!nc) continue;
        for (let k = 0; k < nc.length; k++) dst.push({ c: nc[k], orig: ch, riga: ri });
      }
    });
    if (dst.length < 12) return null;
    /* oltre questa lunghezza la banda costerebbe troppa memoria: meglio
       restare sul testo del file */
    if (dst.length > 6000 || src.length > 6000) return null;

    /* --- 3. LCS «a banda»: accoppia i caratteri uguali in ordine ---
       La matrice intera costerebbe n×m interi (decine di MB su un testo
       lungo); i due testi sono la stessa canzone, quindi l'allineamento
       resta vicino alla diagonale: basta una banda di ±B caratteri. */
    const n = dst.length, m = src.length;
    const B = 420, W = 2 * B + 1;
    const sc = new Uint8Array((n + 1) * W);       // 0 = su, 1 = sinistra, 2 = diagonale
    let prev = new Int32Array(W).fill(-1);
    for (let k = 0; k <= B; k++) prev[k] = 0;     // riga 0: j = 0…B
    for (let i = 1; i <= n; i++) {
      const cur = new Int32Array(W).fill(-1);
      const base = i * W;
      for (let k = 2 * B; k >= 0; k--) {
        const j = i + B - k;
        if (j < 0 || j > m) continue;
        let best = -1, scelta = 0;
        if (k - 1 >= 0 && prev[k - 1] > best) { best = prev[k - 1]; scelta = 0; }
        if (k + 1 <= 2 * B && cur[k + 1] > best) { best = cur[k + 1]; scelta = 1; }
        if (prev[k] >= 0) {
          const v = prev[k] + ((j >= 1 && dst[i - 1].c === src[j - 1].c) ? 1 : 0);
          if (v > best) { best = v; scelta = 2; }
        }
        cur[k] = best;
        sc[base + k] = scelta;
      }
      prev = cur;
    }
    const tempi = new Float64Array(n).fill(NaN);
    let i = n, j = m, coppiati = 0;
    while (i > 0 && j > 0) {
      const k = i - j + B;
      if (k < 0 || k > 2 * B) break;               // fuori banda: testo diverso
      const s = sc[i * W + k];
      if (s === 2) {
        if (dst[i - 1].c === src[j - 1].c) { tempi[i - 1] = src[j - 1].t; coppiati++; }
        i--; j--;
      } else if (s === 0) i--;
      else j--;
    }
    if (coppiati / n < 0.5) return null;          // testo troppo diverso

    /* --- 4. i buchi prendono il tempo interpolato tra i vicini --- */
    let a = -1;
    for (let k = 0; k < n; k++) {
      if (!isNaN(tempi[k])) { a = k; continue; }
      let b = k;
      while (b < n && isNaN(tempi[b])) b++;
      const ta = a >= 0 ? tempi[a] : (b < n ? tempi[b] : 0);
      const tb = b < n ? tempi[b] : ta;
      const span = (b - a) > 0 ? (b - a) : 1;
      for (let q = k; q < b; q++) tempi[q] = ta + (tb - ta) * ((q - a) / span);
      k = b;
    }

    /* --- 5. ricostruisce le righe con testo giusto e tempi giusti --- */
    const out = [];
    for (let ri = 0; ri < righeWeb.length; ri++) {
      const testo = String(righeWeb[ri]).trim();
      if (!testo) continue;
      const mie = [];
      for (let k = 0; k < n; k++) if (dst[k].riga === ri) mie.push(k);
      if (mie.length < 2) continue;                       // riga senza tempo
      const copertura = mie.filter(k => !isNaN(tempi[k])).length / mie.length;
      if (copertura < 0.55) continue;                     // riga estranea
      const t0 = tempi[mie[0]];
      const chars = [];
      let p = 0;
      for (const ch of testo) {
        const nc = normAllineamento(ch);
        const t = mie[p] != null && !isNaN(tempi[mie[p]])
          ? tempi[mie[p]]
          : (chars.length ? chars[chars.length - 1].t : t0);
        chars.push({ t, text: ch });
        if (nc) p++;
      }
      if (chars.length) out.push({ time: t0, text: testo, chars });
    }
    if (out.length < 3) return null;
    return out;
  }

  /* una riga è "fusa" se ha parole lunghissime o pochi spazi per la lunghezza */
  function testoFuso(s) {
    const t = String(s || '');
    const parole = t.split(/\s+/).filter(Boolean);
    if (parole.some(p => p.length > 13)) return true;
    const spazi = (t.match(/ /g) || []).length;
    return t.length > 25 && spazi < t.length / 12;
  }

  /* ridistribuisce i caratteri sul nuovo testo (dopo la spaziatura) */
  function ridistribuisciChars(lg) {
    const testo = lg.text || '';
    if (!testo) return lg.chars;
    const ts = (lg.chars || []).map(c => c.t).filter(isFinite);
    let a = ts.length ? Math.min(...ts) : lg.t;
    let b = ts.length ? Math.max(...ts) : lg.t + 2;
    if (!(b > a)) b = a + 2;
    const chars = [];
    [...testo].forEach((ch, i) => chars.push({ t: a + (i / Math.max(1, testo.length)) * (b - a), text: ch }));
    return chars;
  }

  /* ---------------- scrittura .kar ---------------- */

  function latin1(s) {
    const out = [];
    for (const ch of String(s)) out.push(ch.charCodeAt(0) & 0xFF);
    return out;
  }

  function meta(type, dataBytes) {
    return [0xFF, type, ...varlenBytes(dataBytes.length), ...dataBytes];
  }

  function buildKar(opts) {
    const ppq = 480;
    const bpm = Math.max(20, Math.min(400, opts.bpm || 120));
    const usq = Math.round(60000000 / bpm);
    const secToTick = s => Math.max(0, Math.round(s * ppq * 1000000 / usq));

    const events = [];
    const push = (tick, bytes) => events.push({ tick, bytes });

    const title = opts.title || 'Karaoke';
    const artist = opts.artist || '';
    push(0, meta(0x03, latin1(title)));                       // nome traccia
    push(0, meta(0x01, latin1('@T' + title)));               // titolo KAR
    push(0, meta(0x01, latin1('@L' + (opts.language || 'Italian'))));
    if (artist) push(0, meta(0x01, latin1('@K' + artist)));
    push(0, [0xFF, 0x51, 0x03, (usq >>> 16) & 0xFF, (usq >>> 8) & 0xFF, usq & 0xFF]);
    push(0, meta(0x58, [4, 2, 24, 8]));                      // 4/4
    push(0, [0xC0, opts.melodyProgram != null ? opts.melodyProgram : 73]); // program change (flauto)

    // testo: un evento per riga, con marcatore di nuova riga "/" (standard KAR)
    for (const l of (opts.lines || [])) {
      if (!l || !l.text) continue;
      push(secToTick(l.time), meta(0x01, latin1('/' + l.text.replace(/\s+/g, ' ').trim())));
    }

    // melodia guida (dalla track note, se presente)
    for (const n of (opts.pitch || [])) {
      const t0 = secToTick(n.s), t1 = secToTick(n.e);
      push(t0, [0x90, Math.max(0, Math.min(127, Math.round(n.midi))), 64]);
      push(Math.max(t0 + 1, t1), [0x80, Math.max(0, Math.min(127, Math.round(n.midi))), 0]);
    }

    // fine traccia
    let maxTick = 0;
    for (const e of events) maxTick = Math.max(maxTick, e.tick);
    push(maxTick + ppq, [0xFF, 0x2F, 0x00]);

    events.sort((a, b) => a.tick - b.tick);

    const trk = [];
    let last = 0;
    for (const e of events) {
      trk.push(...varlenBytes(e.tick - last), ...e.bytes);
      last = e.tick;
    }

    const header = [0x4D, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, (ppq >> 8) & 0xFF, ppq & 0xFF];
    const trkHead = [0x4D, 0x54, 0x72, 0x6B,
      (trk.length >>> 24) & 0xFF, (trk.length >>> 16) & 0xFF, (trk.length >>> 8) & 0xFF, trk.length & 0xFF];
    return new Uint8Array([...header, ...trkHead, ...trk]);
  }

  return { parse, buildKar, riempiSpazi, unisciParole, caricaDizionario, allineaLyrics, normAllineamento };
})();


if (typeof module !== 'undefined' && module.exports) module.exports = MIDI;
