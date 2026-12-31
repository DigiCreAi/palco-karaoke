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

    /* preset -> zone (un preset può usare più strumenti, es. batteria).
       Come nella specifica SF2, la prima zona di un preset PRIVA di
       «instrument» è la zona GLOBALE: i suoi generatori valgono per tutte
       le zone del preset (GeneralUser GS ne fa largo uso). */
    const npg = pgen.length, nbag = pbag.length;
    const presetZones = [];
    const presetMap = new Map();
    for (let i = 0; i < presets.length; i++) {
      const p = presets[i];
      const start = p.bag, end = (i + 1 < presets.length ? presets[i + 1].bag : nbag);
      const zs = [];
      let globalGens = {};
      for (let z = start; z < end; z++) {
        const gs = pbag[z];
        const ge = (z + 1 < nbag) ? pbag[z + 1] : npg;
        let inst = null, keyLo = 0, keyHi = 127, velLo = 0, velHi = 127;
        const gens = {};
        for (let g = gs; g < ge; g++) {
          const e = pgen[g];
          if (!e) continue;
          if (e.op === 41) inst = e.amt;
          else if (e.op === 43) { keyLo = e.amt & 0xFF; keyHi = (e.amt >> 8) & 0xFF; }
          else if (e.op === 44) { velLo = e.amt & 0xFF; velHi = (e.amt >> 8) & 0xFF; }
          else if (e.op === 0 || e.op === 1 || e.op === 2 || e.op === 3 || e.op === 4 || e.op === 12 ||
                   e.op === 45 || e.op === 50) { /* offset indirizzi: ignorati */ }
          else gens[e.op] = (gens[e.op] || 0) + e.amt;   // generatore di preset (offset)
        }
        if (inst == null) {
          /* zona globale del preset */
          if (z === start) globalGens = gens;
          continue;
        }
        const g2 = Object.assign({}, globalGens);
        for (const k in gens) g2[k] = (g2[k] || 0) + gens[k];
        zs.push({ inst, keyLo, keyHi, velLo, velHi, gens: g2 });
      }
      presetZones.push(zs);
      if (zs.length && p.name !== 'EOP') presetMap.set(p.bank * 128 + p.prog, presetZones.length - 1);
    }

    /* strumenti -> zone. La prima zona senza «sampleID» è la zona GLOBALE
       dello strumento (SF2): i suoi generatori valgono per tutte le zone. */
    const nig = igen.length, nib = ibag.length;
    const instruments = [];
    for (let i = 0; i < inst.length; i++) {
      const start = inst[i].bag;
      const end = (i + 1 < inst.length ? inst[i + 1].bag : nib);
      const zones = [];
      let globalZ = null;
      for (let z = start; z < end; z++) {
        const gs = ibag[z];
        const ge = (z + 1 < nib) ? ibag[z + 1] : nig;
        /* array indicizzato per numero di generatore (SF2): z[54] = loopMode,
           z[53] = sampleID, z[43]/z[44] = keyRange/velocityRange, … */
        const gz = new Array(64).fill(null);
        for (let g = gs; g < ge; g++) {
          const e = igen[g];
          if (e) gz[e.op] = e.amt;
        }
        if (gz[53] == null) {
          /* zona globale (solo la prima) */
          if (z === start) globalZ = gz;
          continue;
        }
        if (globalZ) {
          for (let k = 0; k < 64; k++) {
            if (gz[k] == null && globalZ[k] != null) gz[k] = globalZ[k];
          }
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

  /* timecents -> secondi */
  function tcToSec(tc) {
    if (tc == null || tc <= -32768) return 0;
    const s = Math.pow(2, tc / 1200);
    return Math.max(0.0005, Math.min(20, s));
  }

  /* ============================================================
   * PLAYER
   * Lo scopo è UNO: il banco GM deve suonare come suona in un
   * sintetizzatore MIDI vero (FluidSynth/TinySoundFont), non «a modo
   * suo». Per questo il player segue la specifica SoundFont 2:
   *
   *  - volume di una nota = gain * ampiezza * 10^(-attenuazione/200)
   *    * curva di velocity * CC7(volume) * CC11(espressione);
   *    niente «compensazioni» inventate per singolo strumento: il
   *    SoundFont è già bilanciato e i volumi li dà il file MIDI;
   *  - inviluppo ADSR dell'ampiezza: attack lineare 0→1, hold,
   *    decadimento esponenziale verso il sustain (mai oltre la nota),
   *    release esponenziale alla fine della nota;
   *  - loop dei campioni: si usa quello del SoundFont così com'è
   *    (i campioni GM hanno loop già corretti). La vecchia «riparazione»
   *    (dissolvenza dentro il loop) creava un clic a ogni giro ed era
   *    la causa principale del fruscio/grana che si sentiva;
   *  - filtro passa-basso di zona (InitialFilterFc/Q);
   *  - pitch bend (semibraccio ±2 semitoni, RPN 0 per il range),
   *    sustain (CC64), pan (CC10), riverbero del file (CC91);
   *  - i generatori del PRESET si sommano a quelli dello strumento
   *    (regola SF2): senza, per esempio, i piani escono +3 dB più forti
   *    degli altri strumenti.
   * ============================================================ */
  const CC_MAX = 127;

  class Sf2Player {
    constructor(ctx) {
      this.ctx = ctx;
      this.out = ctx.createGain();
      this.out.gain.value = window.PALCO_DEBOLE ? 0.28 : (window.PALCO_AUDIO_LEGGERO ? 0.55 : 0.85);   /* v95.36: 0,38->0,28 in debole, più headroom prima del ceiling */   // v43 anti-clipping; v95.23 TV: piu' margine, niente gracchio

      /* catena: bus → EQ a due bande (pulsanti del pannello Suono) →
         filtro «pulisci audio» → uscita del player. Il limiter/master
         resta quello globale dell'app. */
      this.bus = ctx.createGain();
      this.bus.gain.value = 1;

      this.hp = ctx.createBiquadFilter();
      this.hp.type = 'highpass';
      this.hp.frequency.value = 20;
      this.hp.Q.value = 0.0001;
      this.lp = ctx.createBiquadFilter();
      this.lp.type = 'lowpass';
      this.lp.frequency.value = 20000;
      this.lp.Q.value = 0.0001;

      this.low = ctx.createBiquadFilter();
      this.low.type = 'lowshelf';
      this.low.frequency.value = 240;
      this.low.gain.value = 0;
      this.high = ctx.createBiquadFilter();
      this.high.type = 'highshelf';
      this.high.frequency.value = 2400;
      this.high.gain.value = 0;

      this.eqGain = ctx.createGain();
      this.eqGain.gain.value = 1;
      this.hs = ctx.createBiquadFilter();
      this.hs.type = 'highshelf';
      this.hs.frequency.value = 5200;
      this.hs.gain.value = 0;

      /* taglio dei sub-bassi per gli altoparlanti del telefono (attivato da
         app.js con setMobileOut(true)): sotto ~110 Hz il diffusore non
         riproduce e il cono distorce, sporcando tutto il resto */
      this.sub = ctx.createBiquadFilter();
      this.sub.type = 'highpass';
      /* V35 — SPENTO di base: 10 Hz = passa tutto (i sub-bassi restano).
         Prima nasceva a 110 Hz e setMobileOut(false) usciva subito per il
         controllo «già impostato»: il taglio restava acceso anche su PC/TV
         e il suono perdeva tutti i bassi (-18 dB a 20 Hz misurati). */
      this.sub.frequency.value = 10;
      this.sub.Q.value = 0.7;
      this.sub.gain.value = 0;
      this._subOn = false;

      if (window.PALCO_DEBOLE) {
        /* v95.36: EQ VIVA anche in debole, catena minima
           bus -> hp -> low -> high -> hs -> eqGain (fuori lp/sub:
           il lowpass «clean» in debole non agisce, hp/hs sì).
           Prima bus->eqGain rendeva morti preset/clean/low/high. */
        this.bus.connect(this.hp);
        this.hp.connect(this.low);
        this.low.connect(this.high);
        this.high.connect(this.hs);
        this.hs.connect(this.eqGain);
      } else {
        this.bus.connect(this.hp);
        this.hp.connect(this.lp);
        this.lp.connect(this.low);
        this.low.connect(this.high);
        this.high.connect(this.hs);
        this.hs.connect(this.sub);
        this.sub.connect(this.eqGain);
      }
      this.eqGain.connect(this.out);

      /* Riverbero: un convolutore con una risposta sintetica (2 s, coda
         morbida). Si accende solo se il file MIDI chiede riverbero
         (CC91) e comunque in misura discreta. */
      this.verb = null;
      this.verbGain = null;
      this.verbSend = null;
      this._verbOn = false;

      this.mix = 'banda';
      this._chMul = new Array(16).fill(1);
      this._chMul[9] = 0.25;   /* v95.7: batteria sotto la melodia (vedi setMix) */
      this.eqPreset = 'piatto';
      this.applyEq('piatto');
      this._init();
    }

    /* ---- effetti (creati al primo uso): riverbero (CC91) e coro (CC93) ----
       V36 — il riverbero è ora Schroeder/Freeverb (4 filtri pettine + 2
       all-pass per canale, coda ~1,8 s): la vecchia risposta di convoluzione
       era fatta di RUMORE BIANCO decaduto e «frusciava» in modo continuo
       (come un vinile o un'interferenza radio) appena il file chiedeva un
       po' di riverbero. Questo è lo stesso tipo di riverbero dei synth MIDI
       classici: pulito, senza rumore proprio.
       Il coro è fatto di due linee di ritardo modulato (0,8–1,1 Hz).
       Il livello di ciascuno NON è fisso: ogni voce manda al riverbero/coro
       una quantità proporzionale al valore che il file MIDI chiede per il
       suo canale (CC91 / CC93, 0…127). */
    _ensureFx() {
      if (this.verb || this._fxFail) return;
      const ctx = this.ctx;
      try {
        /* pettine con feedback e smorzamento: delay → lowpass → gain → delay */
        const pettine = (ritardo, fb, damp) => {
          const d = ctx.createDelay(0.15);
          d.delayTime.value = ritardo;
          const lp = ctx.createBiquadFilter();
          lp.type = 'lowpass';
          lp.frequency.value = damp;
          lp.Q.value = 0.5;          // niente risonanza: con Q=1 il loop a 0.84 esplodeva
          const f = ctx.createGain();
          f.gain.value = fb;
          d.connect(lp); lp.connect(f); f.connect(d);
          this._fxNodes.push(d, lp, f);
          return d;
        };
        const allpass = (ritardo, g) => {
          const d = ctx.createDelay(0.05);
          d.delayTime.value = ritardo;
          const f = ctx.createGain();
          f.gain.value = -g;
          d.connect(f); f.connect(d);
          const out = ctx.createGain();
          d.connect(out);
          this._fxNodes.push(d, f, out);
          return { in: d, out };
        };
        this.verb = ctx.createGain();       // nodo «capo» della rete (per compatibilità)
        this.verbGain = ctx.createGain();
        this.verbGain.gain.value = 0.22;   // 8 pettini in parallelo sommano x8
        this.revIn = ctx.createGain();
        this.revIn.gain.value = 1;
        /* V38 — Freeverb completo: 8 pettini + 4 allpass per canale (prima
           4+2: pochi stadi = riverbero «metallico/robotico»). Ritardi e
           stereo spread sono i valori standard di Freeverb. */
        const set = (dest) => {
          const ritardi = [0.02531, 0.02694, 0.02896, 0.03075, 0.03225, 0.03381, 0.03533, 0.03669]
            .map(x => x + dest);
          const passa = [0.01261, 0.01000, 0.00773, 0.00510].map(x => x + dest);
          const bus = ctx.createGain();
          for (const r of ritardi) {
            const c = pettine(r, 0.80, 3200);
            this.revIn.connect(c);
            c.connect(bus);
          }
          /* 4 allpass in cascata: diffondono la coda (prima solo 2) */
          let nodo = bus;
          for (const r of passa) {
            const stadio = allpass(r, 0.5);
            nodo.connect(stadio.in);
            nodo = stadio.out;
          }
          nodo.connect(this.verbGain);
        };
        set(0.0);
        set(0.00052);   // il canale destro è leggermente più lungo
        this.verb.connect(this.verbGain);
        this.verbGain.connect(this.lp);

        /* coro: due voci con ritardo modulato (LFO), sommate in uscita */
        this.choIn = ctx.createGain();
        this.choIn.gain.value = 1;
        this.choOut = ctx.createGain();
        this.choOut.gain.value = 1;
        this.choOut.connect(this.lp);
        const linea = (ritardo, freq, prof, dove) => {
          /* V38 — la modulazione era ±4,5 ms su 21 ms = ±350 cent di pitch:
             un effetto «sirena/robot». Un coro vero oscilla di ±40-70 cent. */
          const d = ctx.createDelay(0.08);
          d.delayTime.value = ritardo;
          const lfo = ctx.createOscillator();
          lfo.type = 'sine';
          lfo.frequency.value = freq;
          const lg = ctx.createGain();
          lg.gain.value = prof;
          lfo.connect(lg);
          lg.connect(d.delayTime);
          lfo.start();
          const g = ctx.createGain();
          g.gain.value = 0.5;
          this.choIn.connect(d);
          d.connect(g);
          /* V35 — ogni ramo del coro va da una parte (destra/sinistra):
             due ritardi modulati identici su entrambi i canali restavano
             «al centro» e allargavano poco; così il coro apre la scena. */
          if (dove && ctx.createStereoPanner) {
            const pn = ctx.createStereoPanner();
            pn.pan.value = dove;
            g.connect(pn);
            pn.connect(this.choOut);
            this._fxNodes.push(lfo, lg, d, g, pn);
          } else {
            g.connect(this.choOut);
            this._fxNodes.push(lfo, lg, d, g);
          }
        };
        linea(0.025, 0.83, 0.0010, -0.55);
        linea(0.035, 1.07, 0.0013, 0.55);
      } catch (e) { this.verb = null; this.choIn = null; this._fxFail = true; }
    }

    /* LFO del vibrato (CC1): un solo oscillatore a 5,5 Hz per il player */
    _ensureLfo() {
      if (this._vibLfo) return;
      try {
        const o = this.ctx.createOscillator();
        o.type = 'sine';
        o.frequency.value = 5.5;
        o.start();
        this._vibLfo = o;
      } catch (e) { this._vibLfo = null; }
    }

    /* pedale sustain (CC64): è giù al note-off? */
    _pedalDown(ch, t) {
      const a = this._pedalByCh && this._pedalByCh[ch];
      if (!a || !a.length) return false;
      let lo = 0, hi = a.length - 1, ans = null;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (a[mid].t <= t) { ans = a[mid]; lo = mid + 1; } else hi = mid - 1;
      }
      return !!(ans && ans.val >= 64);
    }
    /* primo rilascio del pedale dopo t (null se non c'è) */
    _pedalRelease(ch, t) {
      const a = this._pedalByCh && this._pedalByCh[ch];
      if (!a || !a.length) return null;
      let lo = 0, hi = a.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (a[mid].t < t) lo = mid + 1; else hi = mid; }
      if (lo >= a.length) return null;
      return (a[lo].val < 64) ? a[lo].t : null;
    }

    /* uscita «telefono»: inserisce/disinserisce il taglio dei sub-bassi.
       Spento = il filtro passa tutto (frequenza a 10 Hz, ben sotto l'udibile). */
    setMobileOut(on) {
      try {
        const t = this.ctx.currentTime;
        const già = this._subOn === !!on;
        this._subOn = !!on;
        if (già) return !!on;                           // stato già applicato
        this.sub.frequency.setTargetAtTime(on ? 110 : 10, t, 0.03);
      } catch (e) { /* noop */ }
      return !!on;
    }

    /* preset EQ: piatto | caldo | chiaro | discoteca | compatto */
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

    /* regolazione manuale della «pulizia audio» */
    cleanNoise(hpHz, lpHz, hsDb) {
      try {
        const t = this.ctx.currentTime;
        if (hpHz != null) this.hp.frequency.setTargetAtTime(Math.max(10, Math.min(800, hpHz)), t, 0.1);
        if (lpHz != null) this.lp.frequency.setTargetAtTime(Math.max(2000, Math.min(20000, lpHz)), t, 0.1);
        if (hsDb != null && this.hs) this.hs.gain.setTargetAtTime(Math.max(-12, Math.min(6, hsDb)), t, 0.1);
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
      this._brano = null;

      this._chMul = new Array(16).fill(1);
      this._chMul[9] = 0.25;   /* v95.7: batteria sotto la melodia (vedi setMix) */
      this.cc = [];
      this._ccByCh = Array.from({ length: 16 }, () => []);
      this.bend = [];                       // {t, ch, val} pitch bend (-8192…8191)
      this._bendByCh = Array.from({ length: 16 }, () => []);
      this._bendRange = new Array(16).fill(2);   // semitoni (RPN 0), default ±2
      this._chMelodia = -1;
      this._soloOn = false;
      this.melodiaLivello = 1.15; /* v95.38: controllo Melodia 0..1.5 */
      this._decodeGen = 0;
      this._pedalByCh = Array.from({ length: 16 }, () => []);   // CC64 (pedale sustain)
      this._fxNodes = [];
      this._fxFail = false;
      this._vibLfo = null;
      this._vibDepth = 0;
    }

    /* indice del primo evento con tempo > t (lista ordinata per .t) */
    _bisectRight(a, t) {
      let lo = 0, hi = a.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (a[mid].t <= t) lo = mid + 1; else hi = mid;
      }
      return lo;
    }

    /* valore di un controllo del canale all'istante t (ultimo inviato).
       v95.18 — corsie separate per CC + ricerca binaria: prima era una
       scansione da zero a OGNI nota (costo quadratico: a ~30 s di brano
       la TV non stava piu' dietro e la musica diventava muta) */
    _ccAt(ch, t, cc) {
      const lanes = this._ccLanes;
      if (lanes) {
        const a = lanes[ch] && lanes[ch][cc];
        if (!a || !a.length) return null;
        const i = this._bisectRight(a, t) - 1;
        return i >= 0 ? a[i].val : null;
      }
      const a = this._ccByCh[ch];
      if (!a || !a.length) return null;
      for (let k = this._bisectRight(a, t) - 1; k >= 0; k--) {
        if (a[k].cc === cc) return a[k].val;
      }
      return null;
    }

    /* pitch bend del canale all'istante t, in semitoni */
    _bendAt(ch, t) {
      const a = this._bendByCh[ch];
      if (!a || !a.length) return 0;
      const i = this._bisectRight(a, t) - 1;
      if (i < 0) return 0;
      return (a[i].val / 8192) * (this._bendRange[ch] || 2);
    }

    setMix(nome, melodiaCh, melodiaLivello) {
      this.mix = nome || 'banda';
      if (typeof melodiaLivello === 'number' && isFinite(melodiaLivello)) {
        this.melodiaLivello = Math.max(0, Math.min(1.5, melodiaLivello));
      }
      const chMel = (melodiaCh != null && melodiaCh >= 0) ? melodiaCh : this._chMelodia;
      const m = new Array(16).fill(1);
      /* v95.38 — «Banda» = melodia chiara di default. Prima solo la
         batteria era contenuta: tappeti/chitarre/archi a pieno volume
         coprivano la linea cantata, specie col tetto voci debole.
         Ora accompagnamento in ducking, basso e batteria definiti ma
         sotto, melodia in primo piano. «bandaPiena» conserva il vecchio
         bilancio per confronto A/B. */
      if (this.mix === 'bandaPiena') {
        m[9] = 0.25;
      } else if (this.mix === 'leggero') {
        m[9] = 0.20;
        for (let c = 0; c < 16; c++) {
          if (c === chMel) { m[c] = 1.30 * this.melodiaLivello; continue; }
          const pr = this._progAt(c, 0).prog;
          m[c] = (pr >= 32 && pr <= 39) ? 0.70 : ((pr >= 88 && pr <= 95) || (pr >= 48 && pr <= 51) ? 0.42 : 0.58);
        }
      } else if (this.mix === 'senzaBatt') {
        m[9] = 0;
        for (let c = 0; c < 16; c++) if (c !== 9) m[c] = (c === chMel) ? 1.30 * this.melodiaLivello : 0.66;
      } else if (this.mix === 'soloMelodia') {
        if (chMel >= 0) for (let c = 0; c < 16; c++) m[c] = (c === chMel) ? this.melodiaLivello : 0;
        this._soloOn = chMel >= 0;
      } else if (this.mix === 'senzaMelodia') {
        m[9] = 0.30;
        for (let c = 0; c < 16; c++) {
          const pr = this._progAt(c, 0).prog;
          m[c] = (pr >= 32 && pr <= 39) ? 0.82 : 0.78;
        }
        if (chMel >= 0) m[chMel] = 0;
      } else { /* banda: melodia chiara */
        this.mix = 'banda';
        m[9] = 0.32; /* ritmo presente, non sopra la voce */
        for (let c = 0; c < 16; c++) {
          if (c === 9) continue;
          if (c === chMel) { m[c] = 1.35 * this.melodiaLivello; continue; }
          const pr = this._progAt(c, 0).prog;
          if (pr >= 32 && pr <= 39) m[c] = 0.78;        /* basso definito */
          else if ((pr >= 88 && pr <= 95) || (pr >= 48 && pr <= 51) || (pr >= 16 && pr <= 23)) m[c] = 0.46; /* pad/archi/organo */
          else if (pr >= 0 && pr <= 15) m[c] = 0.62;    /* piano/cromatici */
          else m[c] = 0.64;
        }
      }
      if (this.mix !== 'soloMelodia') this._soloOn = false;
      this._chMul = m;
      return this.mix;
    }

    /* v95.38 — priorità voci: la melodia non viene mai rubata se esiste
       un'alternativa; poi basso/batteria (ritmo), poi accompagnamento,
       per primi pad/tappeti e code vecchie. */
    _prioritaVoce(v) {
      if (!v) return 0;
      if (v.isMelodia) return 100;
      if (v.ch === 9 || (v.prog >= 32 && v.prog <= 39)) return 60;
      const pr = v.prog || 0;
      if ((pr >= 88 && pr <= 95) || (pr >= 48 && pr <= 51) || (pr >= 16 && pr <= 23)) return 10;
      return 40;
    }
    _scegliVittima(candidati, ora, proteggiAttacchi) {
      let idx = -1, bestScore = Infinity, oldest = Infinity;
      for (let i = 0; i < candidati.length; i++) {
        const w = candidati[i];
        if (!w) continue;
        const st = (w.startsAt != null) ? w.startsAt : (w.born || 0);
        if (proteggiAttacchi && ora != null && (ora - Math.max(w.born || 0, st)) <= 0.12 && !w.isMelodia) {
          /* attacchi accompagnamento protetti solo se non serve alla melodia */
        }
        const score = this._prioritaVoce(w);
        if (score < bestScore || (score === bestScore && st < oldest)) {
          bestScore = score; oldest = st; idx = i;
        }
      }
      return idx;
    }

    /* Trova il canale che porta la MELODIA (la voce da cantare).
       Non basta contare le note: il canale più affollato è spesso il basso
       o il tappeto. Si guardano invece:
         - quante sillabe del testo cadono su una nota del canale (il cantato
           segue le sillabe; l'accompagnamento no);
         - la polifonia: la voce è una nota alla volta, il tappeto no;
         - la tessitura: niente bassi (sotto il DO3) né programmi di basso;
         - il programma timbrico: fiati/voce/lead premiati, pad/organo no.
       Le note del testo (parsed.lyrics[].chars[].t) sono facoltative: se
       mancano si usa solo la forma della linea (monodica, intonata). */
    trovaMelodia(notes) {
      if (!notes || !notes.length) return -1;
      const b = this._brano || {};
      /* tempi delle sillabe (una per carattere non vuoto) */
      const sills = [];
      const lyrs = b.lyrics || [];
      for (const l of lyrs) {
        if (l && l.chars && l.chars.length) {
          for (const c of l.chars) {
            if (c && typeof c.t === 'number' && isFinite(c.t) && !/^\s*$/.test(c.text || 'x')) sills.push(c.t);
          }
        } else if (l && typeof l.t === 'number') {
          sills.push(l.t);
        }
      }
      sills.sort((x, y) => x - y);
      /* se il testo è enorme si campiona (basta la statistica) */
      const maxS = 400;
      const sillsU = sills.length > maxS ? sills.filter((_, i) => i % Math.ceil(sills.length / maxS) === 0) : sills;

      const perCh = Array.from({ length: 16 }, () => ({ n: 0, t: [], dur: 0, midi: 0, vel: 0 }));
      for (const n of notes) {
        if (n.ch === 9 || n.ch < 0 || n.ch > 15) continue;
        const a = perCh[n.ch];
        a.n++; a.t.push(n); a.dur += (n.dur || 0); a.midi += n.midi; a.vel += (n.vel || 80);
      }
      let best = -1, bv = -Infinity;
      for (let c = 0; c < 16; c++) {
        const a = perCh[c];
        if (!a.n) continue;
        const arr = a.t.sort((x, y) => x.t - y.t);
        const meanMidi = a.midi / a.n;
        const avgDur = a.dur / a.n;
        /* polifonia: media delle note contemporanee e massimo */
        let cur = 0, sum = 0, mx = 0, j = 0;
        const ev = [];
        for (const n of arr) { ev.push([n.t, 1]); ev.push([n.t + (n.dur || 0.05), -1]); }
        ev.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
        for (const e of ev) { cur += e[1]; if (cur > mx) mx = cur; sum += cur; }
        const poly = sum / Math.max(1, ev.length);
        /* programma più usato sul canale */
        const pcount = new Map();
        for (const n of arr) {
          let pr = 0;
          try { pr = this._progAt(c, n.t).prog || 0; } catch (e) { pr = 0; }
          pcount.set(pr, (pcount.get(pr) || 0) + 1);
        }
        let prog = 0, pcn = 0;
        for (const [k, v] of pcount) if (v > pcn) { pcn = v; prog = k; }
        /* quanto il canale "segue" le sillabe */
        let hit = 0;
        if (sillsU.length) {
          const on = arr.map(n => n.t);
          let k = 0, okS = 0;
          for (const s of sillsU) {
            /* nota che inizia vicino alla sillaba, oppure che la tiene */
            while (k < on.length && on[k] < s - 0.18) k++;
            let m = 0;
            for (let q = k; q < arr.length && arr[q].t <= s + 0.18; q++) {
              const n = arr[q];
              if (Math.abs(n.t - s) <= 0.18) { m = 1; break; }
              if (m === 0 && n.t <= s + 0.05 && n.t + (n.dur || 0.05) >= s - 0.02) m = 0.6;
            }
            okS += m;
          }
          hit = okS / sillsU.length;
        }
        let sc = 0;
        if (sillsU.length) sc += hit * 3.0;      /* il testo è il segnale più forte */
        /* monodica = voce; il tappeto/accordo viene penalizzato */
        if (poly <= 1.25) sc += 0.55;
        else if (poly <= 2.1) sc += 0.25;
        else if (poly <= 3.1) sc -= 0.45;
        else sc -= 2.0 * Math.min(3, poly - 3) + 0.9;
        if (mx > 3) sc -= 0.35 * Math.min(6, mx - 3);
        /* tessitura: la voce sta in alto, il basso no */
        if (meanMidi < 45) sc -= 1.8;
        else if (meanMidi < 53) sc -= 0.9;
        else if (meanMidi < 57) sc -= 0.2;
        if (meanMidi > 86) sc -= 1.0;                 /* fischi/campanelli */
        /* programmi: bassi e batteria fuori; voce/fiato/lead premiati;
           pad e organi (tappeti) penalizzati */
        if (prog >= 32 && prog <= 39) sc -= 2.2;
        if (prog === 119 || (prog >= 112 && prog <= 118)) sc -= 0.8;   /* percussioni */
        if ((prog >= 52 && prog <= 54) || prog === 85 || prog === 86 || prog === 87) sc += 0.18;
        if (prog >= 64 && prog <= 79) sc += 0.3;
        if (prog >= 88 && prog <= 95) sc -= 0.5;      /* pad */
        if (prog >= 16 && prog <= 23) sc -= 0.35;     /* organi */
        /* continuità: la voce ha note di durata "cantabile" */
        if (avgDur >= 0.14 && avgDur <= 1.5) sc += 0.15;
        if (avgDur < 0.06) sc -= 0.6;                 /* abbellimenti/arpeggi */
        /* a parità, il canale con più note cantabili */
        sc += Math.min(0.3, a.n / 2000);
        if (sc > bv) { bv = sc; best = c; }
      }
      this._chMelodia = best;
      return best;
    }

    /* carica il SoundFont (una sola volta per banco) */
    ensureReady(url, parsed) {
      this._url = url || this._url;
      if (parsed) this._brano = parsed;
      if (this.ready && this._sfUrl === this._url) {
        /* banco già pronto: se il brano chiede campioni non ancora decodificati,
           li decodifichiamo ora (senza ricostruire tutto il banco) */
        return this._ensureNeeded().then(() => true);
      }
      if (this.ready) {
        /* banco strumenti diverso scelto dall'utente: ricarica */
        this.ready = false;
        this._buffers = [];
        this._loop = [];
      }
      if (this._loading && this._loadingUrl === this._url) return this._loading;
      this._loadingUrl = this._url;
      this._loading = (async () => {
        const r = await fetch(this._url, { cache: 'force-cache' });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const ab = await r.arrayBuffer();
        this.sf = parse(ab);
        this._buffers = new Array(this.sf.samples.length).fill(null);
        this._loop = new Array(this.sf.samples.length).fill(null);
        await this._decodeNeeded(this._brano);
        this._sfUrl = this._url;
        this.ready = true;
        if (this._pending) { const p = this._pending; this._pending = null; this._applyParsed(p); }
        return true;
      })();
      this._loading.catch(() => { this._loading = null; });
      return this._loading;
    }

    /* decodifica i campioni che servono al brano corrente (e solo quelli) */
    _ensureNeeded() {
      if (!this.ready || !this.sf) return Promise.resolve(true);
      return this._decodeNeeded(this._brano);
    }

    /* ---- quali campioni servono a QUESTO brano ---- */
    _neededSamples(parsed) {
      const notes = parsed && parsed.notes;
      if (!notes || !notes.length) return null;
      const set = new Set();
      const byCh = Array.from({ length: 16 }, () => []);
      for (const p of (parsed.progChanges || [])) {
        if (p.ch >= 0 && p.ch < 16) byCh[p.ch].push(p);
      }
      for (const a of byCh) a.sort((x, y) => x.t - y.t);
      /* v95.19 — programma esatto per nota (ricerca binaria, come _progAt):
         prima il puntatore partiva dal PRIMO cambio del canale, quindi le
         note prima del primo cambio prendevano lo strumento sbagliato e
         qualche campione restava senza decodifica */
      const progAt = (ch, quando) => {
        if (ch === 9) return { bank: 128, prog: 0 };
        const a = (ch >= 0 && ch < 16) ? byCh[ch] : null;
        if (!a || !a.length) return { bank: 0, prog: 0 };
        let lo = 0, hi = a.length;
        while (lo < hi) { const m = (lo + hi) >> 1; if (a[m].t <= quando) lo = m + 1; else hi = m; }
        return lo ? a[lo - 1] : { bank: 0, prog: 0 };
      };
      const add = (ch, prog, key, vel) => {
        let zones;
        try { zones = this._zonesFor(ch, prog, key, vel); } catch (e) { return; }
        for (const z of zones) if (z[53] != null) set.add(z[53]);
      };
      for (const n of notes) add(n.ch, progAt(n.ch, n.t), n.midi, n.vel || 80);
      /* mappa batteria completa (metronomo, conto alla rovescia, guida) */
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
      const cambioBrano = !this._brano || this._brano !== parsed;
      this._brano = parsed;
      this.notes = (parsed.notes || []).slice().sort((a, b) => a.t - b.t);
      this.progChanges = parsed.progChanges || [];
      this._progByCh = Array.from({ length: 16 }, () => []);
      for (const pc of this.progChanges) {
        if (pc.ch >= 0 && pc.ch < 16) this._progByCh[pc.ch].push(pc);
      }
      for (const a of this._progByCh) a.sort((x, y) => x.t - y.t);

      /* controlli (volume, pan, espressione, sustain, riverbero, RPN) */
      this.cc = parsed.cc || [];
      this._ccByCh = Array.from({ length: 16 }, () => []);
      for (const e of this.cc) {
        if (e.ch >= 0 && e.ch < 16) this._ccByCh[e.ch].push(e);
      }
      for (const a of this._ccByCh) a.sort((x, y) => x.t - y.t);
      /* corsie per singolo CC: _ccAt le cerca per binaria (v95.18) */
      this._ccLanes = Array.from({ length: 16 }, () => ({}));
      for (const e of this.cc) {
        if (e.ch < 0 || e.ch > 15) continue;
        const L = this._ccLanes[e.ch];
        (L[e.cc] || (L[e.cc] = [])).push({ t: e.t, val: e.val });
      }
      for (const L of this._ccLanes) for (const kk in L) L[kk].sort((x, y) => x.t - y.t);
      /* pedale sustain: solo gli eventi CC64, in ordine di tempo */
      this._pedalByCh = Array.from({ length: 16 }, () => []);
      for (const e of this.cc) {
        if (e.cc === 64 && e.ch >= 0 && e.ch < 16) this._pedalByCh[e.ch].push(e);
      }
      for (const a of this._pedalByCh) a.sort((x, y) => x.t - y.t);

      /* pitch bend e range di bend (RPN 0) */
      this.bend = parsed.bend || [];
      this._bendByCh = Array.from({ length: 16 }, () => []);
      this._bendRange = new Array(16).fill(2);
      for (const b of this.bend) {
        if (b.ch >= 0 && b.ch < 16) this._bendByCh[b.ch].push(b);
      }
      for (const a of this._bendByCh) a.sort((x, y) => x.t - y.t);
      for (const rr of (parsed.bendRange || [])) {
        if (rr.ch >= 0 && rr.ch < 16) this._bendRange[rr.ch] = rr.range;
      }

      /* v95.4 — il canale melodico scelto dal parser (allineamento agli INIZI
         sillaba, v95.3) è più affidabile del calcolo locale: il metro per
         caratteri qui sotto si lascia ingannare dagli accompagnamenti densi
         (su cumuli.kar dava il tappeto d'archi invece della linea cantata). */
      if (parsed.melodiaCh >= 0) {
        this._chMelodia = parsed.melodiaCh;
      } else {
        this.trovaMelodia(this.notes);
      }
      /* v95.4 — melodia segnaposto (es. cumuli.kar: linea meccanica sbagliata):
         la "melodia" del file è un segnaposto, viene esclusa dal mix (base + testo).
         this.mix (la preferenza utente) resta invariata per i brani successivi;
         il menu Strumenti può forzare qualsiasi mix anche su questo brano. */
      if (parsed.melodiaSegnaposto) {
        const preferito = this.mix;
        try { this.setMix('senzaMelodia', this._chMelodia); } catch (e) { /* noop */ }
        this.mix = preferito || 'banda';
      } else {
        try { this.setMix(this.mix || 'banda', this._chMelodia); } catch (e) { /* noop */ }
      }
      this.duration = parsed.duration || 0;
      if (this.notes.length) {
        let m = 0;
        for (const n of this.notes) if (n.t + n.dur > m) m = n.t + n.dur;
        this.duration = Math.max(this.duration, m);
      }
      this.offset = 0;
      /* decodifica in background i campioni di questo brano (se mancano) */
      if (cambioBrano) this._ensureNeeded().catch(() => {});
    }

    /* ---- decodifica dei campioni necessari ---- */
    async _decodeNeeded(parsed) {
      if (!this.sf || !this.sf.smpl) return;
      let solo = parsed ? this._neededSamples(parsed) : null;
      if (!solo) {
        /* nessun brano noto: decodifica tutto il banco (comportamento
           storico; nell'app il brano c'è sempre e si decodifica solo
           ciò che serve) */
        solo = new Set();
        for (let i = 0; i < this.sf.samples.length; i++) solo.add(i);
      }
      const gen = this._decodeGen;
      const daFare = [];
      for (const i of solo) {
        if (this._buffers[i]) continue;
        if (!this.sf.samples[i] || this.sf.samples[i].type === 0) continue;
        daFare.push(i);
      }
      if (!daFare.length) return;
      const smpl = this.sf.smpl, buf = this.sf.buffer;
      let conta = 0;
      for (const i of daFare) {
        if (gen !== this._decodeGen) return;        // altro banco/brano nel frattempo
        const s = this.sf.samples[i];
        if (!s || s.end <= s.start) continue;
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
        if (frames > 400000) { await new Promise(r => setTimeout(r, 0)); if (gen !== this._decodeGen) return; }
        this._buffers[i] = this._resample(int16, rate);
        /* loop del SoundFont: sono offset ASSOLUTI nel file → si tolgono
           start. Si usa il loop così com'è (come il sintetizzatore di
           riferimento): la giunzione è già chiusa nei banchi GM. */
        const k = this.ctx.sampleRate / rate;
        const ls = Math.max(0, Math.round((s.sstart - s.start) * k));
        const le = Math.min(this._buffers[i].length, Math.round((s.send - s.start) * k));
        this._loop[i] = { s: ls, e: le, raw: { s: s.sstart, e: s.send } };
        if (++conta % 4 === 0 || frames > 262144) await new Promise(r => setTimeout(r, 0));   /* v95.19: su TV cede il thread piu' spesso */
      }
    }

    /* Ricampionamento con interpolazione cubica (Catmull-Rom) */
    _resample(int16, nativeRate) {
      const ctxRate = this.ctx.sampleRate || 44100;
      const inv = 1 / 32768;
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
        d[i] = Math.max(-1, Math.min(1, v * inv));   /* v95.35 anti-overshoot */
      }
      return out;
    }

    /* ---- strumento attivo per canale/nota ---- */
    _progAt(ch, t) {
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

    /* zone (dello strumento) che suonano questa nota, con i generatori
       del preset sommati a quelli dello strumento (regola SF2) */
    _zonesFor(ch, prog, key, vel) {
      const pm = this.sf.presetMap;
      let pi = null;
      const get = k => (pm.has(k) ? pm.get(k) : null);
      if (ch === 9) {
        pi = get(128 * 128 + (prog.prog & 127));
        if (pi == null) pi = get((prog.bank || 0) * 128 + (prog.prog & 127));
      } else {
        if ((prog.bank || 0) < 128) pi = get((prog.bank || 0) * 128 + (prog.prog & 127));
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
          if (key >= lo && key <= hi && vel >= vlo && vel <= vhi) {
            if (pz.gens && Object.keys(pz.gens).length) {
              /* copia con i generatori del preset sommati (solo quelli che
                 influenzano il suono: inviluppo, filtro, attenuazione, pan).
                 Eccezioni come in TSF: loopMode (54), ExclusiveClass (57) e
                 OverridingRootKey (58) non sono offset additivi — valgono
                 quelli dello strumento; il preset conta solo se lo strumento
                 non li dichiara. Prima si sommavano e i range/loop dei
                 campioni uscivano corrotti. */
              const m = z.slice();
              for (const k in pz.gens) {
                const kk = +k;
                if (kk === 54 || kk === 57 || kk === 58) {
                  /* ignorati, come nel merge di TSF: valgono quelli dello
                     strumento. Il fallback dal preset faceva raddoppiare
                     l'ExclusiveClass sui rullanti (v1+v2 si uccidevano a
                     vicenda e il colpo usciva a metà volume). */
                } else {
                  m[kk] = (m[kk] != null ? m[kk] : 0) + pz.gens[k];
                }
              }
              out.push(m);
            } else out.push(z);
          }
        }
      }
      return out;
    }

    /* timecents -> secondi (con il limite SF2: sotto -11950 = 0) */
    _tc(v) {
      if (v == null || v <= -11950) return 0;
      const s = Math.pow(2, Math.max(-12000, Math.min(8000, v)) / 1200);
      return Math.max(0, Math.min(30, s));
    }

    /* ---- una nota ---- */
    _scheduleNote(n, when, dur) {
      if (this._chMul[n.ch] === 0) return;
      const prog = this._progAt(n.ch, n.t);
      const vel = n.vel || 80;
      const zones = this._zonesFor(n.ch, prog, n.midi, vel);
      let fatte = 0;
      for (const z of zones) {
        const sid = z[53];
        if (sid == null) continue;
        const buf = this._buffers[sid];
        if (!buf) continue;
        this._voice(z, sid, this.sf.samples[sid], buf, n, when, dur, prog);
        if (window.PALCO_AUDIO_LEGGERO && ++fatte >= (window.PALCO_DEBOLE ? 1 : 2)) break;   /* v95.20 TV max 2 zone/nota; v95.24 device debole: 1 sola zona (metà sorgenti audio) */
      }
    }

    _voice(z, sid, sample, buf, n, when, dur, prog) {
      const ctx = this.ctx;
      const ch = n.ch;
      const perc = (ch === 9);
      const vel = n.vel || 80;

      /* --- ExclusiveClass (gen 57) ---
         Come in TSF: ogni voce con lo stesso «gruppo» dello stesso banco
         viene spenta all'istante dalla nuova. Nei kit delle percussioni è
         ciò che tiene i colpi netti (charleston che taglia la coda del
         precedente, piatto che spegne il ride): senza questo le code si
         accumulano in una continua «sfrigolio». Il gen 57 è già incluso
         in z dal merge preset×strumento. */
      const grp = (z[57] != null && z[57] !== 0) ? z[57] : 0;
      const presetKey = ((prog && prog.bank != null) ? prog.bank : 0) * 128 + ((prog && prog.prog != null) ? prog.prog : 0);
      if (grp) {
        for (const w of this._voices) {
          if (w.group === grp && w.presetKey === presetKey) this._endQuick(w, when);
        }
      }

      /* --- intonazione ---
         semi = (nota - nota fondamentale) * scaleTuning/100 + trasposizione
         + accordatura fine. scaleTuning (gen 56) è 100 di norma, 0 sulle
         percussioni: lì il campione si suona SEMPRE alla sua altezza (era
         il motivo per cui rullante e cassa uscivano 2 ottave più acute e
         più forti del dovuto). */
      const bend = this._bendAt(ch, n.t);
      const key = n.midi + this.keySemi + bend;
      const root = (z[58] != null) ? z[58] : (sample.orig !== 255 ? sample.orig : 60);
      const scaleT = (z[56] != null) ? z[56] : 100;
      const tune = (z[51] || 0) * 100 + (z[52] || 0) + (sample.pitchCorr || 0);
      const semi = (key - root) * (scaleT / 100) + tune / 100;
      const rate = Math.pow(2, semi / 12);
      if (!isFinite(rate) || rate <= 0) return;

      /* --- lettura del campione (con loop, se previsto) ---
         Web Audio non ha un «loopStart/loopEnd in campioni sorgente»: si
         usa AudioBufferSourceNode con loop sulla copia già ricampionata. */
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = rate;

      /* v93 — pitch bend IN CORSA: vibrato e portamento (fino a 4700 bend in
         un brano) prima venivano applicati solo all'inizio della nota e la
         melodia risultava stonata rispetto ai player MIDI classici. */
      try {
        const bl = this._bendByCh[ch] || [];
        if (bl.length) {
          const span0 = n.t, span1 = n.t + n.dur;
          /* v95.18 — si parte dal primo evento utile (binaria) invece che
             da zero a ogni nota; in modalita' leggera gli eventi fitti
             del bend vengono campionati (max ~24 per nota) */
          const bi0 = this._bisectRight(bl, span0);
          const bi1 = this._bisectRight(bl, span1);
          const quantiB = bi1 - bi0;
          const passoB = (window.PALCO_AUDIO_LEGGERO && quantiB > 24) ? Math.ceil(quantiB / 24) : 1;
          for (let bi = bi0; bi < bi1; bi += passoB) {
            const b = bl[bi];
            const semiB = (n.midi + this.keySemi + (b.val / 8192) * (this._bendRange[ch] || 2) - root) * (scaleT / 100) + tune / 100;
            const rB = Math.pow(2, semiB / 12);
            if (isFinite(rB) && rB > 0) {
              src.playbackRate.setValueAtTime(rB, when + (b.t - span0) / (this.rate || 1));
            }
          }
        }
      } catch (e) { /* noop */ }

      const modes = (z[54] != null) ? z[54] : 0;      // SF2: default = nessun loop
      const lp = this._loop[sid];
      let usaLoop = ((modes & 1) !== 0) && lp && lp.e > lp.s + 8 && lp.e <= buf.length;
      if (perc) usaLoop = false;              // percussioni: un colpo, senza loop
      if (usaLoop) {
        /* ATTENZIONE: in Web Audio loopStart/loopEnd sono in SECONDI
           (tempo del buffer), non in campioni. Passando i campioni il loop
           partiva a fine campione (pochi millisecondi) → il motore ripeteva
           un frammento con continui salti: era il «ronzio/graffio» che si
           sentiva, tanto più evidente quanto meno strumenti c'erano. */
        const srBuf = buf.sampleRate || this.ctx.sampleRate || 44100;
        src.loop = true;
        src.loopStart = Math.max(0, lp.s / srBuf);
        src.loopEnd = Math.min(buf.duration, lp.e / srBuf);
      }

      /* --- inviluppo dell'ampiezza (SF2: delay, attack, hold, decay,
             sustain, release — in timecents). stessa matematica del
             sintetizzatore di riferimento (stile FluidSynth/LinuxSampler):
             attacco lineare, decadimento esponenziale che in «decay»
             secondi scende di -9.226 nEP (circa -80 dB) passando per il
             sustain, rilascio esponenziale con la stessa inclinazione. --- */
      const t0 = when;
      let tOff = when + Math.max(0.04, dur);          // note-off
      /* --- pedale sustain (CC64) ---
         Se il pedale è giù quando il tasto viene rilasciato, la nota
         continua fino a quando il pedale si alza (come su un pianoforte).
         Nei .kar è usato spesso (in «Amico» 142 eventi CC64, 168 note
         restano appese in media 0,16 s in più): senza pedale il suono
         risulta «a scatti», secco. Le percussioni non hanno pedale. */
      if (!perc && this._pedalDown(ch, tOff)) {
        const tPed = this._pedalRelease(ch, tOff);
        tOff = (tPed != null) ? Math.max(tOff, tPed) : Math.max(tOff, tOff + 0.35);
      }
      const delayT = this._tc(z[33]);
      const atk = this._tc(z[34]);
      /* KeyNumToVolEnvHold/Decay (39, 40): in centesimi di timecents per
         semitono sotto il Do centrale; per le percussioni variano il
         decadimento con la nota (tom più alti suonano più corti). */
      let holdTc = (z[35] != null) ? z[35] : -12000;
      let decTc = (z[36] != null) ? z[36] : -12000;
      if (z[39]) holdTc += z[39] * (60 - n.midi);
      if (z[40]) decTc += z[40] * (60 - n.midi);
      const holdT = holdTc < -11950 ? 0 : this._tc(holdTc);
      const decT = decTc < -11950 ? 0 : this._tc(decTc);
      const susCb = (z[37] != null) ? Math.max(0, Math.min(1440, z[37])) : 0;
      const sus = Math.pow(10, -susCb / 200);
      const relT = Math.max(0.01, this._tc(z[38]));
      /* SF2/LinuxSampler: in «decay» secondi il livello scende di 9,226
         neper (in ampiezza lineare) = 9,226*20/ln(10) ≈ 80 dB. */
      const EXP = 9.226;
      const EXP_DB = EXP * 20 / Math.LN10;            // ≈ 80,14 dB

      /* --- volume come un sintetizzatore MIDI ---
         gain = 10^(-attenuazione/200) * (velocity/127)
         attenuazione = generatore 48 in centesimi di dB (0,1 dB per unità);
         la velocity è lineare in ampiezza, come in FluidSynth/LinuxSampler
         (dB = -20*log10(1/vel)). */
      const atten = (z[48] != null) ? Math.max(0, Math.min(1440, z[48])) : 0;
      const attGain = Math.pow(10, -atten / 200);
      const vn = Math.max(1, Math.min(127, vel));
      const velGain = Math.max(0.00001, vn / 127);

      /* CC7 (volume) e CC11 (espressione): curva cubica come il GM reale.
         Se il file non li manda valgono 127 (=1.0), come su un synth. */
      const ccV = this._ccAt(ch, n.t, 7);
      const ccE = this._ccAt(ch, n.t, 11);
      const vol7 = Math.pow((ccV == null ? 127 : ccV) / 127, 3);
      const expr11 = Math.pow((ccE == null ? 127 : ccE) / 127, 3);
      /* in «solo melodia» resta una sola voce: si rialza il livello di ~10 dB
         (×3,0) così il cantato da solo non suona esile rispetto al brano */
      const soloMul = (this.mix === 'soloMelodia' && this._soloOn) ? 3.0 : 1;
      const mixCh = (this._chMul[ch] != null ? this._chMul[ch] : 1) * soloMul;

      /* Livello di riferimento = quello del sintetizzatore MIDI vero
         (FluidSynth/TinySoundFont): il banco è già bilanciato, i volumi li
         dà il file MIDI (CC7/CC11) e la velocity. Niente «compensazioni»
         per singolo strumento: quelle erano la causa del +9 dB su chitarra
         e archi (che saturava il limitatore) e del -7 dB su flauto e organo. */
      const GAIN_BASE = 1.0;
      let amp = GAIN_BASE * attGain * velGain * vol7 * expr11 * mixCh;
      if (!(amp > 0.000001)) amp = 0.000001;

      /* --- filtro passa-basso di zona + MODULAZIONE dell'inviluppo di
             modulazione sul taglio (generatore 11 ModEnvToFilterFc) e
             sull'intonazione (generatore 7 ModEnvToPitch) ---
         È ciò che dà «vita» a pianoforte e chitarra acustica di GeneralUser
         GS: InitialFilterFc 7931 + ModEnv 2200 apre il filtro a ~2,8 kHz
         all'attacco e lo richiude a ~800 Hz in ~2,5 s. */
      let head = src;
      const nodes = [src];
      const fcBase = (z[8] != null) ? Math.max(1500, Math.min(13500, z[8])) : 13500;
      const modEnvToFc = (z[11] != null) ? Math.max(-12000, Math.min(12000, z[11])) : 0;
      const modEnvToPitch = (z[7] != null) ? Math.max(-12000, Math.min(12000, z[7])) : 0;

      /* inviluppo di modulazione (generatori 25…32), stessa matematica
         dell'ampiezza: delay, attack lineare 0→1, hold, decay lineare
         verso il sustain, sustain, release lineare verso 0.
         Il sustain è «quanto scende»: 1000 = 0, 0 = 1. */
      const mDelayT = this._tc(z[25]);
      let mAtkT = this._tc(z[26]);
      let mHoldTc = (z[27] != null) ? z[27] : -12000;
      let mDecTc = (z[28] != null) ? z[28] : -12000;
      if (z[31]) mHoldTc += z[31] * (60 - n.midi);          // KeyNumToModEnvHold
      if (z[32]) mDecTc += z[32] * (60 - n.midi);           // KeyNumToModEnvDecay
      const mHoldT = mHoldTc < -11950 ? 0 : this._tc(mHoldTc);
      const mDecT = mDecTc < -11950 ? 0 : this._tc(mDecTc);
      const mSus = (z[29] != null) ? 1 - Math.max(0, Math.min(1000, z[29])) / 1000 : 1;
      const mRelT = this._tc(z[30]);
      /* l'attacco dell'inviluppo di modulazione si accorcia con la velocity
         (regola SF2: durata × (145 − velocity)/144) */
      const mAtkV = mAtkT * ((145 - Math.min(127, vel)) / 144);

      const mStart = t0 + mDelayT;
      const mA = mStart + mAtkV;
      const mH = mA + mHoldT;
      const mD = mH + Math.max(0, mDecT * (1 - mSus));
      const mRelEnd = tOff + Math.max(0.01, mRelT);
      /* livello dell'inviluppo di modulazione (0…1) a un istante t */
      const modEnvAt = t => {
        if (t < mStart) return 0;
        if (t < mA) return mAtkV > 0 ? (t - mStart) / mAtkV : 1;
        if (t < mH) return 1;
        if (t < mD) return 1 - (1 - mSus) * ((t - mH) / (mD - mH));
        return mSus;
      };
      /* dopo il note-off scende linearmente a 0 in release secondi */
      const mAtOff = modEnvAt(tOff);
      const modEnv2 = t => {
        if (t <= tOff) return modEnvAt(t);
        if (mRelT <= 0) return 0;
        return mAtOff * Math.max(0, 1 - (t - tOff) / mRelT);
      };
      const fcHz = t => {
        const fres = fcBase + modEnvToFc * modEnv2(t);
        if (fres > 13500) return 20000;        // filtro «spento» come il riferimento
        return Math.max(20, Math.min(20000, 8.176 * Math.pow(2, fres / 1200)));
      };

      let flt = null;
      const qGen = (z[9] != null) ? Math.max(0, Math.min(960, z[9])) : 0;
      const qVal = Math.max(0.5, Math.min(20, Math.pow(10, qGen / 200)));   // gen9 assente → Q = 1
      if (modEnvToFc !== 0 && !window.PALCO_AUDIO_LEGGERO) {
        /* filtro modulato: la frequenza segue l'inviluppo, spezzata nei
           suoi punti di giunzione (in Hz, rampe esponenziali) */
        flt = ctx.createBiquadFilter();
        flt.type = 'lowpass';
        flt.Q.value = qVal;
        const punti = [];
        punti.push([t0, fcHz(t0)]);
        if (mA > t0 + 0.0005) punti.push([mA, fcHz(mA)]);
        if (mH > mA + 0.0005) punti.push([mH, fcHz(mH)]);
        if (mD > mH + 0.0005) punti.push([mD, fcHz(mD)]);
        if (tOff > mD + 0.0005) punti.push([tOff, fcHz(tOff)]);
        if (mRelT > 0) punti.push([mRelEnd, fcHz(mRelEnd)]);
        let last = punti[0];
        flt.frequency.setValueAtTime(last[1], last[0]);
        for (let i = 1; i < punti.length; i++) {
          const [tt, hz] = punti[i];
          if (tt <= last[0] + 0.0005) { flt.frequency.setValueAtTime(hz, Math.max(tt, last[0])); last = [tt, hz]; continue; }
          if (Math.abs(hz - last[1]) < 1) flt.frequency.setValueAtTime(hz, tt);
          else flt.frequency.exponentialRampToValueAtTime(hz, tt);
          last = [tt, hz];
        }
        src.connect(flt);
        head = flt;
        nodes.push(flt);
      } else if (fcBase <= 13500 && !window.PALCO_AUDIO_LEGGERO) {
        const hz = 8.176 * Math.pow(2, fcBase / 1200);
        if (hz < 13500) {
          flt = ctx.createBiquadFilter();
          flt.type = 'lowpass';
          flt.frequency.value = Math.max(30, Math.min(18000, hz));
          flt.Q.value = qVal;
          src.connect(flt);
          head = flt;
          nodes.push(flt);
        }
      }

      /* modulazione dell'intonazione (generatore 7): variazione in cent */
      if (modEnvToPitch !== 0 && !window.PALCO_AUDIO_LEGGERO) {   /* v95.19: in TV niente automazioni detune per-voce */
        const centsAt = t => modEnvToPitch * modEnv2(t);
        try {
          src.detune.setValueAtTime(centsAt(t0), t0);
          if (mA > t0 + 0.0005) src.detune.linearRampToValueAtTime(centsAt(mA), mA);
          if (mH > mA + 0.0005) src.detune.setValueAtTime(centsAt(mH), mH);
          if (mD > mH + 0.0005) src.detune.linearRampToValueAtTime(centsAt(mD), mD);
          if (tOff > mD + 0.0005) src.detune.setValueAtTime(centsAt(tOff), tOff);
          if (mRelT > 0) src.detune.linearRampToValueAtTime(centsAt(mRelEnd), mRelEnd);
        } catch (e) { /* noop */ }
      }

      /* --- vibrato (CC1 modulazione) ---
         Il valore del CC1 (0…127) dà la profondità: fino a ±30 cent,
         con LFO a 5,5 Hz. V36 — due correzioni per la melodia:
         (1) la profondità scende da 50 a 30 cent: mezzo semitono di
         oscillazione continua rendeva la linea melodica «ballerina» e
         poco riconoscibile; (2) il vibrato NON parte subito: come nei
         synth veri c'è un attendo di ~0,2 s e la profondità sale in
         ~0,25 s, così le note brevi restano dritte e solo le note tenute
         vibrano. Si somma al detune già usato dall'inviluppo di
         modulazione (in Web Audio i segnali collegati a un AudioParam si
         sommano al valore automatizzato). */
      const mod1 = this._ccAt(ch, n.t, 1);
      const durNota = (n.off != null ? n.off : n.t + 1) - n.t;
      if (mod1 != null && mod1 > 0 && !perc && ch !== 9 && this.mix !== 'soloMelodia' && durNota > 0.5 && !window.PALCO_AUDIO_LEGGERO) {   /* v95.19: niente vibrato per-voce in TV */
        try {
          this._ensureLfo();
          if (this._vibLfo) {
            /* V38 — 15 cent (prima 30) e solo sulle note tenute oltre mezzo
               secondo: un vibrato profondo su ogni nota suona «robotico» */
            const prof = (Math.min(127, mod1) / 127) * 15;    // cent
            const vg = ctx.createGain();
            vg.gain.setValueAtTime(0, when);
            vg.gain.setValueAtTime(0, when + 0.35);
            vg.gain.linearRampToValueAtTime(prof, when + 0.6);
            this._vibLfo.connect(vg);
            vg.connect(src.detune);
            nodes.push(vg);
          }
        } catch (e) { /* noop */ }
      }

      /* --- guadagno con inviluppo, esattamente come il riferimento ---
         livello *amp* (0…1) → dB = 20*log10(amp) ; inviluppo in dB è
         lineare a tratti: attack da -100 dB a 0, decay da 0 a -9.226 nEP
         in decT secondi (passando per il sustain), release -9.226 nEP in
         relT secondi. In lineare: level = amp * exp(rate*n). */
      const dbAmp = 20 * Math.log10(amp);
      const g = ctx.createGain();
      const t1 = t0 + delayT;                // inizio attacco
      const t2 = t1 + atk;                   // fine attacco (0 dB)
      const t3 = t2 + holdT;                 // fine hold
      const t4 = t3 + decT;                  // fine decadimento
      const tRel = Math.max(tOff, t1 + 0.004);        // note-off

      const valAt = db => Math.pow(10, Math.max(-110, db) / 20);
      /* livello (dB sotto il picco) col decadimento SF2/LinuxSampler:
         esponenziale, -9,226 nEP (≈ -80 dB) in «decay» secondi, e si ferma
         al livello di sustain (gen 37, in centesimi di dB). */
      const dbSus = -susCb / 10;
      const dBDecayAt = t => {
        if (decT <= 0) return 0;
        return Math.max(-EXP_DB * Math.min(1, Math.max(0, (t - t3) / decT)), dbSus);
      };
      /* fine del decadimento: quando il livello tocca il sustain */
      const decLen = (decT <= 0) ? 0 : (susCb <= 0 ? decT : Math.min(decT, decT * (susCb / 10) / EXP_DB));
      const tDecEnd = t3 + decLen;
      /* livello (dB sotto il picco) all'istante t */
      const dBAt = t => {
        if (t <= t1) return -100;
        if (t < t2) return -100 + 100 * ((t - t1) / atk);
        if (t < t3) return 0;
        if (t < tDecEnd) return dBDecayAt(t);
        return Math.min(0, dbSus);
      };
      /* rampa esponenziale in dB fra due istanti (a tratti: Web Audio
         interpola in lineare, in dB la retta è più fedele) */
      const rampDb = (tA, dbA, tB, dbB) => {
        if (tB - tA < 0.0005) { g.gain.setValueAtTime(valAt(dbB), tB); return; }
        const N = 4;
        for (let i = 1; i <= N; i++) {
          const f = i / N;
          g.gain.exponentialRampToValueAtTime(valAt(dbA + (dbB - dbA) * f), tA + (tB - tA) * f);
        }
      };

      g.gain.setValueAtTime(valAt(dbAmp - 100), t0);
      if (delayT > 0) g.gain.setValueAtTime(valAt(dbAmp - 100), t1);
      const dbAtRel = dBAt(tRel);
      const dBEnd = dbAtRel - EXP_DB;                   // fine release: -80 dB dal livello
      const tEnd2 = tRel + relT;

      if (window.PALCO_DEBOLE) {
        /* v95.30 device debole: inviluppo ridotto ad attacco+release
           (3 eventi invece di ~10 per voce) — meno lavoro per il thread
           audio e meno allocazioni. Il decay dei campioni registrati
           (pianoforte ecc.) resta nel suono stesso. */
        const picco = Math.max(0.0002, valAt(dbAmp));
        const tAtt = t0 + Math.max(0.004, Math.min(atk, 0.03));
        /* v95.35: decay verso il sustain SF2 (con tetto 35% del picco per
           gli strumenti a sustain pieno): prima il picco restava fino al
           note-off e decine di note sommate clippavano in uscita */
        const sustain = Math.max(0.0001, Math.min(picco * 0.35, valAt(dbAmp + Math.min(0, dbSus))));
        const tDec = Math.min(Math.max(tAtt + 0.01, t3 + Math.min(decLen || 0.25, 1.2)), Math.max(tAtt + 0.01, tRel));
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(picco, tAtt);
        if (tRel > tAtt + 0.01) g.gain.exponentialRampToValueAtTime(sustain, tDec);
        g.gain.setValueAtTime(tRel > tAtt + 0.01 ? sustain : picco, Math.max(tRel, tAtt));
        g.gain.exponentialRampToValueAtTime(0.0001, Math.max(tRel, tAtt) + Math.max(0.05, Math.min(relT, 0.4)));
      } else if (tRel <= t2) {
        /* nota più corta dell'attacco */
        if (tRel > t1 + 0.0005) g.gain.linearRampToValueAtTime(valAt(dbAmp + dbAtRel), tRel);
        else g.gain.setValueAtTime(valAt(dbAmp + dbAtRel), tRel);
        rampDb(tRel, dbAmp + dbAtRel, tEnd2, dbAmp + dBEnd);
      } else {
        /* attacco completo */
        g.gain.linearRampToValueAtTime(valAt(dbAmp), t2);
        if (holdT > 0) g.gain.setValueAtTime(valAt(dbAmp), t3);
        const tDecSeg = Math.min(tDecEnd, tRel);
        if (tDecSeg > t3 + 0.0005) rampDb(t3, dbAmp, tDecSeg, dbAmp + dBDecayAt(tDecSeg));
        if (tDecEnd > t3 + 0.0005 && tRel > tDecEnd + 0.0005) {
          g.gain.setValueAtTime(valAt(dbAmp + Math.min(0, dbSus)), tDecEnd);
        }
        if (tRel > tDecEnd + 0.0005) g.gain.setValueAtTime(valAt(dbAmp + dbAtRel), tRel);
        if (tRel > t2 + 0.0005 && tRel <= tDecEnd + 0.0005) g.gain.setValueAtTime(valAt(dbAmp + dbAtRel), tRel);
        rampDb(tRel, dbAmp + dbAtRel, tEnd2, dbAmp + dBEnd);
      }
      g.gain.setValueAtTime(valAt(dbAmp + dBEnd), tEnd2 + 0.001);
      g.gain.linearRampToValueAtTime(0, tEnd2 + 0.012);

      head.connect(g);

      /* --- pan: generatore 17 (-500…+500 = -50%…+50%) + CC10 --- */
      const pz = (z[17] != null) ? Math.max(-500, Math.min(500, z[17])) / 1000 : 0;  // -0.5…0.5
      const pc = this._ccAt(ch, n.t, 10);
      const pm = (pc == null ? 64 : pc) / 127 - 0.5;          // -0.5…0.5
      const panv = Math.max(-1, Math.min(1, perc ? pz : (pz + pm)));
      let tail = g;
      if (ctx.createStereoPanner && !window.PALCO_AUDIO_LEGGERO) {   /* v95.20: in TV niente nodo pan per-voce */
        const pan = ctx.createStereoPanner();
        pan.pan.value = panv;
        g.connect(pan);
        tail = pan;
        nodes.push(pan);
      }
      tail.connect(this.bus);
      nodes.push(g);

      /* --- riverbero (CC91) e coro (CC93) ---
         Ogni voce manda agli effetti una quantità proporzionale al valore
         che il file MIDI chiede per il suo canale: 0 = asciutto, 127 = al
         massimo. Prima il riverbero aveva un invio fisso (0,16) e il coro
         non esisteva: il suono restava secco e stretto. */
      /* v95.19 — in modalita' leggera (TV) NIENTE invii a riverbero/coro:
         la rete Freeverb resta accesa e consuma il thread audio anche a
         vuoto; sulle TV deboli toglieva voce alla musica (suono asciutto) */
      if (!window.PALCO_AUDIO_LEGGERO) {
        const rev = this._ccAt(ch, n.t, 91);
        const cho = this._ccAt(ch, n.t, 93);
        if ((rev != null && rev > 0) || (cho != null && cho > 0)) this._ensureFx();
        if (rev != null && rev > 0 && this.revIn) {
          try {
            const gRev = ctx.createGain();
            gRev.gain.value = Math.pow(rev / 127, 1.1) * 0.55;
            tail.connect(gRev);
            gRev.connect(this.revIn);
            nodes.push(gRev);
          } catch (e) { /* noop */ }
        }
        if (cho != null && cho > 0 && this.choIn) {
          try {
            const gCho = ctx.createGain();
            gCho.gain.value = Math.pow(cho / 127, 1.2) * 0.85;
            tail.connect(gCho);
            gCho.connect(this.choIn);
            nodes.push(gCho);
          } catch (e) { /* noop */ }
        }
      }

      src.start(t0);
      const stopAt = tEnd2 + 0.06;
      src.stop(stopAt);
      this._addVoice(src, nodes, g, grp, presetKey, when, stopAt, { ch, prog: (prog && prog.prog) || 0, midi: n.midi, vel, isMelodia: ch === this._chMelodia && ch !== 9 });
    }

    /* TSF «endquick»: la voce esce subito, con una micro-dissolvenza per
       non fare uno scatto. Usato dall'ExclusiveClass.
       V36 — il kill è PROGRAMMATO al tempo di avvio della voce nuova
       («quando»): il player schedula le note in anticipo, e spegnere le
       voci future non ancora suonate faceva sparire tutti i colpi tranne
       l'ultimo di ogni finestra di programmazione. Qui la vecchia voce
       finisce esattamente quando la nuova parte, come nel riferimento. */
    _endQuick(v, quando) {
      try {
        const t = Math.max(this.ctx.currentTime, (quando != null) ? quando : 0);
        const g = v.gain;
        if (g && g.gain) {
          g.gain.cancelScheduledValues(t);
          /* release morbido (τ 20 ms, ~120 ms di coda): con τ=4 ms ogni kill
             faceva un piccolo click percettibile come sf fruscio/interferenza */
          g.gain.setTargetAtTime(0.0001, t, 0.02);
        }
        v.src.stop(t + 0.2);
      } catch (e) { /* noop */ }
    }

    _addVoice(src, nodes, gain, group, presetKey, when, stopAt, meta) {
      const v = Object.assign({ src, nodes, gain: gain || null, group: group || 0, presetKey: presetKey || 0, born: (this.ctx && this.ctx.currentTime) || 0 }, meta || {});
      v.startsAt = (when != null) ? when : v.born;
      v.endsAt = (stopAt != null) ? stopAt : Infinity;   /* v95.20: serve alla pulizia anti-perdita in _tickVero */
      /* v95.32 device debole — tetto di polifonia VERO: il conteggio sotto
         guardava solo le voci in partenza immediata, ma le note vengono
         programmate fino a 1,2 s prima: quelle future non venivano mai
         contate e a regime suonavano 60-80 voci insieme (thread audio
         saturo, orologio indietro, tremolio). Qui si contano le voci
         attive nell'istante in cui questa nota parte e si spegne la più
         vecchia finche' non si rientra nel tetto. */
      if (window.PALCO_DEBOLE) {
        const tN = v.startsAt;
        const attivaA = (w, tq) => {
          const stw = (w.startsAt != null) ? w.startsAt : (w.born || 0);
          const enw = (w.endsAt != null) ? w.endsAt : Infinity;
          return stw <= tq && enw >= tq;
        };
        let guard = 0;
        while (guard++ < 10) {
          let cAtt = 0; const attive = [];
          for (let i = 0; i < this._voices.length; i++) {
            const w = this._voices[i];
            if (!attivaA(w, tN)) continue;
            cAtt++; attive.push(w);
          }
          let idx = -1;
          if (cAtt >= 22) {
            const vi = this._scegliVittima(attive, tN, !v.isMelodia);
            if (vi >= 0) idx = this._voices.indexOf(attive[vi]);
          }
          if (cAtt < 22 || idx < 0) break;   /* v95.36: 28->22 voci anti-underrun */
          const vecchia = this._voices.splice(idx, 1)[0];
          try {
            vecchia.src.onended = null;
            /* v95.36: voice stealing ancorato a max(now, startsAt).
               Una voce FUTURA va spenta subito e in silenzio (prima il
               fade ancorato a now la faceva suonare 90ms o la tagliava
               con click); una già in suono sfuma da ora. */
            const tNow = (this.ctx && this.ctx.currentTime) || 0;
            const tStart = (vecchia.startsAt != null) ? vecchia.startsAt : tNow;
            if (vecchia.gain && vecchia.gain.gain) {
              vecchia.gain.gain.cancelScheduledValues(tNow);
              if (tStart > tNow + 0.02) {
                vecchia.gain.gain.setValueAtTime(0.0001, tNow);
              } else {
                vecchia.gain.gain.setValueAtTime(vecchia.gain.gain.value || 0.001, tNow);
                vecchia.gain.gain.exponentialRampToValueAtTime(0.001, tNow + 0.08);
              }
            }
            vecchia.src.stop(tStart > tNow + 0.02 ? tNow + 0.01 : tNow + 0.09);
          } catch (e) { /* noop */ }
          setTimeout(() => { for (const nd of vecchia.nodes) { try { nd.disconnect(); } catch (e) { /* noop */ } } }, 150);
        }
      }
      /* CAP polifonia (v79): su TV/hardware debole troppe note simultanee
         = scatti continui. In modalità leggera si spegne la voce più vecchia.
         v95.7 — il cap conta solo le voci che suonano ORA (o partono entro
         100 ms): le note già schedulate nel futuro (lookahead 3 s) NON vanno
         uccise prima ancora di sentirsene l'attacco — con la finestra lunga
         il cap le falciava e la musica «spariva» a tratti. */
      const maxV = window.PALCO_DEBOLE ? 22 : (window.PALCO_AUDIO_LEGGERO ? 96 : 80);   /* v95.36 */   /* v95.30: device debole, tetto voci 40 (misurate 91-105 registrate) */   /* v95.24: device debole, tetto voci più basso anti-gracchio */   /* v95.20: in TV le voci costano meno (niente FX/pan), cap piu' largo contro i buchi nei ritornelli */   // v93 — 64 strozzava gli arrangiamenti pieni ("la musica sparisce")
      const ora = v.born;
      let attive = 0;
      for (const w of this._voices) {
        const st = (w.startsAt != null) ? w.startsAt : (w.born || 0);
        if (st <= ora + 0.1) attive++;
      }
      while (attive >= maxV) {
        /* v93 — si spegne la voce più vecchia, MA non una appena partita
           (<120 ms): i tagli sugli attacchi facevano "saltare" la melodia */
        const cand = this._voices.filter(w => {
          const st = (w.startsAt != null) ? w.startsAt : (w.born || 0);
          if (st > ora + 0.1) return false;
          /* attacchi protetti, salvo che a entrare sia la melodia e la
             vittima non sia melodia: la linea cantata vince sempre */
          if ((ora - Math.max(w.born || 0, st)) <= 0.12 && !(v.isMelodia && !w.isMelodia)) return false;
          return true;
        });
        const vi = this._scegliVittima(cand, ora, !v.isMelodia);
        let idx = vi >= 0 ? this._voices.indexOf(cand[vi]) : -1;
        if (idx < 0) break;                             // tutte appena nate: non tagliare gli attacchi
        const vecchia = this._voices.splice(idx, 1)[0];
        attive--;
        /* fade breve prima di spegnere: stop secco = click odiosi (v80) */
        try {
          vecchia.src.onended = null;
          if (vecchia.gain && vecchia.gain.gain) {
            const tA = (this.ctx && this.ctx.currentTime) || 0;
            vecchia.gain.gain.cancelScheduledValues(tA);
            vecchia.gain.gain.setValueAtTime(vecchia.gain.gain.value || 0.001, tA);
            vecchia.gain.gain.exponentialRampToValueAtTime(0.001, tA + 0.08);
          }
          vecchia.src.stop(((this.ctx && this.ctx.currentTime) || 0) + 0.09);
        } catch (e) { /* noop */ }
        setTimeout(() => { for (const nd of vecchia.nodes) { try { nd.disconnect(); } catch (e) { /* noop */ } } }, 150);
      }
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
          /* v43 — micro-fade prima dello stop: stop secco = click */
          if (v.gain && v.gain.gain) {
            try { v.gain.gain.cancelScheduledValues(now); v.gain.gain.setTargetAtTime(0.0001, now, 0.01); } catch (e) {}
          }
          v.src.stop(now + 0.05);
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
      /* (un OfflineAudioContext parte da solo con startRendering: resume()
         lì non risolve mai) */
      if (this.ctx.state && this.ctx.state !== 'running' && typeof this.ctx.startRendering !== 'function') {
        /* v95.19 — su TV senza gesto la resume() puo' restare appesa:
           non blocchiamo la partenza. Se arriva il gesto si sblocca da
           sola e le note gia' schedulate (tempi congelati) partono li'. */
        try { await Promise.race([this.ctx.resume(), new Promise(r => setTimeout(r, 800))]); } catch (e) { /* noop */ }
      }
      this._t0 = this.ctx.currentTime + 0.06;
      this.startedAt = this._t0;
      this.offset = Math.max(0, offset);
      this.playing = true;
      this._schedIdx = 0;
      /* salta le note già finite prima di offset */
      while (this._schedIdx < this.notes.length &&
             this.notes[this._schedIdx].t + this.notes[this._schedIdx].dur < this.offset) this._schedIdx++;
      try { this._tick(); } catch (e) { console.warn('scheduler:', e && e.message); }
      this._armEndTimer();
    }

    /* fine brano «a orologio audio»: se il contesto e' sospeso (TV in
       attesa di un tocco) il conto alla vera NON deve far finire il
       brano nel silenzio (v95.19) */
    _armEndTimer() {
      if (this._timer) clearTimeout(this._timer);
      this._timer = null;
      if (!(this.duration > 0)) { this.playing = false; return; }
      const check = () => {
        this._timer = null;
        if (!this.playing) return;
        if (this.ctx.state && this.ctx.state !== 'running' && typeof this.ctx.startRendering !== 'function') { this._timer = setTimeout(check, 400); return; }
        const remain = (this.duration - this.currentTime()) / (this.rate || 1);
        if (remain > 0.3) { this._timer = setTimeout(check, Math.min(1000, Math.max(50, remain * 1000))); return; }
        this.playing = false;
        this._stopVoices();
        this.offset = this.duration;
        if (this.onend) this.onend();
      };
      const first = Math.max(50, ((this.duration - this.offset) / (this.rate || 1)) * 1000 + 250);
      this._timer = setTimeout(check, first);
    }

    _tick() {
      if (!this.playing) return;
      let subito = false;
      try { subito = !!this._tickVero(); } catch (e) { console.warn('scheduler:', e && e.message); }
      /* la catena di scheduling non deve morire mai (v95.16): anche se un tick
         esplode, il successivo viene riprogrammato finche' ci sono note.
         v95.19 — in TV, se un lotto e' rimasto indietro, il giro dopo
         arriva dopo 25 ms invece di 120: recuperiamo senza bloccare. */
      if (this.playing && this.notes && this._schedIdx < this.notes.length) {
        this._timeout = setTimeout(() => this._tick(), subito ? 25 : (window.PALCO_DEBOLE ? 60 : 120));   /* v95.35 */
      }
    }

    _tickVero() {
      const now = this.ctx.currentTime;
      /* v95.7 — finestra più larga (3s invece di 1.5s): le note vengono
         schedulate in WebAudio con largo anticipo, quindi anche se il main
         thread resta bloccato per qualche secondo (GC, caricamenti, telefono
         lento…) la musica NON si interrompe: il tick successivo arriva tardi
         ma l'audio era già programmato. */
      const leggera = !!window.PALCO_AUDIO_LEGGERO;
      /* v95.20 — in TV finestra corta (1s invece di 3s): con 3s i ritornelli
         densi tenevano in volo 300+ voci e il thread audio della TV si
         saturava (tentennamento, poi silenzio). Il tick resta a 120ms con
         recupero a 25ms a lotti, quindi 1s di anticipo basta e avanza. */
      const finestra = now + (window.PALCO_DEBOLE ? 0.8 : (leggera ? 1.0 : 3.0));   /* v95.36: 1,2->0,8s in debole, meno voci future in volo */
      /* v95.19 — in TV niente piu' pausa secca a 240 voci (creava buchi di
         silenzio sui brani densi): si schedula a LOTTI di 80 note e si
         torna subito al giro dopo, cosi' il thread principale non resta
         bloccato a schedulare tre secondi tutti insieme. */
      if (leggera && this._voices.length > 240) {
        /* v95.20 — pulizia anti-perdita: se qualche onended non e' arrivato,
           le voci gia' finite da oltre mezzo secondo escono dalla lista
           (mai piu' schedulazione bloccata dalle voci fantasma) */
        const soglia = now - 0.5;
        let w = 0;
        for (let r = 0; r < this._voices.length; r++) {
          const v = this._voices[r];
          if (v.endsAt != null && v.endsAt < soglia) {
            try { v.src.onended = null; v.src.disconnect(); } catch (e) { /* noop */ }
            for (const nd of v.nodes) { try { nd.disconnect(); } catch (e) { /* noop */ } }
          } else this._voices[w++] = v;
        }
        this._voices.length = w;
      }
      if (leggera && this._voices.length > 900) return false;
      let budget = window.PALCO_DEBOLE ? 24 : (leggera ? 80 : Infinity);   /* v95.30: device debole, lotti da 10 note per tick */
      while (this._schedIdx < this.notes.length) {
        const n = this.notes[this._schedIdx];
        const when = this._t0 + (n.t - this.offset) / this.rate;
        if (when > finestra) break;
        if (n.t + n.dur >= this.offset) {
          const dur = Math.max(0.03, (n.t + n.dur - Math.max(n.t, this.offset)) / this.rate);
          /* v95.7 — anti-burst: dopo uno stallo le note finite da tempo non
             si ammassano più tutte insieme ("la musica si sente per un attimo
             ogni tot secondi"). Una nota è persa solo se già FINITA da più di
             50ms; le note lunghe iniziate durante lo stallo partono da ora,
             troncate; le note appena passate (<120ms) restano allineate. */
          const fine = when + dur;
          if (fine < now - (leggera ? 0.6 : 0.05)) { this._schedIdx++; continue; }
          const w = Math.max(when, now + 0.005);
          const dw = Math.max(0.03, fine - w);
          try {
            this._scheduleNote(n, w, dw);
          } catch (e) { console.warn('nota saltata:', e && e.message, n.midi); }
        }
        this._schedIdx++;
        if (--budget <= 0) {
          if (this._schedIdx < this.notes.length) {
            const nn = this.notes[this._schedIdx];
            return (this._t0 + (nn.t - this.offset) / this.rate) <= finestra;
          }
          return false;
        }
      }
      return false;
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

    /* ------- campanelli del banco GM (metronomo, guida, conto) ------- */
    _bellGain() {
      if (!this._bg) {
        this._bg = this.ctx.createGain();
        this._bg.gain.value = 1;
        this._bg.connect(this.bus);
      }
      return this._bg;
    }
    _bellBuf(midi) {
      const key = midi + '|' + this._sfUrl;
      if (this._bellCache && this._bellCache.has(key)) return this._bellCache.get(key);
      try {
        const prog = { bank: 0, prog: 113 };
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
          for (let i = 0; i < n; i++) d[i] = src[i];
          out = o;
          break;
        }
        if (!out) return null;
        if (!this._bellCache) this._bellCache = new Map();
        this._bellCache.set(key, out);
        if (this._bellCache.size > 8) this._bellCache.clear();
        return out;
      } catch (e) { return null; }
    }
    bell(midi, when, dur, vol) {
      if (!this.ready) return false;
      const t = Math.max(when, this.ctx.currentTime + 0.01);
      const buf = this._bellBuf(midi);
      if (!buf) return false;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const g = this.ctx.createGain();
      const peak = Math.max(0.0005, (vol == null ? 0.5 : vol) * 0.6);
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
