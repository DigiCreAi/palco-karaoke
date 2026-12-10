/* ============================================================
 * PALCO — Decodificatore CD+G (CD Graphics karaoke)
 * Formato: pacchetti da 24 byte (300 pacchetti/secondo).
 *   byte 0 = comando (9 = CD+G), byte 1 = istruzione,
 *   byte 2-3 = parità Q, byte 4-19 = dati, byte 20-23 = parità P.
 * Riferimento: "CD+G Revealed" (jbum.com) e specifica CD+G.
 * Nessuna dipendenza esterna.
 * ============================================================ */
'use strict';

const CDG = (() => {

  const W = 294, H = 216;                 // area visibile
  const FPS = 300;                         // pacchetti al secondo

  // Palette iniziale (colori base CD+G)
  let PAL = [
    [0x00, 0x00, 0x00], [0x00, 0x00, 0xAA], [0x00, 0xAA, 0x00], [0x00, 0xAA, 0xAA],
    [0xAA, 0x00, 0x00], [0xAA, 0x00, 0xAA], [0xAA, 0x55, 0x00], [0xAA, 0xAA, 0xAA],
    [0x55, 0x55, 0x55], [0x55, 0x55, 0xFF], [0x55, 0xFF, 0x55], [0x55, 0xFF, 0xFF],
    [0xFF, 0x55, 0x55], [0xFF, 0x55, 0xFF], [0xFF, 0xFF, 0x55], [0xFF, 0xFF, 0xFF],
  ];
  const PAL_DEFAULT = PAL.map(c => c.slice());

  function newDecoder() {
    return {
      screen: new Uint8Array(W * H),
      border: 0,
      presetColor: 0,
      transparentColor: -1,
      canvas: null, ctx: null, image: null,
      packets: [],          // pacchetti da 24 byte
      last: -1,             // ultimo pacchetto eseguito
      fps: FPS,
    };
  }

  /* Estrae i pacchetti CD+G da un file .cdg/.bin */
  function parsePackets(bytes) {
    const u8 = new Uint8Array(bytes);
    const out = [];
    if (u8.length % 24 === 0) {
      for (let i = 0; i + 24 <= u8.length; i += 24) out.push(u8.slice(i, i + 24));
      return out;
    }
    // formato "subchannel": 96 byte per blocco, 24 byte utili (6 bit R..W)
    const raw = [];
    for (let i = 0; i + 96 <= u8.length; i += 96) {
      for (let j = 0; j < 96; j += 4) raw.push(u8[i + j + 3] & 0x3F);
    }
    for (let i = 0; i + 24 <= raw.length; i += 24) {
      const p = new Uint8Array(24);
      for (let k = 0; k < 24; k++) p[k] = raw[i + k];
      out.push(p);
    }
    return out;
  }

  function setColor(d, idx, r, g, b) {
    if (idx < 0 || idx > 15) return;
    PAL[idx] = [r, g, b];
  }

  function loadColorTable(d, data, base) {
    for (let i = 0; i < 8; i++) {
      const b1 = data[i * 2], b2 = data[i * 2 + 1];
      const r = (b1 >> 4) & 0x0F, g = b1 & 0x0F, b = (b2 >> 4) & 0x0F;
      setColor(d, base + i, r * 17, g * 17, b * 17);
    }
  }

  function fillRect(d, x, y, w, h, c) {
    const s = d.screen;
    for (let yy = Math.max(0, y); yy < Math.min(H, y + h); yy++) {
      for (let xx = Math.max(0, x); xx < Math.min(W, x + w); xx++) {
        s[yy * W + xx] = c;
      }
    }
  }

  /* tile 6x12: 12 righe da 6 pixel */
  function tileBlock(d, data, xor) {
    const c0 = data[0] & 0x0F;                 // colore sfondo (bit 0)
    const c1 = data[1] & 0x0F;                 // colore primo piano (bit 1)
    const row = data[2] & 0x1F;                // riga in tile (0..17)
    const col = data[3] & 0x3F;                // colonna in tile (0..49)
    const x0 = col * 6, y0 = row * 12;
    const s = d.screen;
    for (let r = 0; r < 12; r++) {
      const bits = data[4 + r] & 0x3F;
      const yy = y0 + r;
      if (yy < 0 || yy >= H) continue;
      for (let c = 0; c < 6; c++) {
        const xx = x0 + c;
        if (xx < 0 || xx >= W) continue;
        const on = (bits >> (5 - c)) & 1;
        const idx = yy * W + xx;
        if (xor) s[idx] = on ? (s[idx] ^ c1) : (s[idx] ^ c0);
        else s[idx] = on ? c1 : c0;
      }
    }
  }

  function scroll(d, data, copy) {
    const color = data[0] & 0x0F;
    const hCmd = (data[1] >> 4) & 0x03, hOff = data[1] & 0x07;
    const vCmd = (data[2] >> 4) & 0x03, vOff = data[2] & 0x0F;
    // dest(x,y) = src(x + xoff, y + yoff)
    const xoff = (hCmd === 1 ? -6 : hCmd === 2 ? 6 : 0) - hOff;
    const yoff = (vCmd === 1 ? -12 : vCmd === 2 ? 12 : 0) + vOff;
    if (!xoff && !yoff) return;
    const s = d.screen;
    const ns = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const sx = x + xoff, sy = y + yoff;
        let v;
        if (sx >= 0 && sx < W && sy >= 0 && sy < H) v = s[sy * W + sx];
        else if (copy) {
          const cx = (sx + W) % W, cy = (sy + H) % H;
          v = s[cy * W + cx];
        } else v = color;
        ns[y * W + x] = v;
      }
    }
    d.screen = ns;
  }

  /* Esegue un pacchetto CD+G */
  function exec(d, p) {
    const cmd = p[0] & 0x3F;
    if (cmd !== 9) return;                     // non CD+G
    const inst = p[1] & 0x3F;
    const data = p.subarray ? p.subarray(4, 20) : p.slice(4, 20);
    switch (inst) {
      case 1:                                  // Memory Preset
        d.presetColor = data[0] & 0x0F;
        fillRect(d, 0, 0, W, H, d.presetColor);
        break;
      case 2:                                  // Border Preset
        d.border = data[0] & 0x0F;
        fillRect(d, 0, 0, W, H, d.border);
        fillRect(d, 6, 6, W - 12, H - 12, d.presetColor);
        break;
      case 6:                                  // Tile Block (normale)
        tileBlock(d, data, false);
        break;
      case 20:                                 // Scroll Preset
        scroll(d, data, false);
        break;
      case 24:                                 // Scroll Copy
        scroll(d, data, true);
        break;
      case 30:                                 // Load Color Table 0-7
        loadColorTable(d, data, 0);
        break;
      case 31:                                 // Load Color Table 8-15
        loadColorTable(d, data, 8);
        break;
      case 38:                                 // Tile Block (XOR)
        tileBlock(d, data, true);
        break;
      default:
        break;
    }
  }

  function ensureCanvas(d) {
    if (d.canvas) return d;
    if (typeof document === 'undefined') return d;
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    d.canvas = c;
    d.ctx = c.getContext('2d');
    d.image = d.ctx.createImageData(W, H);
    return d;
  }

  function render(d) {
    ensureCanvas(d);
    const img = d.image, out = img.data;
    for (let i = 0; i < W * H; i++) {
      const c = PAL[d.screen[i] & 0x0F] || [0, 0, 0];
      const o = i * 4;
      out[o] = c[0]; out[o + 1] = c[1]; out[o + 2] = c[2]; out[o + 3] = 255;
    }
    d.ctx.putImageData(img, 0, 0);
    return d.canvas;
  }

  /* Decodifica tutto il file e restituisce lo stato */
  function decode(bytes) {
    const d = newDecoder();
    d.packets = parsePackets(bytes);
    for (let i = 0; i < d.packets.length; i++) exec(d, d.packets[i]);
    d.last = d.packets.length - 1;
    render(d);
    return d;
  }

  return {
    W, H, FPS,
    decode, newDecoder, exec, parsePackets, render,
    getPalette: () => PAL.map(c => c.slice()),
    resetPalette: () => { PAL = PAL_DEFAULT.map(c => c.slice()); },
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = CDG;
