/* ============================================================
 * PALCO — generatore di QR Code (modalità byte, correzione M)
 * Nessuna dipendenza: disegna l'URL di invito su un <canvas>.
 * ============================================================ */
(function (root) {
  'use strict';

  const MODE_8BIT = 1 << 2;
  const EC_OFFSET = 1;            // livello M nella tabella dei blocchi RS
  const EC_INFO = 0;               // livello M nel formato informativo
  const PAD0 = 0xEC, PAD1 = 0x11;
  const G15 = (1 << 10) | (1 << 8) | (1 << 5) | (1 << 4) | (1 << 2) | (1 << 1) | 1;
  const G18 = (1 << 12) | (1 << 11) | (1 << 10) | (1 << 9) | (1 << 8) | (1 << 5) | (1 << 2) | 1;
  const G15_MASK = (1 << 14) | (1 << 12) | (1 << 10) | (1 << 4) | (1 << 1);

  /* ---------- campo di Galois GF(256) ---------- */
  const EXP_TABLE = new Uint8Array(256);
  const LOG_TABLE = new Uint8Array(256);
  for (let i = 0; i < 8; i++) EXP_TABLE[i] = 1 << i;
  for (let i = 8; i < 256; i++) EXP_TABLE[i] = EXP_TABLE[i - 4] ^ EXP_TABLE[i - 5] ^ EXP_TABLE[i - 6] ^ EXP_TABLE[i - 8];
  for (let i = 0; i < 255; i++) LOG_TABLE[EXP_TABLE[i]] = i;
  function glog(n) { if (n < 1) throw new Error('glog(' + n + ')'); return LOG_TABLE[n]; }
  function gexp(n) { n %= 255; if (n < 0) n += 255; return EXP_TABLE[n]; }

  function polyMul(a, b) {
    const out = new Array(a.length + b.length - 1).fill(0);
    for (let i = 0; i < a.length; i++) {
      const ai = a[i]; if (!ai) continue;
      for (let j = 0; j < b.length; j++) {
        const bj = b[j]; if (!bj) continue;
        out[i + j] ^= gexp(glog(ai) + glog(bj));
      }
    }
    return out;
  }

  function polyMod(self, other) {
    let num = self.slice();
    if (num.length < other.length) return num;
    while (num.length >= other.length && num.length) {
      const ratio = glog(num[0]) - glog(other[0]);
      for (let i = 0; i < other.length; i++) num[i] ^= gexp(glog(other[i]) + ratio);
      let k = 0;
      while (k < num.length && num[k] === 0) k++;
      num = k ? num.slice(k) : [];
    }
    return num;
  }

  /* ---------- buffer di bit ---------- */
  function BitBuffer() { this.buffer = []; this.length = 0; }
  BitBuffer.prototype.put = function (num, length) {
    for (let i = 0; i < length; i++) this.putBit(((num >> (length - i - 1)) & 1) === 1);
  };
  BitBuffer.prototype.putBit = function (bit) {
    const bi = this.length >> 3;
    if (this.buffer.length <= bi) this.buffer.push(0);
    if (bit) this.buffer[bi] |= 0x80 >> (this.length & 7);
    this.length++;
  };

  /* ---------- blocchi Reed–Solomon ---------- */
  function rsBlocks(version) {
    const t = RS_BLOCK_TABLE[(version - 1) * 4 + EC_OFFSET];
    const blocks = [];
    for (let i = 0; i < t.length; i += 3) {
      const count = t[i], total = t[i + 1], data = t[i + 2];
      for (let j = 0; j < count; j++) blocks.push({ total: total, data: data });
    }
    return blocks;
  }

  function maskFunc(p) {
    switch (p) {
      case 0: return function (i, j) { return (i + j) % 2 === 0; };
      case 1: return function (i, j) { return i % 2 === 0; };
      case 2: return function (i, j) { return j % 3 === 0; };
      case 3: return function (i, j) { return (i + j) % 3 === 0; };
      case 4: return function (i, j) { return (((i / 2) | 0) + ((j / 3) | 0)) % 2 === 0; };
      case 5: return function (i, j) { return (i * j) % 2 + (i * j) % 3 === 0; };
      case 6: return function (i, j) { return ((i * j) % 2 + (i * j) % 3) % 2 === 0; };
      case 7: return function (i, j) { return ((i * j) % 3 + (i + j) % 2) % 2 === 0; };
    }
    throw new Error('mask ' + p);
  }

  /* ---------- BCH ---------- */
  function bchDigit(d) { let n = 0; while (d) { n++; d >>= 1; } return n; }
  function bchTypeInfo(data) {
    let d = data << 10;
    while (bchDigit(d) - bchDigit(G15) >= 0) d ^= G15 << (bchDigit(d) - bchDigit(G15));
    return ((data << 10) | d) ^ G15_MASK;
  }
  function bchTypeNumber(data) {
    let d = data << 12;
    while (bchDigit(d) - bchDigit(G18) >= 0) d ^= G18 << (bchDigit(d) - bchDigit(G18));
    return (data << 12) | d;
  }

  function modeBits8(version) { return version < 10 ? 8 : 16; }

  function bisectLeft(a, x, lo) {
    let hi = a.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (a[mid] < x) lo = mid + 1; else hi = mid; }
    return lo;
  }

  /* ---------- correzione ---------- */
  function createBytes(buffer, blocks) {
    let offset = 0, maxDc = 0, maxEc = 0;
    const dcdata = [], ecdata = [];
    for (const blk of blocks) {
      const dcCount = blk.data, ecCount = blk.total - blk.data;
      maxDc = Math.max(maxDc, dcCount);
      maxEc = Math.max(maxEc, ecCount);
      const currentDc = [];
      for (let i = 0; i < dcCount; i++) currentDc.push(0xFF & buffer.buffer[i + offset]);
      offset += dcCount;

      let rsPoly = [1];
      for (let i = 0; i < ecCount; i++) rsPoly = polyMul(rsPoly, [1, gexp(i)]);

      const raw = currentDc.concat(new Array(ecCount).fill(0));
      const mod = polyMod(raw, rsPoly);
      const currentEc = [];
      const modOffset = mod.length - ecCount;
      for (let i = 0; i < ecCount; i++) {
        const mi = i + modOffset;
        currentEc.push(mi >= 0 ? mod[mi] : 0);
      }
      dcdata.push(currentDc);
      ecdata.push(currentEc);
    }
    const data = [];
    for (let i = 0; i < maxDc; i++) for (const dc of dcdata) if (i < dc.length) data.push(dc[i]);
    for (let i = 0; i < maxEc; i++) for (const ec of ecdata) if (i < ec.length) data.push(ec[i]);
    return data;
  }

  function createData(version, bytes) {
    const buffer = new BitBuffer();
    buffer.put(MODE_8BIT, 4);
    buffer.put(bytes.length, modeBits8(version));
    for (const c of bytes) buffer.put(c, 8);

    const blocks = rsBlocks(version);
    const bitLimit = blocks.reduce((s, b) => s + b.data * 8, 0);
    if (buffer.length > bitLimit) return null;
    for (let i = 0; i < Math.min(bitLimit - buffer.length, 4); i++) buffer.putBit(false);
    const delimit = buffer.length % 8;
    if (delimit) for (let i = 0; i < 8 - delimit; i++) buffer.putBit(false);
    const fill = (bitLimit - buffer.length) >> 3;
    for (let i = 0; i < fill; i++) buffer.put(i % 2 === 0 ? PAD0 : PAD1, 8);
    return createBytes(buffer, blocks);
  }

  /* ---------- penalità della maschera ---------- */
  function lostPoint(modules) {
    const n = modules.length;
    let lp = 0;
    const container = new Array(n + 1).fill(0);
    for (let row = 0; row < n; row++) {
      const r = modules[row];
      let prev = r[0], len = 0;
      for (let col = 0; col < n; col++) {
        if (r[col] === prev) len++;
        else { if (len >= 5) container[len]++; len = 1; prev = r[col]; }
      }
      if (len >= 5) container[len]++;
    }
    for (let col = 0; col < n; col++) {
      let prev = modules[0][col], len = 0;
      for (let row = 0; row < n; row++) {
        if (modules[row][col] === prev) len++;
        else { if (len >= 5) container[len]++; len = 1; prev = modules[row][col]; }
      }
      if (len >= 5) container[len]++;
    }
    for (let l = 5; l <= n; l++) lp += container[l] * (l - 2);

    for (let row = 0; row < n - 1; row++) {
      const a = modules[row], b = modules[row + 1];
      let col = 0;
      while (col < n - 1) {
        const tr = a[col + 1];
        if (tr !== b[col + 1]) { col += 2; continue; }
        if (tr !== a[col]) { col++; continue; }
        if (tr !== b[col]) { col++; continue; }
        lp += 3; col++;
      }
    }

    const patRow = function (r, col) {
      return !r[col + 1] && r[col + 4] && !r[col + 5] && r[col + 6] && !r[col + 9] &&
        ((r[col] && r[col + 2] && r[col + 3] && !r[col + 7] && !r[col + 8] && !r[col + 10]) ||
         (!r[col] && !r[col + 2] && !r[col + 3] && r[col + 7] && r[col + 8] && r[col + 10]));
    };
    for (let row = 0; row < n; row++) {
      const r = modules[row];
      let col = 0;
      while (col < n - 10) {
        if (patRow(r, col)) lp += 40;
        col += r[col + 10] ? 2 : 1;
      }
    }
    for (let col = 0; col < n; col++) {
      let row = 0;
      while (row < n - 10) {
        const c = function (k) { return modules[k][col]; };
        if (!c(row + 1) && c(row + 4) && !c(row + 5) && c(row + 6) && !c(row + 9) &&
            ((c(row) && c(row + 2) && c(row + 3) && !c(row + 7) && !c(row + 8) && !c(row + 10)) ||
             (!c(row) && !c(row + 2) && !c(row + 3) && c(row + 7) && c(row + 8) && c(row + 10)))) lp += 40;
        row += c(row + 10) ? 2 : 1;
      }
    }

    let dark = 0;
    for (let row = 0; row < n; row++) for (let col = 0; col < n; col++) if (modules[row][col]) dark++;
    const pct = dark / (n * n);
    lp += Math.floor(Math.abs(pct * 100 - 50) / 5) * 10;
    return lp;
  }

  /* ---------- costruzione della matrice ---------- */
  function makeImpl(version, bytes, test, maskPattern) {
    const count = version * 4 + 17;
    const modules = [];
    for (let i = 0; i < count; i++) modules.push(new Array(count).fill(null));

    const probe = function (row0, col0) {
      for (let r = -1; r <= 7; r++) {
        if (row0 + r < 0 || count <= row0 + r) continue;
        for (let c = -1; c <= 7; c++) {
          if (col0 + c < 0 || count <= col0 + c) continue;
          const on = (r >= 0 && r <= 6 && (c === 0 || c === 6)) ||
                     (c >= 0 && c <= 6 && (r === 0 || r === 6)) ||
                     (r >= 2 && r <= 4 && c >= 2 && c <= 4);
          modules[row0 + r][col0 + c] = on;
        }
      }
    };
    probe(0, 0); probe(count - 7, 0); probe(0, count - 7);

    const pos = PATTERN_POSITION_TABLE[version - 1];
    for (let i = 0; i < pos.length; i++) {
      for (let j = 0; j < pos.length; j++) {
        const row = pos[i], col = pos[j];
        if (modules[row][col] !== null) continue;
        for (let r = -2; r <= 2; r++) for (let c = -2; c <= 2; c++) {
          const on = r === -2 || r === 2 || c === -2 || c === 2 || (r === 0 && c === 0);
          modules[row + r][col + c] = on;
        }
      }
    }

    for (let r = 8; r < count - 8; r++) if (modules[r][6] === null) modules[r][6] = r % 2 === 0;
    for (let c = 8; c < count - 8; c++) if (modules[6][c] === null) modules[6][c] = c % 2 === 0;

    const data = (EC_INFO << 3) | maskPattern;
    const bits = bchTypeInfo(data);
    for (let i = 0; i < 15; i++) {
      const mod = !test && ((bits >> i) & 1) === 1;
      if (i < 6) modules[i][8] = mod;
      else if (i < 8) modules[i + 1][8] = mod;
      else modules[count - 15 + i][8] = mod;
    }
    for (let i = 0; i < 15; i++) {
      const mod = !test && ((bits >> i) & 1) === 1;
      if (i < 8) modules[8][count - i - 1] = mod;
      else if (i < 9) modules[8][15 - i] = mod;
      else modules[8][15 - i - 1] = mod;
    }
    modules[count - 8][8] = !test;

    if (version >= 7) {
      const tb = bchTypeNumber(version);
      for (let i = 0; i < 18; i++) {
        const mod = !test && ((tb >> i) & 1) === 1;
        modules[(i / 3) | 0][i % 3 + count - 8 - 3] = mod;
      }
      for (let i = 0; i < 18; i++) {
        const mod = !test && ((tb >> i) & 1) === 1;
        modules[i % 3 + count - 8 - 3][(i / 3) | 0] = mod;
      }
    }

    /* dati */
    const cache = createData(version, bytes);
    if (!cache) return null;
    const mf = maskFunc(maskPattern);
    let inc = -1, row = count - 1, bitIndex = 7, byteIndex = 0;
    for (let col0 = count - 1; col0 > 0; col0 -= 2) {
      let col = col0;
      if (col <= 6) col -= 1;
      for (;;) {
        for (let k = 0; k < 2; k++) {
          const c = col - k;
          if (modules[row][c] === null) {
            let dark = false;
            if (byteIndex < cache.length) dark = ((cache[byteIndex] >> bitIndex) & 1) === 1;
            if (mf(row, c)) dark = !dark;
            modules[row][c] = dark;
            bitIndex--;
            if (bitIndex === -1) { byteIndex++; bitIndex = 7; }
          }
        }
        row += inc;
        if (row < 0 || row >= count) { row -= inc; inc = -inc; break; }
      }
    }
    return modules;
  }

  function encode(text, forceMask) {
    const bytes = new TextEncoder().encode(String(text));
    let start = 1, version = 1;
    for (;;) {
      const ms = modeBits8(start);
      const needed = 4 + ms + 8 * bytes.length;
      version = bisectLeft(BIT_LIMIT_TABLE[EC_OFFSET], needed, start);
      if (version >= 41) return null;
      if (modeBits8(start) === modeBits8(version)) break;
      start = version;
    }
    let best = null, bestLp = Infinity;
    if (typeof forceMask === 'number') {
      best = forceMask;
    } else {
      for (let i = 0; i < 8; i++) {
        const m = makeImpl(version, bytes, true, i);
        if (!m) return null;
        const lp = lostPoint(m);
        if (lp < bestLp) { bestLp = lp; best = i; }
      }
    }
    const modules = makeImpl(version, bytes, false, best);
    if (!modules) return null;
    return { size: modules.length, modules: modules, version: version };
  }

  /* Disegna su canvas: quiet zone di 4 moduli. */
  function draw(ctx, code, x, y, size, dark, light) {
    if (!code) return;
    const n = code.size, q = 4, tot = n + q * 2;
    const cell = size / tot;
    ctx.fillStyle = light || '#FFFFFF';
    ctx.fillRect(x, y, size, size);
    ctx.fillStyle = dark || '#050811';
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (code.modules[r][c]) ctx.fillRect(x + (c + q) * cell, y + (r + q) * cell, cell + 0.5, cell + 0.5);
      }
    }
  }

  const QR = { encode: encode, draw: draw, _createData: createData };
  if (typeof module !== 'undefined' && module.exports) module.exports = QR;
  root.QRCode = QR;
})(typeof window !== 'undefined' ? window : globalThis);
const RS_BLOCK_TABLE = [[1,26,19],[1,26,16],[1,26,13],[1,26,9],[1,44,34],[1,44,28],[1,44,22],[1,44,16],[1,70,55],[1,70,44],[2,35,17],[2,35,13],[1,100,80],[2,50,32],[2,50,24],[4,25,9],[1,134,108],[2,67,43],[2,33,15,2,34,16],[2,33,11,2,34,12],[2,86,68],[4,43,27],[4,43,19],[4,43,15],[2,98,78],[4,49,31],[2,32,14,4,33,15],[4,39,13,1,40,14],[2,121,97],[2,60,38,2,61,39],[4,40,18,2,41,19],[4,40,14,2,41,15],[2,146,116],[3,58,36,2,59,37],[4,36,16,4,37,17],[4,36,12,4,37,13],[2,86,68,2,87,69],[4,69,43,1,70,44],[6,43,19,2,44,20],[6,43,15,2,44,16],[4,101,81],[1,80,50,4,81,51],[4,50,22,4,51,23],[3,36,12,8,37,13],[2,116,92,2,117,93],[6,58,36,2,59,37],[4,46,20,6,47,21],[7,42,14,4,43,15],[4,133,107],[8,59,37,1,60,38],[8,44,20,4,45,21],[12,33,11,4,34,12],[3,145,115,1,146,116],[4,64,40,5,65,41],[11,36,16,5,37,17],[11,36,12,5,37,13],[5,109,87,1,110,88],[5,65,41,5,66,42],[5,54,24,7,55,25],[11,36,12,7,37,13],[5,122,98,1,123,99],[7,73,45,3,74,46],[15,43,19,2,44,20],[3,45,15,13,46,16],[1,135,107,5,136,108],[10,74,46,1,75,47],[1,50,22,15,51,23],[2,42,14,17,43,15],[5,150,120,1,151,121],[9,69,43,4,70,44],[17,50,22,1,51,23],[2,42,14,19,43,15],[3,141,113,4,142,114],[3,70,44,11,71,45],[17,47,21,4,48,22],[9,39,13,16,40,14],[3,135,107,5,136,108],[3,67,41,13,68,42],[15,54,24,5,55,25],[15,43,15,10,44,16],[4,144,116,4,145,117],[17,68,42],[17,50,22,6,51,23],[19,46,16,6,47,17],[2,139,111,7,140,112],[17,74,46],[7,54,24,16,55,25],[34,37,13],[4,151,121,5,152,122],[4,75,47,14,76,48],[11,54,24,14,55,25],[16,45,15,14,46,16],[6,147,117,4,148,118],[6,73,45,14,74,46],[11,54,24,16,55,25],[30,46,16,2,47,17],[8,132,106,4,133,107],[8,75,47,13,76,48],[7,54,24,22,55,25],[22,45,15,13,46,16],[10,142,114,2,143,115],[19,74,46,4,75,47],[28,50,22,6,51,23],[33,46,16,4,47,17],[8,152,122,4,153,123],[22,73,45,3,74,46],[8,53,23,26,54,24],[12,45,15,28,46,16],[3,147,117,10,148,118],[3,73,45,23,74,46],[4,54,24,31,55,25],[11,45,15,31,46,16],[7,146,116,7,147,117],[21,73,45,7,74,46],[1,53,23,37,54,24],[19,45,15,26,46,16],[5,145,115,10,146,116],[19,75,47,10,76,48],[15,54,24,25,55,25],[23,45,15,25,46,16],[13,145,115,3,146,116],[2,74,46,29,75,47],[42,54,24,1,55,25],[23,45,15,28,46,16],[17,145,115],[10,74,46,23,75,47],[10,54,24,35,55,25],[19,45,15,35,46,16],[17,145,115,1,146,116],[14,74,46,21,75,47],[29,54,24,19,55,25],[11,45,15,46,46,16],[13,145,115,6,146,116],[14,74,46,23,75,47],[44,54,24,7,55,25],[59,46,16,1,47,17],[12,151,121,7,152,122],[12,75,47,26,76,48],[39,54,24,14,55,25],[22,45,15,41,46,16],[6,151,121,14,152,122],[6,75,47,34,76,48],[46,54,24,10,55,25],[2,45,15,64,46,16],[17,152,122,4,153,123],[29,74,46,14,75,47],[49,54,24,10,55,25],[24,45,15,46,46,16],[4,152,122,18,153,123],[13,74,46,32,75,47],[48,54,24,14,55,25],[42,45,15,32,46,16],[20,147,117,4,148,118],[40,75,47,7,76,48],[43,54,24,22,55,25],[10,45,15,67,46,16],[19,148,118,6,149,119],[18,75,47,31,76,48],[34,54,24,34,55,25],[20,45,15,61,46,16]];
const PATTERN_POSITION_TABLE = [[],[6,18],[6,22],[6,26],[6,30],[6,34],[6,22,38],[6,24,42],[6,26,46],[6,28,50],[6,30,54],[6,32,58],[6,34,62],[6,26,46,66],[6,26,48,70],[6,26,50,74],[6,30,54,78],[6,30,56,82],[6,30,58,86],[6,34,62,90],[6,28,50,72,94],[6,26,50,74,98],[6,30,54,78,102],[6,28,54,80,106],[6,32,58,84,110],[6,30,58,86,114],[6,34,62,90,118],[6,26,50,74,98,122],[6,30,54,78,102,126],[6,26,52,78,104,130],[6,30,56,82,108,134],[6,34,60,86,112,138],[6,30,58,86,114,142],[6,34,62,90,118,146],[6,30,54,78,102,126,150],[6,24,50,76,102,128,154],[6,28,54,80,106,132,158],[6,32,58,84,110,136,162],[6,26,54,82,110,138,166],[6,30,58,86,114,142,170]];
const BIT_LIMIT_TABLE = [[0,152,272,440,640,864,1088,1248,1552,1856,2192,2592,2960,3424,3688,4184,4712,5176,5768,6360,6888,7456,8048,8752,9392,10208,10960,11744,12248,13048,13880,14744,15640,16568,17528,18448,19472,20528,21616,22496,23648],[0,128,224,352,512,688,864,992,1232,1456,1728,2032,2320,2672,2920,3320,3624,4056,4504,5016,5352,5712,6256,6880,7312,8000,8496,9024,9544,10136,10984,11640,12328,13048,13800,14496,15312,15936,16816,17728,18672],[0,104,176,272,384,496,608,704,880,1056,1232,1440,1648,1952,2088,2360,2600,2936,3176,3560,3880,4096,4544,4912,5312,5744,6032,6464,6968,7288,7880,8264,8920,9368,9848,10288,10832,11408,12016,12656,13328],[0,72,128,208,288,368,480,528,688,800,976,1120,1264,1440,1576,1784,2024,2264,2504,2728,3080,3248,3536,3712,4112,4304,4768,5024,5288,5608,5960,6344,6760,7208,7688,7888,8432,8768,9136,9776,10208]];
