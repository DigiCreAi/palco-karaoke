/* ============================================================
 * PALCO — SoundFont 2 (SF2): lettore + player
 * Riproduce i file MIDI (.kar/.mid) con un vero banco GM:
 * niente oscillatori né strumenti "costruiti", solo i campioni
 * reali del SoundFont (General MIDI).
 * ============================================================ */
'use strict';

const SF2 = (() => {

  /* ---------------- lettura del file ---------------- */
  function parse(arrayBuffer) {
    const dv = new DataView(arrayBuffer);
    const u8 = o => dv.getUint8(o);
    const u16 = o => dv.getUint16(o, true);
    const u32 = o => dv.getUint32(o, true);
    const ascii = (o, n) => {
      let s = '';
      for (let i = 0; i < n; i++) s += String.fromCharCode(dv.getUint8(o + i));
      return s;
    };
    const name20 = o => ascii(o, 20).replace(/\0[\s\S]*$/, '').trim();

    if (ascii(0, 4) !== 'RIFF' || ascii(8, 4) !== 'sfbk') throw new Error('SoundFont non valido');

    let pos = 12;
    const pdta = {}, sdta = {};
    while (pos + 8 <= dv.byteLength) {
      const id = ascii(pos, 4), size = u32(pos + 4);
      const body = pos + 8;
      if (id === 'LIST') {
        const form = ascii(body, 4);
        let p = body + 4;
        const end = Math.min(body + size, dv.byteLength);
        while (p + 8 <= end) {
          const sid = ascii(p, 4), ssz = u32(p + 4);
          const d = p + 8;
          if (form === 'pdta') pdta[sid] = { off: d, len: ssz };
          else if (form === 'sdta') sdta[sid] = { off: d, len: ssz };
          p = d + ssz + (ssz & 1);
        }
      }
      pos = body + size + (size & 1);
    }

    const readGens = (chunk, cb) => {
      if (!chunk) return;
      const n = Math.floor(chunk.len / 4);
      for (let i = 0; i < n; i++) {
        const o = chunk.off + i * 4;
        let amt = u16(o + 2);
        if (amt >= 32768) amt -= 65536;
        cb(u16(o), amt);
      }
    };

    const presets = [];
    if (pdta.phdr) {
      const n = Math.floor(pdta.phdr.len / 38);
      for (let i = 0; i < n; i++) {
        const o = pdta.phdr.off + i * 38;
        presets.push({ name: name20(o), prog: u16(o + 20), bank: u16(o + 22), bag: u16(o + 24) });
      }
    }
    const pbag = [];
    if (pdta.pbag) {
      const n = Math.floor(pdta.pbag.len / 4);
      for (let i = 0; i < n; i++) pbag.push(u16(pdta.pbag.off + i * 4));
    }
    const pgen = [];
    readGens(pdta.pgen, (op, amt) => pgen.push({ op, amt }));

    const inst = [];
    if (pdta.inst) {
      const n = Math.floor(pdta.inst.len / 22);
      for (let i = 0; i < n; i++) {
        const o = pdta.inst.off + i * 22;
        inst.push({ name: name20(o), bag: u16(o + 20) });
      }
    }
    const ibag = [];
    if (pdta.ibag) {
      const n = Math.floor(pdta.ibag.len / 4);
      for (let i = 0; i < n; i++) ibag.push(u16(pdta.ibag.off + i * 4));
    }
    const igen = [];
    readGens(pdta.igen, (op, amt) => igen.push({ op, amt }));

    const samples = [];
    if (pdta.shdr) {
      const n = Math.floor(pdta.shdr.len / 46);
      for (let i = 0; i < n; i++) {
        const o = pdta.shdr.off + i * 46;
        samples.push({
          name: name20(o),
          start: u32(o + 20), end: u32(o + 24),
          sstart: u32(o + 28), send: u32(o + 32),
          rate: u32(o + 36), orig: u8(o + 40), pitchCorr: dv.getInt8(o + 41),
          link: u16(o + 42), type: u16(o + 44),
        });
      }
    }

    /* preset -> zone (un preset può usare più strumenti, es. batteria) */
    const npg = pgen.length, nbag = pbag.length;
    const presetZones = [];
    const presetMap = new Map();
    for (let i = 0; i < presets.length; i++) {
      const p = presets[i];
      const start = p.bag, end = (i + 1 < presets.length ? presets[i + 1].bag : nbag);
      const zs = [];
      for (let z = start; z < end; z++) {
        const gs = pbag[z];
        const ge = (z + 1 < nbag) ? pbag[z + 1] : npg;
        let inst = null, keyLo = 0, keyHi = 127, velLo = 0, velHi = 127;
        for (let g = gs; g < ge; g++) {
          const e = pgen[g];
          if (!e) continue;
          if (e.op === 41) inst = e.amt;
          else if (e.op === 43) { keyLo = e.amt & 0xFF; keyHi = (e.amt >> 8) & 0xFF; }
          else if (e.op === 44) { velLo = e.amt & 0xFF; velHi = (e.amt >> 8) & 0xFF; }
        }
        if (inst != null) zs.push({ inst, keyLo, keyHi, velLo, velHi });
      }
      presetZones.push(zs);
      if (zs.length && p.name !== 'EOP') presetMap.set(p.bank * 128 + p.prog, presetZones.length - 1);
    }

    /* strumenti -> zone */
    const nig = igen.length, nib = ibag.length;
    const instruments = [];
    for (let i = 0; i < inst.length; i++) {
      const start = inst[i].bag;
      const end = (i + 1 < inst.length ? inst[i + 1].bag : nib);
      const zones = [];
      for (let z = start; z < end; z++) {
        const gs = ibag[z];
        const ge = (z + 1 < nib) ? ibag[z + 1] : nig;
        const gz = {};
        for (let g = gs; g < ge; g++) {
          const e = igen[g];
          if (e) gz[e.op] = e.amt;
        }
        zones.push(gz);
      }
      instruments.push({ name: inst[i].name, zones });
    }

    return {
      presets, presetMap, presetZones, instruments, samples,
      smpl: sdta.smpl || null,
      buffer: arrayBuffer,
    };
  }

  /* Chitarre elettriche GM (26-31): i campioni hanno moltissimi
     soprasuoni e un rilascio lungo che trascina il rumore della
     distorsione — è il «fruscio» che si sente dagli altoparlanti del
     telefono. 0 = niente, 1 = riduzione leggera, 2 = forte
     (overdrive / chitarra distorta). Lo strumento resta: tagliamo
     solo le frequenze dove c'è il rumore e la sua coda. */
  const GTR_LIVELLO = { 24: 0, 25: 0, 26: 1, 27: 1, 28: 1, 29: 2, 30: 2, 31: 1 };

  /* timecents -> secondi */
  function tcToSec(tc) {
    if (tc == null || tc <= -32768) return 0;
    const s = Math.pow(2, tc / 1200);
    return Math.max(0.0005, Math.min(20, s));
  }

  /* ---------------- player ---------------- */
  class Sf2Player {
    constructor(ctx) {
      this.ctx = ctx;
      /* ripara i loop che non chiudono (molti soundfont economici) */
      this._fixLoops = true;
      this._loopFixed = 0;
      this._loopDropped = 0;
      this.out = ctx.createGain();
      this.out.gain.value = 0.9;

      /* nessun compressore qui: il limite/compaginazione è affidata al
         limitatore globale dell'app (un solo stadio evita il "pumping"
         e i fruscii che un doppio compressore introduceva). */
      this.bus = ctx.createGain();
      this.bus.gain.value = 0.7;
      /* pulizia del segnale: taglio dei molli/continua (rumore di fondo,
         derive di intonazione) e dei soprasuoni generati dal ricampionamento.
         Filtri dolci, non cambiano il suono: tolgono solo il "grezzo". */
      this.hp = ctx.createBiquadFilter();
      this.hp.type = 'highpass';
      this.hp.frequency.value = 34;
      this.hp.Q.value = 0.4;
      this.lp = ctx.createBiquadFilter();
      this.lp.type = 'lowpass';
      this.lp.frequency.value = 13000;
      this.lp.Q.value = 0.5;
      this.bus.connect(this.hp);
      this.hp.connect(this.lp);
      this.lp.connect(this.out);
      this.comp = null;

      /* EQ a due bande sul bus: stesso percorso di limiter per musica,
         metronomo e guida, così i preset "Suono" valgono sempre */
      this.low = ctx.createBiquadFilter();
      this.low.type = 'lowshelf';
      this.low.frequency.value = 240;
      this.high = ctx.createBiquadFilter();
      this.high.type = 'highshelf';
      this.high.frequency.value = 2400;
      this.eqGain = ctx.createGain();
      this.lp.disconnect();
      this.lp.connect(this.low);
      this.low.connect(this.high);
      /* «morbidezza»: un leggero taglio dei soprasuoni toglie il fruscio del
         banco GM, che dagli altoparlanti del telefono si sente più di
         qualsiasi altra cosa. È un filtro dolce, non cambia il suono. */
      this.hs = ctx.createBiquadFilter();
      this.hs.type = 'highshelf';
      this.hs.frequency.value = 5200;
      this.hs.gain.value = -2;
      this.high.connect(this.hs);
      this.hs.connect(this.eqGain);
      this.eqGain.connect(this.out);
      this.eqPreset = 'piatto';
      this.applyEq('piatto');
      this._init();
    }

    /* preset EQ: piatto | caldo | chiaro | discoteca | compatto.
       I primi due valori sono dB per i filtri (lowshelf/highshelf); il terzo è
       il guadagno generale, convertito da dB a lineare (0 dB = 1, non 0!). */
    applyEq(nome) {
      const t = this.ctx.currentTime;
      const cfg = {
        piatto: [0, 0, 0],
        caldo: [3, -3, 0],
        chiaro: [-2, 4, 1],
        discoteca: [4, 0, 1.5],
        compatto: [2, -6, -1],
      }[nome] || [0, 0, 0];
      this.eqPreset = nome;
      try {
        this.low.gain.setTargetAtTime(cfg[0], t, 0.05);
        this.high.gain.setTargetAtTime(cfg[1], t, 0.05);
        const g = Math.pow(10, cfg[2] / 20);
        this.eqGain.gain.setTargetAtTime(Math.max(0.0001, g), t, 0.05);
      } catch (e) { /* noop */ }
      return nome;
    }

    /* regolazione manuale: ripulisce il rumore di fondo (<freq Hz) e
       attenua i soprasuoni >freq Hz; valori in dB, -20…+20 */
    cleanNoise(hpHz, lpHz, hsDb) {
      try {
        const t = this.ctx.currentTime;
        if (hpHz != null) {
          this.hp.frequency.setTargetAtTime(Math.max(20, Math.min(800, hpHz)), t, 0.1);
        }
        if (lpHz != null) {
          this.lp.frequency.setTargetAtTime(Math.max(2000, Math.min(19000, lpHz)), t, 0.1);
        }
        if (hsDb != null && this.hs) {
          this.hs.gain.setTargetAtTime(Math.max(-12, Math.min(0, hsDb)), t, 0.1);
        }
      } catch (e) { /* noop */ }
    }

    _init() {
      this.sf = null;
      this._buffers = [];
      this._loop = [];
      this.ready = false;
      this._loading = null;
      this._loadingUrl = null;
      this._sfUrl = null;
      this._url = null;
      this._pending = null;

      this.notes = [];
      this.progChanges = [];
      this._progByCh = Array.from({ length: 16 }, () => []);
      this.duration = 0;
      this.rate = 1;
      this.keySemi = 0;
      this.offset = 0;
      this.startedAt = 0;
      this.playing = false;
      this.onend = null;
      this.onblocked = null;

      this._voices = [];
      this._schedIdx = 0;
      this._timer = null;
      this._timeout = null;
      this._bellCache = null;
      this._bg = null;
      this._brano = null;          // MIDI del brano: serve per decodificare solo i campioni usati

      /* mix della band: moltiplicatore per canale (1 = normale) */
      this.mix = 'banda';
      this._chMul = new Array(16).fill(1);
      this.cc = [];
      this._ccByCh = Array.from({ length: 16 }, () => []);
      this._chMelodia = -1;
    }

    /* valore di un controllo (7 volume, 10 pan, 11 espressione) del canale
       in un dato istante: l'ultimo valore inviato prima di quel tempo */
    _ccAt(ch, t, cc) {
      const a = this._ccByCh[ch];
      if (!a || !a.length) return null;
      /* i controlli sono pochi: una scansione a ritroso basta (e tiene conto
         del fatto che 7, 10 e 11 sono intervallati) */
      let val = null;
      for (let i = 0; i < a.length; i++) {
        if (a[i].t > t) break;
        if (a[i].cc === cc) val = a[i].val;
      }
      return val;
    }

    /* -------- mix strumenti --------
       banda      = tutti i canali con i volumi del brano
       leggero    = batteria e basso contenuti, melodia in evidenza
       senzaBatt  = toglie la batteria (canale 10)
       soloMelodia= tiene solo il canale che porta la melodia
       I valori sono moltiplicatori: 0 = muto. */
    setMix(nome, melodiaCh) {
      this.mix = nome;
      const m = new Array(16).fill(1);
      if (nome === 'leggero') {
        m[9] = 0.55;
        for (let c = 0; c < 16; c++) {
          const p = this._progAt(c, 0).prog;
          if (p === 33 || p === 34 || p === 35 || p === 36 || p === 37 || p === 38 || p === 39) m[c] = 0.8;
        }
      } else if (nome === 'senzaBatt') {
        m[9] = 0;
      } else if (nome === 'soloMelodia') {
        const ch = (melodiaCh != null && melodiaCh >= 0) ? melodiaCh : this._chMelodia;
        /* se la melodia non è ancora stata riconosciuta (player appena
           creato, nessun brano caricato) NON mutiamo nulla: altrimenti
           tutti i canali resterebbero a zero e il brano partirebbe senza
           audio, con il testo che scorreva da solo. */
        if (ch >= 0) for (let c = 0; c < 16; c++) m[c] = (c === ch) ? 1 : 0;
      }
      this._chMul = m;
      return nome;
    }

    /* quale canale porta la melodia: quello che, in media, ha la nota
       più alta mentre suona (la stessa regola usata per la guida melodica) */
    trovaMelodia(notes) {
      if (!notes || !notes.length) return -1;
      const buck = new Map();
      for (const n of notes) {
        const k = Math.round(n.t * 8);
        const cur = buck.get(k);
        if (!cur || n.midi > cur.midi) buck.set(k, { midi: n.midi, ch: n.ch });
      }
      const punti = new Array(16).fill(0);
      for (const v of buck.values()) if (v.ch !== 9) punti[v.ch] += 1;
      let best = -1, bv = 0;
      for (let c = 0; c < 16; c++) if (punti[c] > bv) { bv = punti[c]; best = c; }
      this._chMelodia = best;
      return best;
    }

    /* carica il SoundFont (una sola volta) */
    ensureReady(url, parsed) {
      this._url = url || this._url;
      if (parsed) this._brano = parsed;
      if (this.ready && this._sfUrl === this._url) return Promise.resolve(true);
      if (this.ready) {
        /* banco strumenti diverso scelto dall'utente: ricarica */
        this.ready = false;
        this._buffers = [];
        this._loop = [];
      }
      if (this._loading && this._loadingUrl === this._url) return this._loading;
      this._loadingUrl = this._url;
      const brano = this._brano;
      this._loading = (async () => {
        const r = await fetch(this._url, { cache: 'force-cache' });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const ab = await r.arrayBuffer();
        this.sf = parse(ab);
        await this._decodeAll(brano);
        this._sfUrl = this._url;
        this.ready = true;
        if (this._pending) { const p = this._pending; this._pending = null; this._applyParsed(p); }
        return true;
      })();
      this._loading.catch(() => { this._loading = null; });
      return this._loading;
    }

    /* ---- quali campioni servono a QUESTO brano ----
       Un banco GM ha centinaia di strumenti ma un brano ne usa una
       quindicina. Decodificare solo quelli taglia il caricamento da decine
       di secondi a un istante: era la causa del palco «fermo» (e del
       caricamento a volte «nulla») al primo .kar. */
    _neededSamples(parsed) {
      const notes = parsed && parsed.notes;
      if (!notes || !notes.length) return null;
      const set = new Set();
      const byCh = Array.from({ length: 16 }, () => []);
      for (const p of (parsed.progChanges || [])) {
        if (p.ch >= 0 && p.ch < 16) byCh[p.ch].push(p);
      }
      for (const a of byCh) a.sort((x, y) => x.t - y.t);
      const idx = new Array(16).fill(0);
      const cur = new Array(16).fill(null);
      for (let c = 0; c < 16; c++) if (byCh[c].length) cur[c] = byCh[c][0];
      const add = (ch, prog, key, vel) => {
        let zones;
        try { zones = this._zonesFor(ch, prog, key, vel); } catch (e) { return; }
        for (const z of zones) if (z[53] != null) set.add(z[53]);
      };
      for (const n of notes) {
        const a = byCh[n.ch];
        let k = idx[n.ch];
        while (k < a.length && a[k].t <= n.t) k++;
        if (k !== idx[n.ch]) { idx[n.ch] = k; cur[n.ch] = a[k - 1]; }
        /* stessa regola di _progAt: il canale 9 è sempre la batteria GM */
        const prog = (n.ch === 9) ? { bank: 128, prog: 0 } : (cur[n.ch] || { bank: 0, prog: 0 });
        add(n.ch, prog, n.midi, n.vel || 80);
      }
      /* tutta la mappa batteria (per il metronomo e il conto alla rovescia) */
      for (let k = 35; k <= 81; k++) add(9, { bank: 128, prog: 0 }, k, 100);
      add(9, { bank: 0, prog: 113 }, 81, 100);
      add(9, { bank: 0, prog: 9 }, 76, 100);
      return set;
    }

    load(parsed) {
      this.stop();
      if (!this.ready) { this._pending = parsed; return; }
      this._applyParsed(parsed);
    }

    _applyParsed(parsed) {
      this._brano = parsed;
      this.notes = (parsed.notes || []).slice().sort((a, b) => a.t - b.t);
      this.progChanges = parsed.progChanges || [];
      this._progByCh = Array.from({ length: 16 }, () => []);
      for (const pc of this.progChanges) {
        if (pc.ch >= 0 && pc.ch < 16) this._progByCh[pc.ch].push(pc);
      }
      for (const a of this._progByCh) a.sort((x, y) => x.t - y.t);
      /* volume / pan / espressione del brano */
      this.cc = parsed.cc || [];
      this._ccByCh = Array.from({ length: 16 }, () => []);
      for (const e of this.cc) {
        if (e.ch >= 0 && e.ch < 16) this._ccByCh[e.ch].push(e);
      }
      for (const a of this._ccByCh) a.sort((x, y) => x.t - y.t);
      this.trovaMelodia(this.notes);
      /* Ora il canale della melodia è noto: riapplichiamo il mix scelto
         dall'utente («solo melodia» prima azzerava tutti i canali). */
      if (this.mix && this.mix !== 'banda') {
        try { this.setMix(this.mix, this._chMelodia); } catch (e) { /* noop */ }
      }
      this.duration = parsed.duration || 0;
      if (this.notes.length) {
        let m = 0;
        for (const n of this.notes) if (n.t + n.dur > m) m = n.t + n.dur;
        this.duration = Math.max(this.duration, m);
      }
      this.offset = 0;
    }

    /* ---- decodica campioni (ricampionati a ctx.sampleRate) ---- */
    async _decodeAll(parsed) {
      const smpl = this.sf.smpl;
      const buf = this.sf.buffer;
      this._buffers = new Array(this.sf.samples.length).fill(null);
      this._loop = new Array(this.sf.samples.length).fill(null);
      if (!smpl) return;
      const solo = (parsed && this._neededSamples) ? this._neededSamples(parsed) : null;
      for (let i = 0; i < this.sf.samples.length; i++) {
        if (solo && !solo.has(i)) continue;      // strumento non usato: salta
        const s = this.sf.samples[i];
        if (!s || s.type === 0 || s.end <= s.start) continue;
        const frames = s.end - s.start;
        const byteOff = smpl.off + s.start * 2;
        if (byteOff + frames * 2 > smpl.off + smpl.len) continue;
        let int16;
        try {
          int16 = (byteOff % 2 === 0)
            ? new Int16Array(buf, byteOff, frames)
            : new Int16Array(new Uint8Array(buf.slice(byteOff, byteOff + frames * 2)).buffer);
        } catch (e) { continue; }
        const rate = (s.rate >= 1000 && s.rate <= 100000) ? s.rate : 44100;
        this._buffers[i] = this._resample(int16, rate);
        /* sstart/send sono OFFSET ASSOLUTI nel file, non relativi al campione:
           vanno sottratti di start prima del ricampionamento (altrimenti il
           loop finiva fuori dal buffer e il campione veniva suonato tronco). */
        const k = this.ctx.sampleRate / rate;
        const ls = Math.max(0, Math.round((s.sstart - s.start) * k));
        const le = Math.min(this._buffers[i].length, Math.round((s.send - s.start) * k));
        this._loop[i] = { s: ls, e: le };
        /* Chiusura del loop: molti soundfont (GeneralUser GS compreso) hanno
           loop che non si chiudono e il wrap del BufferSource farebbe sentire
           un clicchio a ogni giro. Si crossfada la coda sul capo: costa pochi
           campioni, al contrario della stima del periodo che bloccava il
           thread per decine di secondi. */
        const lb = this._buffers[i];
        const len = le - ls;
        if (lb && len > 8) {
          const d0 = lb.getChannelData(0);
          const c1 = lb.numberOfChannels > 1 ? lb.getChannelData(1) : null;
          const wrap0 = Math.abs(d0[le - 1] - d0[ls]);
          if (wrap0 > 0.008 && len >= 128) {
            /* duty-cycle breve (2,9 ms) all'uscita e all'ingresso del loop:
               l'ultimo campione e il primo valgono ~0, quindi il wrap non
               produce alcun salto. Costa un micro-silenzio periodico molto
               più dolce del clicchio che sostituisce. */
            const fade = Math.min(128, Math.floor(len / 4));
            for (let q = 0; q < fade; q++) {
              const a = q / fade;
              const so = le - fade + q, si = ls + q;
              d0[so] *= a; d0[si] *= a;
              if (c1) { c1[so] *= a; c1[si] *= a; }
            }
            this._loopFixed++;
          } else if (wrap0 > 0.008) {
            /* loop troppo corto per essere una nota: meglio non ripeterlo */
            this._loop[i] = null;
            this._loopDropped++;
          }
        }
        if (i % 24 === 0) await new Promise(r => setTimeout(r, 0));
      }
    }

    /* Ricampionamento con interpolazione cubica (Catmull-Rom): la vecchia
       interpolazione lineare lasciava "scalini" che aggiungevano grana e
       immagini speculari, soprattutto sui campioni a 12000/22050 Hz. */
    _resample(int16, nativeRate) {
      const ctxRate = this.ctx.sampleRate || 44100;
      const inv = 1 / 32768;
      /* Campione già alla frequenza del contesto: copia diretta, senza
         ricampionamento. È più veloce (il caricamento del banco GM è il
         collo di bottiglia del primo avvio) e più fedele. */
      if (Math.abs(nativeRate - ctxRate) < 1) {
        const o = this.ctx.createBuffer(1, int16.length, ctxRate);
        const dd = o.getChannelData(0);
        for (let i = 0; i < int16.length; i++) dd[i] = int16[i] * inv;
        return o;
      }
      const ratio = nativeRate / ctxRate;
      const outLen = Math.min(10000000, Math.max(1, Math.ceil(int16.length / ratio)));
      const out = this.ctx.createBuffer(1, outLen, ctxRate);
      const d = out.getChannelData(0);
      const n = int16.length;
      if (!n) return out;
      const at = i => int16[(i < 0) ? 0 : (i >= n ? n - 1 : i)];
      for (let i = 0; i < outLen; i++) {
        const p = i * ratio;
        const i0 = Math.floor(p);
        const f = p - i0;
        const y0 = at(i0 - 1), y1 = at(i0), y2 = at(i0 + 1), y3 = at(i0 + 2);
        const a = -0.5 * y0 + 1.5 * y1 - 1.5 * y2 + 0.5 * y3;
        const b = y0 - 2.5 * y1 + 2 * y2 - 0.5 * y3;
        const c = -0.5 * y0 + 0.5 * y2;
        const v = ((a * f + b) * f + c) * f + y1;
        d[i] = v * inv;
      }
      return out;
    }

    /* ---- strumento attivo per canale/nota ---- */
    _progAt(ch, t) {
      /* il canale 9 è SEMPRE la batteria GM (banco 128): senza questa regola
         il player usava il programma melodico del brano anche per i tamburi,
         e i piatti/charleston venivano suonati con campioni melodici
         distortissimi — una delle fonti dei fruscii. */
      if (ch === 9) return { bank: 128, prog: 0 };
      const a = this._progByCh[ch];
      if (!a || !a.length) return { bank: 0, prog: 0 };
      let lo = 0, hi = a.length - 1, ans = null;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (a[mid].t <= t) { ans = a[mid]; lo = mid + 1; } else hi = mid - 1;
      }
      return ans || { bank: 0, prog: 0 };
    }

    _zonesFor(ch, prog, key, vel) {
      const pm = this.sf.presetMap;
      let pi = null;
      const get = k => (pm.has(k) ? pm.get(k) : null);
      if (ch === 9) {
        /* batteria: banco 128 (GM drum). Le zone "orfane" (senza campione)
           che molti file includono per ogni nota vanno scartate subito: prima
           venivano comunque valutate e aggiungevano confusione. */
        pi = get(128 * 128 + (prog.prog & 127));
        if (pi == null) pi = get((prog.bank || 0) * 128 + (prog.prog & 127));
      } else {
        /* canali melodici: il banco 128 è quello della batteria — mai usarlo
           come strumento melodico (alcuni file lo impostano per errore). */
        if (prog.bank < 128) pi = get(prog.bank * 128 + prog.prog);
      }
      if (pi == null) pi = get(prog.prog & 127);
      if (pi == null) pi = get(0);
      if (pi == null) return [];
      const out = [];
      for (const pz of this.sf.presetZones[pi]) {
        if (key < pz.keyLo || key > pz.keyHi || vel < pz.velLo || vel > pz.velHi) continue;
        const ins = this.sf.instruments[pz.inst];
        if (!ins) continue;
        for (const z of ins.zones) {
          let lo = 0, hi = 127, vlo = 0, vhi = 127;
          if (z[43] != null) { lo = z[43] & 0xFF; hi = (z[43] >> 8) & 0xFF; }
          if (z[44] != null) { vlo = z[44] & 0xFF; vhi = (z[44] >> 8) & 0xFF; }
          if (key >= lo && key <= hi && vel >= vlo && vel <= vhi) out.push(z);
        }
      }
      return out;
    }

    /* ---- una nota ---- */
    _scheduleNote(n, when, dur) {
      if (this._chMul[n.ch] === 0) return;      // canale mutato dal mix
      const prog = this._progAt(n.ch, n.t);
      const vel = n.vel || 80;
      const zones = this._zonesFor(n.ch, prog, n.midi, vel);
      for (const z of zones) {
        const sid = z[53];
        if (sid == null) continue;
        const buf = this._buffers[sid];
        if (!buf) continue;
        this._voice(z, sid, this.sf.samples[sid], buf, n, when, dur, prog);
      }
    }

    _voice(z, sid, sample, buf, n, when, dur, prog) {
      const ctx = this.ctx;
      const key = n.midi + this.keySemi;
      const root = (z[58] != null) ? z[58] : (sample.orig !== 255 ? sample.orig : 60);
      const tune = (z[51] || 0) * 100 + (z[52] || 0) + (sample.pitchCorr || 0);
      const semi = key - root + tune / 100;

      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = Math.pow(2, semi / 12);

      /* loop mode a livello di zona; se assente, eredita quello dello
         strumento (regola SF2). Molti campioni GM hanno un loop che non
         chiude: in quel caso il player lo ripara o lo scarta (vedi sotto). */
      const modes = z[54] || this._instLoopMode(z) || 0;
      const lp = this._loop[sid];
      /* Le percussioni (canale 10) hanno loop che nei soundfont sono spesso
         rumore o segmenti non periodici: ripeterli rende il fruscio che si
         sente in riproduzione. Lasciamo che il campione decada. */
      const usaLoop = (modes & 1) && lp && n.ch !== 9;
      if (usaLoop) {
        const ls = lp.s || 0;
        const le = lp.e || 0;
        if (le > ls && le <= buf.length) {
          src.loop = true;
          src.loopStart = ls;
          src.loopEnd = le;
          /* i loop che non si chiudono sono già stati riparati in fase di
             decodifica: qui non c'è lavoro da fare */
        }
      }

      /* inviluppo */
      /* attacco/rilascio minimi: evitano il "clic" sui campioni che non
         hanno gli inviluppi (molti soundfont economici) */
      const atk = Math.max(0.004, tcToSec(z[34]));
      const hold = tcToSec(z[35]);
      const dec = tcToSec(z[36]);
      const susCb = (z[37] != null) ? Math.max(0, Math.min(1000, z[37])) : 0;
      const sus = Math.pow(10, -susCb / 200);
      const rel = Math.max(0.03, tcToSec(z[38]));
      /* i piatti/hi-hat hanno un'energia altissima e durate lunghe: con l'attacco
         minimo (4 ms) e il rilascio corto il suono "scoppia" e il limitatore
         pompa, producendo il fruscio percepiuto. Per le percussioni meteorologiche
         allunghiamo il rilascio e riduciamo il picco. */
      const perc = (n.ch === 9);

      const vel = n.vel || 80;
      const velGain = Math.pow(vel / 127, 1.3);
      let atten = (z[48] != null) ? z[48] : 0;
      atten = Math.max(0, Math.min(1440, atten));
      const attGain = Math.pow(10, -atten / 200);
      /* il GM dà una dinamica disomogenea: compensiamo i registri per
         evitare che chitarra/piano/basso coprano la melodia della canzone */
      let zone = 1;
      const p = prog.prog != null ? prog.prog : prog;
      if (n.ch !== 9) {
        if (p === 25) zone = 0.72;          // chitarra acustica
        else if (p === 26) zone = 0.7;      // chitarra elettrica jazz
        else if (p === 33 || p === 34) zone = 0.8;   // basso
        else if (p === 0) zone = 0.9;       // piano
        else if (p === 27) zone = 0.62;     // overdrive
        else if (p === 30) zone = 0.6;      // distorsa
        else if (p === 56 || p === 57) zone = 0.66;  // ottoni
        else if (p === 41 || p === 42 || p === 55) zone = 0.78; // archi
      }
      let peak = Math.max(0.0005, velGain * attGain * 0.78 * zone);
      /* volume ed espressione del canale (CC7 / CC11) e il «mix» scelto
         dall'utente: è questo che dipinge l'equilibrio della band, non i
         soli velocity delle note. */
      const mixCh = this._chMul[n.ch] != null ? this._chMul[n.ch] : 1;
      const ccV = this._ccAt(n.ch, n.t, 7);
      const ccE = this._ccAt(n.ch, n.t, 11);
      /* 100 è il valore «normale» del GM: il moltiplicatore è 1 lì */
      const volCh = Math.pow(Math.max(0, (ccV == null ? 100 : ccV) / 100), 1.1)
        * Math.pow(Math.max(0, (ccE == null ? 127 : ccE) / 127), 0.6);
      /* un canale a volume 0 non deve pur produrre un inviluppo illegale
         (rampe exponentiali fino a 0) né sprecare voci */
      peak = Math.max(0.0005, peak * mixCh * volCh);
      let rel2 = Math.max(0.06, rel);
      /* chitarra elettrica: coda più breve (il rumore non trascina) e
         picco appena contenuto, così il fruscio si sente molto meno
         senza togliere lo strumento */
      const gtrLv = (n.ch !== 9) ? (GTR_LIVELLO[p] || 0) : 0;
      if (gtrLv) {
        rel2 = Math.max(0.05, rel2 * 0.55);
        peak *= (gtrLv === 2 ? 0.88 : 0.95);
      }
      if (perc) {
        /* hi-hat/piatti: picco ridotto e coda lunga (niente strozzini) */
        peak *= 0.55;
        rel2 = Math.max(0.25, rel * 2);
      }
      const g = ctx.createGain();
      const t0 = when;
      const tEnd = when + dur;
      /* Le note possono essere brevissime (0,05 s): attacco e hold non devono
         mangiare tutta la nota, altrimenti l'inviluppo si riduce a un gradino
         che il microfono sente come un clic. */
      const atkT = Math.min(atk, Math.max(0.003, dur * 0.25));
      const holdT = Math.min(hold, Math.max(0, dur - atkT));
      const tPeak = t0 + atkT;
      const tHold = tPeak + holdT;
      g.gain.setValueAtTime(0.0001, t0);
      if (tPeak > t0) g.gain.exponentialRampToValueAtTime(peak, tPeak);
      if (tHold > tPeak) g.gain.setValueAtTime(peak, tHold);
      /* SF2 prevede un decadimento ESAONENZIALE verso il sustain; Web Audio ha
         solo rampe lineari. Con dec lunghissimi (bassi GM spesso 17 s) la nota
         restava a livello pieno e poi crollava: era la fonte dei fruscii. Ora
         il decadimento viene limitato al tempo di nota residuo e il livello
         finale è quello corretto del sustain. */
      const decT = Math.min(dec, Math.max(0, tEnd - tHold));
      const tDec = tHold + decT;
      if (decT > 0.0005) {
        const frac = dec > 0.0005 ? decT / dec : 1;
        const lvlFine = Math.max(0.0005, peak * Math.pow(sus, Math.min(1, frac)));
        if (tDec < tEnd - 0.0005) {
          g.gain.exponentialRampToValueAtTime(lvlFine, tDec);
          g.gain.setValueAtTime(lvlFine, tEnd);
        } else {
          g.gain.linearRampToValueAtTime(lvlFine, tEnd);
        }
      } else if (tEnd > tHold) {
        g.gain.setValueAtTime(peak, tEnd);
      }
      g.gain.exponentialRampToValueAtTime(0.0001, tEnd + rel);

      let head = src;
      const fc = z[8], fq = z[9];
      const nodes = [src, g];
      if (fc != null && fq != null && fq > 0) {
        const freq = 8.176 * Math.pow(2, fc / 1200);
        const q = Math.max(0.2, Math.min(12, Math.pow(10, fq / 200)));
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = Math.max(30, Math.min(18000, freq));
        lp.Q.value = q;
        src.connect(lp);
        head = lp;
        nodes.push(lp);
      }
      /* chitarra elettrica: un taglio dolce e mirato sui soprasuoni,
         solo per queste zone (6,8-8,6 kHz) */
      if (gtrLv) {
        const gLp = ctx.createBiquadFilter();
        gLp.type = 'lowpass';
        gLp.frequency.value = (gtrLv === 2) ? 6800 : 8600;
        gLp.Q.value = 0.5;
        head.connect(gLp);
        head = gLp;
        nodes.push(gLp);
      }
      head.connect(g);

      if (ctx.createStereoPanner) {
        const pan = ctx.createStereoPanner();
        const pz = (z[16] != null) ? Math.max(-500, Math.min(500, z[16])) / 500 : 0;
        /* CC10 del brano (0 = sinistra, 64 = centro, 127 = destra) */
        const pc = this._ccAt(n.ch, n.t, 10);
        const pm = (pc == null ? 64 : pc) / 127 - 0.5;
        pan.pan.value = Math.max(-1, Math.min(1, pz + pm * 0.9));
        g.connect(pan);
        pan.connect(this.bus);
        nodes.push(pan);
      } else {
        g.connect(this.bus);
      }

      /* release un po' più lunga e fade di coda: il rilascio breve faceva
         sentire un leggero "fruscio"/tronco sulle note finali */
      src.start(when);
      src.stop(tEnd + rel2 + 0.05);
      this._addVoice(src, nodes, g);
    }


    /* Loop mode dello strumento che contiene la zona (SF2: se la zona non lo
       specifica, vale quello dello strumento). */
    _instLoopMode(z) {
      if (!this._instLoop) {
        this._instLoop = new Map();
        for (let ii = 0; ii < this.sf.instruments.length; ii++) {
          const ins = this.sf.instruments[ii];
          if (!ins || !ins.zones) continue;
          let m = 0;
          for (const zz of ins.zones) m |= (zz[54] || 0);
          this._instLoop.set(ii, m);
        }
      }
      for (let ii = 0; ii < this.sf.instruments.length; ii++) {
        const ins = this.sf.instruments[ii];
        if (ins && ins.zones && ins.zones.indexOf(z) >= 0) return this._instLoop.get(ii);
      }
      return 0;
    }

    _addVoice(src, nodes, gain) {
      const v = { src, nodes, gain: gain || null };
      this._voices.push(v);
      src.onended = () => {
        const i = this._voices.indexOf(v);
        if (i >= 0) this._voices.splice(i, 1);
        for (const nd of nodes) { try { nd.disconnect(); } catch (e) { /* noop */ } }
      };
    }

    _stopVoices() {
      const now = this.ctx.currentTime;
      for (const v of this._voices) {
        try {
          v.src.onended = null;
          /* rilascio breve prima di fermare: niente clic/fruscio a pausa/seek */
          if (v.gain) {
            const g = v.gain.gain;
            g.cancelScheduledValues(now);
            g.setTargetAtTime(0.0001, now, 0.012);
          }
          v.src.stop(now + 0.08);
        } catch (e) { /* noop */ }
        for (const nd of v.nodes) { try { nd.disconnect(); } catch (e) { /* noop */ } }
      }
      this._voices = [];
    }

    /* ---- trasporto ---- */
    async play(offset = 0) {
      if (!this.ready) {
        try { await this.ensureReady(this._url || 'soundfont/TimGM6mb.sf2'); }
        catch (e) { if (this.onblocked) this.onblocked(e); return; }
      }
      this._stopVoices();
      if (this.ctx.state && this.ctx.state !== 'running') {
        try { await this.ctx.resume(); } catch (e) { /* noop */ }
        if (this.onblocked) this.onblocked();
      }
      this._t0 = this.ctx.currentTime + 0.06;
      this.startedAt = this._t0;
      this.offset = Math.max(0, offset);
      this.playing = true;
      this._schedIdx = 0;
      try { this._tick(); } catch (e) { console.warn('scheduler:', e && e.message); }
      if (this._timer) clearTimeout(this._timer);
      const remain = (this.duration - this.offset) / this.rate;
      if (remain > 0) {
        this._timer = setTimeout(() => {
          if (!this.playing) return;
          this.playing = false;
          this._stopVoices();
          this.offset = this.duration;
          if (this.onend) this.onend();
        }, remain * 1000 + 250);
      } else {
        this.playing = false;
      }
    }

    _tick() {
      if (!this.playing) return;
      const now = this.ctx.currentTime;
      const finestra = now + 1.5;
      while (this._schedIdx < this.notes.length) {
        const n = this.notes[this._schedIdx];
        const when = this._t0 + (n.t - this.offset) / this.rate;
        if (when > finestra) break;
        if (n.t + n.dur >= this.offset && when > now - 0.05) {
          /* una nota anomala non deve mai fermare tutto il brano */
          try {
            this._scheduleNote(n, when, Math.max(0.05, n.dur / this.rate));
          } catch (e) { console.warn('nota saltata:', e && e.message, n.midi); }
        }
        this._schedIdx++;
      }
      if (this._schedIdx < this.notes.length) {
        this._timeout = setTimeout(() => this._tick(), 160);
      }
    }

    pause() {
      const t = this.currentTime();
      this._stopVoices();
      if (this._timer) { clearTimeout(this._timer); this._timer = null; }
      if (this._timeout) { clearTimeout(this._timeout); this._timeout = null; }
      this.playing = false;
      this.offset = t;
      return t;
    }

    stop() {
      this._stopVoices();
      if (this._timer) { clearTimeout(this._timer); this._timer = null; }
      if (this._timeout) { clearTimeout(this._timeout); this._timeout = null; }
      this.playing = false;
    }

    currentTime() {
      if (!this.playing) return this.offset;
      return Math.min(this.offset + (this.ctx.currentTime - this.startedAt) * this.rate, this.duration);
    }

    seek(t) {
      t = Math.max(0, Math.min(t, this.duration || 0));
      if (this.playing) this.play(t);
      else this.offset = t;
    }

    setRate(r) { this.rate = r; if (this.playing) this.play(this.currentTime()); }
    setKey(k) { this.keySemi = k || 0; if (this.playing) this.play(this.currentTime()); }

    /* ------- campanelli del banco GM (metronomo, guida, conto) -------
       Usa il soundfont vero, non oscillatori: niente sintetizzatori.
       I campioni sono decodificati una sola volta e condivisi. */
    _bellGain() {
      if (!this._bg) {
        this._bg = this.ctx.createGain();
        this._bg.gain.value = 1;
        this._bg.connect(this.bus);
      }
      return this._bg;
    }
    _bellBuf(midi, when) {
      const key = midi + '|' + this._sfUrl;
      if (this._bellCache && this._bellCache.has(key)) {
        return { buf: this._bellCache.get(key), age: when - this._t0 };
      }
      try {
        const prog = { bank: 0, prog: 113 };            // percussione: vibraslap
        const prog2 = { bank: 0, prog: 9 };
        const zones = this._zonesFor(9, prog, midi, 100)
          .concat(this._zonesFor(9, prog2, midi, 100));
        let out = null;
        for (const z of zones) {
          const sid = z[53];
          if (sid == null) continue;
          const buf = this._buffers[sid];
          const smp = this.sf.samples[sid];
          if (!buf || !smp) continue;
          const n = Math.floor(Math.min(buf.length, 0.9 * this.ctx.sampleRate));
          if (n < 64) continue;
          const o = this.ctx.createBuffer(1, n, this.ctx.sampleRate);
          const d = o.getChannelData(0);
          const src = buf.getChannelData(0);
          const ch1 = buf.numberOfChannels > 1 ? buf.getChannelData(1) : null;
          for (let i = 0; i < n; i++) {
            d[i] = ch1 ? (src[i] * 0.62 + ch1[i] * 0.38) : src[i];
          }
          out = o;
          break;
        }
        if (!out) return null;
        if (!this._bellCache) this._bellCache = new Map();
        this._bellCache.set(key, out);
        if (this._bellCache.size > 8) this._bellCache.clear();
        return { buf: out, age: when - this._t0 };
      } catch (e) { return null; }
    }
    bell(midi, when, dur, vol) {
      if (!this.ready) return false;
      const t = Math.max(when, this.ctx.currentTime + 0.01);
      const hit = this._bellBuf(midi, t);
      if (!hit) return false;
      const src = this.ctx.createBufferSource();
      src.buffer = hit.buf;
      const g = this.ctx.createGain();
      const peak = Math.max(0.0005, (vol == null ? 0.5 : vol));
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(peak, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(0.05, dur));
      src.connect(g);
      g.connect(this._bellGain());
      src.start(t);
      src.stop(t + Math.max(0.05, dur) + 0.02);
      return true;
    }
  }

  return { parse, Sf2Player, tcToSec };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = SF2;
