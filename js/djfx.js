/* ============================================================
 * DJ-Fx — presentatore animato del Palco
 *
 * Flusso "2 > 1": splash a tutto schermo quando presenta/ringrazia,
 * overlay piccolo durante la canzone.
 * Voce: mp3 registrati (audio/djfx/) quando il testo coincide,
 * altrimenti TTS it-IT pitch .55 rate 1.03.
 * Frasi dinamiche: cantante + canzone reali (generatore in
 * presentatore.js, in extra.js).
 * ============================================================ */
(function () {
  'use strict';

  /* ================= engine del personaggio (dalla demo) ================= */
""
'use strict';
const hash = n => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;

function creaLumo(canvas) {
  const ctx = canvas.getContext('2d');
  let W = 0, H = 0, DPR = 1, S = 100, CX = 0, CY = 0;
  const mouse = { x: 0, y: 0 };
  let talking = 0, talkTarget = 0, happyUntil = 0;
  let blinkStart = -9999, nextBlink = 2600;
  const bursts = [];
  let mood = 'groove';
  let luceForma = 'tondo', lucePop = 1, luceHue = 275, luceHueT = 275;
  const PAROLE_NEON = ['WOW', 'GRANDE', 'ADORO', 'MITICO', 'COOL', 'WTF', 'TOP'];
  let parolaIdx = -1, parolaUntil = -1, prossimaParola = 2600;
  const FORME_CICLO = ['stella', 'cuore', 'fulmine', 'nota', 'sole', 'diamante', 'luna'];
  const HUE_FORMA = { stella: 48, cuore: 332, fulmine: 190, nota: 285, sole: 25, diamante: 210, luna: 60 };
  let cicloForma = 0, prossimaForma = 2600;
  const MOODS = {
    hype:   { energy: 1.0, smile: 1.0 },
    groove: { energy: .7,  smile: .85 },
    love:   { energy: .5,  smile: .95 },
    chill:  { energy: .35, smile: .45 },
    wow:    { energy: .9,  smile: .55 },
  };

  function resize() {
    /* v95.19 — niente reset del canvas a ogni disegno (su TV a schermo
       intero era un carico continuo che rubava il thread alla musica):
       il backing store si tocca solo se la misura cambia davvero */
    DPR = window.PALCO_AUDIO_LEGGERO ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    W = canvas.clientWidth; H = canvas.clientHeight;
    if (!W || !H) return;
    const cw = Math.max(1, Math.round(W * DPR)), ch = Math.max(1, Math.round(H * DPR));
    if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    S = Math.min(W, H) * 0.33;               // personaggio PIÙ GRANDE
    CX = W / 2; CY = H * 0.50;
  }
  window.addEventListener('resize', resize);

  function glow(x, y, r, hue, alpha, light) {
    if (alpha <= .01 || r <= .05) return;
    const h = ((hue % 360) + 360) % 360;
    const l = light === undefined ? 70 : light;
    ctx.beginPath(); ctx.arc(x, y, r * 3, 0, TAU);
    ctx.fillStyle = `hsla(${h},100%,${l}%,${0.12 * alpha})`; ctx.fill();
    ctx.beginPath(); ctx.arc(x, y, r, 0, TAU);
    ctx.fillStyle = `hsla(${h},100%,${l}%,${0.95 * alpha})`; ctx.fill();
    ctx.beginPath(); ctx.arc(x, y, r * .35, 0, TAU);
    ctx.fillStyle = `rgba(255,255,255,${.75 * alpha})`; ctx.fill();
  }
  // specchietto realistico: cerchietto con gradiente + highlight
  function mirror(x, y, r, hue, tw, dim) {
    const h = ((hue % 360) + 360) % 360;
    const g = ctx.createRadialGradient(x - r * .35, y - r * .4, r * .1, x, y, r);
    g.addColorStop(0, `hsla(${h},60%,${88 * dim}%,${.95 * tw})`);
    g.addColorStop(.55, `hsla(${h},80%,${58 * dim}%,${.9 * tw})`);
    g.addColorStop(1, `hsla(${h},90%,${28 * dim}%,${.92 * tw})`);
    ctx.beginPath(); ctx.arc(x, y, r, 0, TAU);
    ctx.fillStyle = g; ctx.fill();
    // highlight
    ctx.beginPath(); ctx.arc(x - r * .32, y - r * .36, r * .28, 0, TAU);
    ctx.fillStyle = `rgba(255,255,255,${.75 * tw})`; ctx.fill();
  }

  function draw(now, bf, kick) {
    resize();
    if (!W) return;
    const M = MOODS[mood] || MOODS.groove;


    talking += (talkTarget - talking) * .12;
    const happyNow = now < happyUntil ? 1 : 0;
    const talkAmt = talking;
    const tSec = now * .001;
    // movimento organico: sway laterale + dondolio (pulsazione sul beat solo leggera)
    const swayX = Math.sin(tSec * .9) * (S * .012 + talkAmt * S * .030)
                + Math.sin(tSec * 1.7 + 2.1) * (S * .006 + talkAmt * S * .014);
    const bob = Math.sin(tSec * 1.15) * (2.2 + talkAmt * 3.2)
              + Math.sin(tSec * 2.3 + 1.2) * (1 + talkAmt * 1.8)
              + Math.sin(bf * Math.PI) * 1.6 * M.energy + kick * 2.2;
    const pulse = 1 + kick * .016;
    // rotazione realistica: quando parla la testa oscilla di più; a riposo micro-movimenti
    const rotAngle = Math.sin(tSec * 1.1) * (.016 + talkAmt * .050)
                   + Math.sin(tSec * 2.35 + 1.7) * (.008 + talkAmt * .026)
                   + Math.sin(tSec * 4.2 + .6) * talkAmt * .012
                   + Math.sin(tSec * .43) * .014
                   + kick * .005;

    ctx.clearRect(0, 0, W, H);
    // ============ LUCI STROBOSCOPICHE (sfondo): fari + flash ============
    /* v95.23 TV: niente fasci animati propri del presentatore — si
       sommavano a quelli dello sfondo (doppio sfondo) e sparivano di
       colpo a fine presentazione. Sul palco restano solo quelli
       continui dello sfondo scelto. */
    if (!window.PALCO_AUDIO_LEGGERO) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let k = 0; k < 3; k++) {
      const ang = -Math.PI / 2 + Math.sin(now * .0006 + k * 2.1) * .85;
      const bx = W * (.18 + k * .32), by = -H * .04;
      const len = H * 1.6;
      const hueB = (now * .03 + k * 120) % 360;
      const gb = ctx.createLinearGradient(bx, by, bx + Math.cos(ang) * len, by - Math.sin(ang) * len);
      gb.addColorStop(0, `hsla(${hueB},100%,70%,${.12 + kick * .12})`);
      gb.addColorStop(1, `hsla(${hueB},100%,60%,0)`);
      ctx.fillStyle = gb;
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(bx + Math.cos(ang - .16) * len, by - Math.sin(ang - .16) * len);
      ctx.lineTo(bx + Math.cos(ang + .16) * len, by - Math.sin(ang + .16) * len);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    }
    for (let i = bursts.length - 1; i >= 0; i--) {
      const p = bursts[i];
      p.life += .016;
      if (p.life >= p.max) { bursts.splice(i, 1); continue; }
      p.x += p.vx * .016; p.y += p.vy * .016; p.vy += 320 * .016;
      glow(p.x, p.y, p.r, p.h, 1 - p.life / p.max, 78);
    }
    const oy = CY + bob;
    const R = S * pulse;
    const pivotY = oy + R * .95;
    ctx.save();
    ctx.translate(CX + swayX, pivotY);
    ctx.rotate(rotAngle);
    ctx.translate(-CX, -pivotY);

    // ============ CUFFIE DI PROFILO ============
    // fascia cuffie: UN LED spesso, sfumatura che scorre di continuo
    ctx.save();
    ctx.lineCap = 'round';
    const hb = (now * .02) % 360;
    const bg = ctx.createLinearGradient(CX - R * 1.15, oy - R * 1.15, CX + R * 1.15, oy - R * .7);
    bg.addColorStop(0, `hsl(${hb},100%,60%)`);
    bg.addColorStop(.35, `hsl(${(hb + 70) % 360},100%,55%)`);
    bg.addColorStop(.7, `hsl(${(hb + 150) % 360},100%,62%)`);
    bg.addColorStop(1, `hsl(${(hb + 230) % 360},100%,58%)`);
    ctx.strokeStyle = bg;
    ctx.shadowColor = `hsl(${(hb + 80) % 360},100%,60%)`;
    ctx.shadowBlur = S * .05 + kick * S * .03;
    ctx.lineWidth = S * .115;
    ctx.beginPath();
    ctx.arc(CX, oy, R * 1.08, Math.PI * 1.03, Math.PI * 1.97);
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.lineWidth = S * .035;
    ctx.strokeStyle = 'rgba(255,255,255,.45)';
    ctx.stroke();
    ctx.restore();
    for (const side of [-1, 1]) {
      const cupX = CX + side * R * 1.02, cupY = oy + R * .06;
      const cw = R * .30, chh = R * .92;
      const hueC = (now * .02 + (side > 0 ? 0 : 180)) % 360;
      const g = ctx.createRadialGradient(cupX, cupY, 0, cupX, cupY, chh * .9);
      g.addColorStop(0, `hsla(${hueC},100%,65%,.18)`);
      g.addColorStop(1, 'hsla(260,100%,60%,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(cupX, cupY, chh * .9, 0, TAU); ctx.fill();
      // corpo 3D spesso (pill con sfumatura cilindrica)
      const bd = ctx.createLinearGradient(cupX - cw * .6, 0, cupX + cw * .6, 0);
      bd.addColorStop(0, '#070B1D');
      bd.addColorStop(.32, `hsl(${hueC},55%,30%)`);
      bd.addColorStop(.52, `hsl(${hueC},70%,52%)`);
      bd.addColorStop(.74, `hsl(${(hueC + 40) % 360},60%,26%)`);
      bd.addColorStop(1, '#05070F');
      ctx.fillStyle = bd;
      ctx.beginPath(); ctx.ellipse(cupX, cupY - chh / 2 + cw / 2, cw / 2, cw / 2, 0, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.ellipse(cupX, cupY + chh / 2 - cw / 2, cw / 2, cw / 2, 0, 0, TAU); ctx.fill();
      ctx.fillRect(cupX - cw / 2, cupY - chh / 2 + cw / 2, cw, chh - cw);
      // faccia esterna del disco (vista di scorcio)
      const fx = cupX + side * cw * .24;
      const fg = ctx.createRadialGradient(fx - side * cw * .1, cupY - chh * .12, 0, fx, cupY, chh * .5);
      fg.addColorStop(0, `hsla(${hueC},90%,72%,.85)`);
      fg.addColorStop(.55, `hsla(${hueC},80%,42%,.8)`);
      fg.addColorStop(1, 'rgba(10,14,34,.9)');
      ctx.fillStyle = fg;
      ctx.beginPath(); ctx.ellipse(fx, cupY, cw * .42, chh * .44, 0, 0, TAU); ctx.fill();
      ctx.lineWidth = S * .012;
      ctx.shadowColor = `hsl(${hueC},100%,60%)`;
      ctx.shadowBlur = S * .02;
      ctx.strokeStyle = `hsl(${(hueC + 60) % 360},100%,65%)`;
      ctx.beginPath(); ctx.ellipse(fx, cupY, cw * .42, chh * .44, 0, 0, TAU); ctx.stroke();
      ctx.shadowBlur = 0;
      // driver pulsante
      const dl = .9 + .1 * kick;
      ctx.fillStyle = 'rgba(220,245,255,.16)';
      ctx.beginPath(); ctx.ellipse(fx, cupY, cw * .22 * dl, chh * .22 * dl, 0, 0, TAU); ctx.fill();
      ctx.lineWidth = S * .007;
      ctx.strokeStyle = 'rgba(150,255,240,.6)';
      ctx.stroke();
      // LED beat
      const on = ((Math.floor(bf) + (side > 0 ? 1 : 0)) % 2 === 0);
      glow(fx, cupY - chh * .52, S * .016, 50, on ? .95 : .2, 86);
      // riflesso lucido sul bordo
      ctx.globalAlpha = .5;
      const rg = ctx.createLinearGradient(cupX - cw * .35, cupY - chh * .4, cupX - cw * .35, cupY + chh * .1);
      rg.addColorStop(0, 'rgba(255,255,255,0)');
      rg.addColorStop(.5, 'rgba(255,255,255,.30)');
      rg.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = rg;
      ctx.fillRect(cupX - cw * .44, cupY - chh * .42, cw * .12, chh * .55);
      ctx.globalAlpha = 1;
    }

    // ============ MONOLENTE DA DJ (bordo nero spesso) + LUCI A FORMA ============
    const talkOsc = .5 + .5 * Math.sin(now * .026) * (.6 + .4 * Math.sin(now * .011));
    if (now >= nextBlink) { blinkStart = now; nextBlink = now + 2600 + Math.random() * 3400; }
    lucePop += (1 - lucePop) * .075;
    const rrectAdd = (x, y, w, h, r) => {
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + w, y, x + w, y + h, r);
      ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r);
      ctx.arcTo(x, y, x + w, y, r);
      ctx.closePath();
    };
    const rrect = (x, y, w, h, r) => { ctx.beginPath(); rrectAdd(x, y, w, h, r); };
    const luceRot = now * .0022;
    const luceScale = (1 + talking * .30 * talkOsc + kick * .14) * lucePop;

    luceHue += (luceHueT - luceHue) * .05;

    // ---- monolente: scudo con bordo NEON (colore legato alla frase) ----
    const shW = R * 1.34, shH = R * .50, shY = oy - R * .145;
    const bw = S * .052;
    const frameHue = ((luceHue + Math.sin(now * .0012) * 26) % 360 + 360) % 360;
    // ---- dentro la lente: luci a FORMA (piene, glow) alternate a SCRITTE NEON ----
    if (now >= prossimaParola) {
      parolaIdx = (parolaIdx + 1) % PAROLE_NEON.length;
      parolaUntil = now + 2400;
      prossimaParola = parolaUntil + 2600 + Math.random() * 3200;
    }
    function formaLuce(x, y, rr, forma, rot, alpha) {
      const hue = HUE_FORMA[forma] ?? 275;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.sin(rot) * .16);
      const sc = 1 + talking * .12 + kick * .08;
      ctx.scale(sc, sc);
      const halo = ctx.createRadialGradient(0, 0, 0, 0, 0, rr * 1.5);
      halo.addColorStop(0, `hsla(${hue},100%,65%,${.16 * alpha})`);
      halo.addColorStop(1, `hsla(${hue},100%,60%,0)`);
      ctx.fillStyle = halo;
      ctx.beginPath(); ctx.arc(0, 0, rr * 1.5, 0, TAU); ctx.fill();
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.lineWidth = rr * .11;
      ctx.strokeStyle = `hsla(${hue},100%,66%,${.95 * alpha})`;
      ctx.shadowColor = `hsl(${hue},100%,62%)`;
      ctx.shadowBlur = rr * .55;
      ctx.beginPath();
      if (forma === 'stella') {
        for (let k = 0; k < 10; k++) {
          const a = k / 10 * TAU - Math.PI / 2;
          const r2 = (k % 2 === 0 ? rr : rr * .44);
          const px = Math.cos(a) * r2, py = Math.sin(a) * r2;
          k ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
        }
        ctx.closePath();
      } else if (forma === 'cuore') {
        for (let k = 0; k <= 44; k++) {
          const t = k / 44 * TAU;
          const hx = 16 * Math.pow(Math.sin(t), 3);
          const hy = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t));
          const px = hx / 16 * rr, py = hy / 16 * rr * .92;
          k ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
        }
        ctx.closePath();
      } else if (forma === 'fulmine') {
        const pts = [[-.14, -1], [.24, -.14], [-.02, -.14], [.32, .66], [-.20, .02], [.08, .02], [-.18, -.58]];
        pts.forEach((q, k) => {
          const px = q[0] * rr, py = q[1] * rr;
          k ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
        });
        ctx.closePath();
      } else if (forma === 'nota') {
        ctx.ellipse(-rr * .30, rr * .34, rr * .34, rr * .25, -.4, 0, TAU);
        ctx.moveTo(-rr * .02, rr * .22);
        ctx.lineTo(-rr * .02, -rr * .85);
        ctx.quadraticCurveTo(rr * .48, -rr * .60, rr * .22, -rr * .24);
      } else if (forma === 'sole') {
        ctx.arc(0, 0, rr * .46, 0, TAU);
        for (let k = 0; k < 12; k++) {
          const a = k / 12 * TAU;
          ctx.moveTo(Math.cos(a) * rr * .64, Math.sin(a) * rr * .64);
          ctx.lineTo(Math.cos(a) * rr * .98, Math.sin(a) * rr * .98);
        }
      } else if (forma === 'diamante') {
        ctx.moveTo(-rr * .72, -rr * .40);
        ctx.lineTo(rr * .72, -rr * .40);
        ctx.lineTo(rr * .34, rr * .18);
        ctx.lineTo(0, rr * .88);
        ctx.lineTo(-rr * .34, rr * .18);
        ctx.closePath();
        ctx.moveTo(-rr * .72, -rr * .40); ctx.lineTo(-rr * .34, rr * .18);
        ctx.moveTo(rr * .72, -rr * .40); ctx.lineTo(rr * .34, rr * .18);
        ctx.moveTo(-rr * .34, rr * .18); ctx.lineTo(rr * .34, rr * .18);
      } else if (forma === 'luna') {
        ctx.arc(0, 0, rr * .82, Math.PI * .42, Math.PI * 1.58);
        ctx.arc(rr * .38, 0, rr * .72, Math.PI * 1.52, Math.PI * .48, true);
        ctx.closePath();
      } else {
        ctx.arc(0, 0, rr * .72, 0, TAU);
      }
      ctx.stroke();
      ctx.restore();
    }
    function parolaNeon(testo, alpha, pop) {
      ctx.save();
      ctx.translate(CX, shY);
      const sc = (.84 + .16 * pop) * (1 + kick * .05);
      ctx.scale(sc, sc);
      ctx.rotate(Math.sin(now * .0011) * .06);
      const hue = (now * .03) % 360;
      ctx.font = `900 ${S * .30}px "Arial Black", Arial, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const m = ctx.measureText(testo).width || 1;
      const fit = Math.min(1, (shW * .82) / m);
      ctx.scale(fit, 1);
      ctx.shadowColor = `hsl(${hue},100%,62%)`;
      ctx.shadowBlur = S * .08;
      ctx.lineWidth = S * .014;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = `hsla(${hue},100%,66%,${alpha})`;
      ctx.strokeText(testo, 0, 0);
      ctx.shadowBlur = 0;
      ctx.fillStyle = `rgba(255,255,255,${.88 * alpha})`;
      ctx.fillText(testo, 0, 0);
      ctx.restore();
    }
    if (now >= prossimaForma) {
      cicloForma = (cicloForma + 1) % FORME_CICLO.length;
      luceForma = FORME_CICLO[cicloForma];
      prossimaForma = now + 2600;
    }
    if (parolaIdx >= 0 && now < parolaUntil) {
      const el = now - (parolaUntil - 2400);
      const alpha = Math.min(1, el / 260, (parolaUntil - now) / 380);
      const pop = Math.min(1, el / 320);
      parolaNeon(PAROLE_NEON[parolaIdx], alpha, pop);
    } else {
      const luceScale = 1 + talking * .22 * talkOsc + kick * .10;
      formaLuce(CX - R * .38, shY, S * .155 * luceScale, luceForma, now * .0022, .95);
      formaLuce(CX + R * .38, shY, S * .155 * luceScale, luceForma, now * .0022, .95);
    }

    rrect(CX - shW / 2, shY - shH / 2, shW, shH, shH * .46);
    ctx.fillStyle = 'rgba(140,190,255,.08)';
    ctx.fill();
    ctx.save();
    rrect(CX - shW / 2, shY - shH / 2, shW, shH, shH * .46);
    ctx.clip();
    const slant = now * .00005;
    for (let k = -2; k <= 3; k++) {
      const sx = CX - shW / 2 + ((k * shW * .35 + slant * shW * 4) % (shW * 1.3)) - shW * .2;
      const rg = ctx.createLinearGradient(sx, shY - shH / 2, sx + shW * .18, shY + shH / 2);
      rg.addColorStop(0, 'rgba(255,255,255,0)');
      rg.addColorStop(.5, 'rgba(190,225,255,.11)');
      rg.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = rg;
      ctx.fillRect(sx, shY - shH / 2, shW * .18, shH);
    }
    ctx.restore();
    ctx.save();
    const fg2 = ctx.createLinearGradient(CX - shW / 2 - bw, shY - shH / 2 - bw, CX + shW / 2 + bw, shY + shH / 2 + bw);
    fg2.addColorStop(0, `hsl(${frameHue},100%,62%)`);
    fg2.addColorStop(.35, `hsl(${(frameHue + 60) % 360},100%,58%)`);
    fg2.addColorStop(.7, `hsl(${(frameHue + 130) % 360},100%,64%)`);
    fg2.addColorStop(1, `hsl(${(frameHue + 210) % 360},100%,60%)`);
    ctx.strokeStyle = fg2;
    ctx.shadowColor = `hsl(${frameHue},100%,60%)`;
    ctx.shadowBlur = (S * .06 + kick * S * .05) * lucePop;
    ctx.lineWidth = bw;
    rrect(CX - shW / 2 - bw / 2, shY - shH / 2 - bw / 2, shW + bw, shH + bw, shH * .5);
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.lineWidth = bw * .30;
    ctx.strokeStyle = 'rgba(255,255,255,.85)';
    rrect(CX - shW / 2 - bw / 2, shY - shH / 2 - bw / 2, shW + bw, shH + bw, shH * .5);
    ctx.stroke();
    ctx.restore();

    // ============ BOCCA A LINEE VERTICALI (EQ) ============
    const open = clamp(M.smile * .3 + talking * .7 * talkOsc + kick * .12, 0, 1.2);
    const nBars = 7, my2 = oy + R * .44, mw2 = R * .56;
    for (let i = 0; i < nBars; i++) {
      const u = nBars > 1 ? i / (nBars - 1) : .5;
      const smileCurve = Math.sin(Math.PI * u);
      const talkWave = .5 + .5 * Math.sin(now * .021 + i * 1.35) * (.5 + .5 * Math.sin(now * .009 + i * .7));
      const h = R * (.045 + M.smile * .17 * smileCurve + talking * .32 * talkWave * smileCurve + kick * .10 * smileCurve);
      const x = CX + (u - .5) * mw2;
      const hue = 318 + i * 9;
      const seg = 6;
      for (let j = 0; j <= seg; j++) {
        const t = j / seg;
        glow(x, my2 - h / 2 + h * t, S * .017, hue, .95, 72);
      }
      glow(x, my2 - h / 2, S * .012, 50, .8, 82);
      glow(x, my2 + h / 2, S * .012, 50, .8, 82);
    }
    ctx.restore();

    // flash stroboscopico sul beat
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const stro = Math.pow(kick, 1.7) * .14;
    if (stro > .008) {
      ctx.fillStyle = `rgba(255,255,255,${stro})`;
      ctx.fillRect(0, 0, W, H);
    }
    const alt = Math.floor(bf / 2) % 3;
    const stro2 = Math.pow(kick, 2.2) * .10;
    if (stro2 > .008) {
      ctx.fillStyle = `hsla(${alt * 120},100%,70%,${stro2})`;
      ctx.fillRect(0, 0, W, H);
    }
    ctx.restore();
  }

  return {
    draw,
    setMood(m) { mood = m; },
    setFormaLuce(f) {
      luceForma = (f && f !== 'tondo') ? f : 'stella';
      lucePop = 1.5;
      luceHueT = HUE_FORMA[luceForma] ?? 275;
      prossimaForma = performance.now() + 2600;
    },
    parla(on) { talkTarget = on ? 1 : 0; },
    felice(ms) { happyUntil = performance.now() + (ms || 1800); },
    drop() {},
    burst(n, hue0) {
      for (let i = 0; i < (n || 60); i++) {
        const a = Math.random() * TAU, sp = 120 + Math.random() * 320;
        bursts.push({
          x: CX + (Math.random() - .5) * S * 1.6, y: CY + (Math.random() - .5) * S * 1.6,
          vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 120,
          life: 0, max: .7 + Math.random() * .9, r: 1.5 + Math.random() * 2.5,
          h: (hue0 === undefined ? 190 + Math.random() * 160 : hue0 + Math.random() * 60),
        });
      }
    },
    mouse(nx, ny) { mouse.x = nx; mouse.y = ny; },
    resize,
  };
}


  /* ================= modulo DJFX ================= */
  const $id = (s) => document.getElementById(s);
  let wrap = null, canvas = null, engine = null, bubbleEl = null, textEl = null;
  let modalita = 'off';          // 'off' | 'splash' | 'overlay'
  let _djStaticFatto = false;      // v95.24: su device deboli lo splash si disegna una volta sola
  let canzone = false;           // true mentre suona il brano
  let splashTimer = null, typeTimer = null, hideTimer = null;
  let audioCorr = null;

  /* ---- voci registrate: testo normalizzato -> mp3 ---- */
  const VOCI = {
    "ora gabriele ci porta negli anni 80 con una canzone degli 883 un applauso": 'audio/djfx/frase1.mp3',
    "alziamo le mani milano questa e dedicata a chi cera negli anni 80": 'audio/djfx/frase2.mp3',
    "siete pronti a ballare fate rumore": 'audio/djfx/frase3.mp3',
    "un applauso gigante per gabriele": 'audio/djfx/frase4.mp3',
    "e ora via col beat tutti in pista": 'audio/djfx/frase5.mp3',
    "grazie gabriele che serata incredibile": 'audio/djfx/frase6.mp3',
  };
  function norm(t) {
    return String(t || '').toLowerCase()
      .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, ' ')
      .replace(/[^a-z0-9àèéìòù ]+/gi, ' ')
      .replace(/\s+/g, ' ').trim();
  }
  function urlVociExtra() {
    try { return JSON.parse(localStorage.getItem('palco_djfx_voci') || '{}') || {}; } catch (e) { return {}; }
  }

  /* ---- voce: mp3 registrata, altrimenti TTS (fallback approvato) ---- */
  function speak(testo, chiave, onEnd) {
    const extra = urlVociExtra();
    const url = extra[chiave || ''] || extra[norm(testo)] || VOCI[norm(testo)] || null;
    if (url) {
      /* v95.20 — anche le frasi registrate passano da WebAudio (niente elemento <audio> muto su TV) */
      if (window.PALCO_VOCE && window.PALCO_VOCE.playUrl) {
        try { window.PALCO_VOCE.playUrl(url, () => { if (onEnd) onEnd(); }, () => tts(testo, onEnd)); return true; } catch (e) { /* cade al TTS */ }
      }
      try {
        if (audioCorr) { audioCorr.pause(); audioCorr = null; }
        const a = new Audio(url);
        audioCorr = a;
        a.onended = () => { if (audioCorr === a) audioCorr = null; if (onEnd) onEnd(); };
        a.onerror = () => { if (audioCorr === a) audioCorr = null; tts(testo, onEnd); };
        a.play().catch(() => tts(testo, onEnd));
        return true;
      } catch (e) { /* cade al TTS */ }
    }
    tts(testo, onEnd);
    return false;
  }
  function tts(testo, onEnd) {
    let dur = 2600 + Math.min(5200, String(testo || '').length * 62);
    /* voce online realistica via audio (v95.16): fondamentale sulle TV */
    if (window.PALCO_VOCE && testo) {
      let finita = false;
      const fin = () => { if (finita) return; finita = true; if (onEnd) onEnd(); };
      try { window.PALCO_VOCE.parla(testo, { pitch: 0.55, rate: 1.03, onend: fin }); } catch (e) { /* noop */ }
      setTimeout(fin, dur + 4000);
      return dur;
    }
    try {
      if ('speechSynthesis' in window && testo) {
        const t = String(testo).replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, ' ').replace(/\b\d{3}\b/g, m => m.split('').join(' ')).replace(/\s+/g, ' ').trim();   // v93 — "883" si legge "otto otto tre"
        if (t) {
          const u = new SpeechSynthesisUtterance(t);
          u.lang = 'it-IT';
          u.pitch = 0.55;
          u.rate = 1.03;
          try {
            const voci = speechSynthesis.getVoices().filter(v => /^it[-_]/i.test(v.lang || ''));
            if (voci.length) u.voice = voci[0];
          } catch (e) { /* noop */ }
          u.onend = () => { if (onEnd) onEnd(); };
          try { speechSynthesis.cancel(); } catch (e) { /* noop */ }
          speechSynthesis.speak(u);
        }
      }
    } catch (e) { /* noop */ }
    if (onEnd) setTimeout(onEnd, dur);
    return dur;
  }
  function zittaVoce() {
    try { if (window.PALCO_VOCE) window.PALCO_VOCE.ferma(); } catch (e) { /* noop */ }
    try { if (audioCorr) { audioCorr.pause(); audioCorr = null; } } catch (e) { /* noop */ }
    try { if ('speechSynthesis' in window) speechSynthesis.cancel(); } catch (e) { /* noop */ }
  }

  /* ---- DOM ---- */
  function assicuraDOM() {
    if (wrap || !document.body) return;
    wrap = document.createElement('div');
    wrap.id = 'djfx-wrap';
    wrap.hidden = true;
    wrap.innerHTML = '<canvas id="djfx-canvas"></canvas>' +
      '<div id="djfx-bubble"><span class="who">DJ-Fx · PRESENTATORE</span><span id="djfx-text"></span></div>';
    document.body.appendChild(wrap);
    canvas = wrap.querySelector('#djfx-canvas');
    bubbleEl = wrap.querySelector('#djfx-bubble');
    textEl = wrap.querySelector('#djfx-text');
    engine = creaLumo(canvas);
    let frameDj = 0;
    (function loop(now) {
      requestAnimationFrame(loop);
      if (wrap.hidden) return;   /* palco chiuso: niente disegno, CPU libera per la musica */
      if (window.PALCO_DEBOLE && modalita === 'splash') { if (_djStaticFatto) return; _djStaticFatto = true; }   /* v95.24: device debole = personaggio fermo, zero disegni mentre parla */
      if (window.PALCO_AUDIO_LEGGERO && ((frameDj++) % (modalita === 'splash' ? 7 : 6))) return;   /* v95.19 TV: splash ~12fps, overlay ~10fps — il disegno non ruba il thread allo scheduler audio */
      const bf = now / 1000 * 124 / 60;
      const bp = bf - Math.floor(bf);
      const kick = Math.exp(-bp * 4.2);
      engine.draw(now, bf, kick);
    })(performance.now());
  }

  /* ---- bubble typewriter ---- */
  function bubbleScrivi(testo) {
    clearInterval(typeTimer);
    if (!textEl) return;
    const t = String(testo || '');
    textEl.textContent = '';
    bubbleEl.classList.add('show');
    let i = 0;
    typeTimer = setInterval(() => {
      i += 1;
      textEl.textContent = t.slice(0, i);
      if (i >= t.length) clearInterval(typeTimer);
    }, window.PALCO_DEBOLE ? 70 : 22);
  }
  function bubbleNascondi() {
    clearInterval(typeTimer);
    if (bubbleEl) bubbleEl.classList.remove('show');
  }

  /* ---- flusso 2 > 1 ---- */
  function attivo() {
    return !!(
      (window.PRESENTATORE && window.PRESENTATORE.acceso) ||
      (window.EXTRA && window.EXTRA.PRES && window.EXTRA.PRES.on)
    );
  }
  function vaiOverlay() {
    modalita = 'overlay';
    /* v95.20 — in TV niente personaggio in basso a destra durante la canzone */
    if (window.PALCO_AUDIO_LEGGERO) { if (wrap) wrap.hidden = true; return; }
    if (!wrap) return;
    wrap.hidden = false;
    wrap.classList.add('overlay');
    bubbleNascondi();
  }
  function vaiSplash() {
    modalita = 'splash';
    if (!wrap) return;
    wrap.hidden = false;
    wrap.classList.remove('overlay');
  }
  function mostra(opts) {
    opts = opts || {};
    if (!attivo() && !opts.forza) return;
    assicuraDOM();
    if (!engine) return;
    clearTimeout(splashTimer); clearTimeout(hideTimer);
    const testo = opts.testo || '';
    const forma = opts.forma || 'stella';
    engine.setFormaLuce(forma);
    engine.parla(true);
    engine.felice(1600);
    if (opts.tipo === 'fine' || opts.tipo === 'applauso') { try { engine.burst(46, forma === 'cuore' ? 332 : 48); } catch (e) { /* noop */ } }
    _djStaticFatto = false;
    vaiSplash();
    bubbleScrivi(testo);
    const fine = () => {
      engine.parla(false);
      bubbleNascondi();
      if (canzone) vaiOverlay();
      else { modalita = 'off'; if (wrap) wrap.hidden = true; }
    };
    speak(testo, opts.chiave, null);
    const dur = Math.max(3200, 2600 + testo.length * 34);
    splashTimer = setTimeout(fine, dur);
  }
  function iniziaCanzone() {
    canzone = true;
    /* v95.20 — in TV il personaggio sparisce appena parte il brano
       (resta la voce alla presentazione, poi palco libero) */
    if (window.PALCO_AUDIO_LEGGERO) { if (wrap) wrap.hidden = true; return; }
    if (modalita !== 'splash') vaiOverlay();
    else clearTimeout(hideTimer);
  }
  function fineCanzone() {
    canzone = false;
  }
  function nascondi() {
    clearTimeout(splashTimer); clearTimeout(hideTimer);
    zittaVoce();
    bubbleNascondi();
    modalita = 'off';
    canzone = false;
    if (wrap) wrap.hidden = true;
    if (engine) engine.parla(false);
  }

  window.DJFX = { mostra, iniziaCanzone, fineCanzone, nascondi, speak, get modalita() { return modalita; }, get attivo() { return attivo(); } };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', assicuraDOM);
  else assicuraDOM();
})();
