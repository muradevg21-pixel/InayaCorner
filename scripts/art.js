'use strict';
/**
 * InayaCorner illustration kit — original flat-vector drawings of fashion & lifestyle items.
 * Every drawing lives on an 800×800 canvas, centred around (400, 420).
 * palette: [main, shade, accent]
 */

/* ------------------------------ colour utils ------------------------------ */
const hex2rgb = (h) => {
  const s = h.replace('#', '');
  const n = parseInt(s.length === 3 ? s.split('').map((c) => c + c).join('') : s, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const rgb2hex = (r, g, b) => '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
const mix = (a, b, t) => {
  const A = hex2rgb(a);
  const B = hex2rgb(b);
  return rgb2hex(A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t);
};
const lighten = (c, t) => mix(c, '#ffffff', t);
const darken = (c, t) => mix(c, '#000000', t);
const lum = (c) => {
  const [r, g, b] = hex2rgb(c);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
};

let uid = 0;
const id = (p) => `${p}${++uid}`;

const sparkle = (x, y, r, fill = '#ffffff', op = 0.9) =>
  `<path d="M${x} ${y - r} Q${x + r * 0.18} ${y - r * 0.18} ${x + r} ${y} Q${x + r * 0.18} ${y + r * 0.18} ${x} ${y + r} Q${x - r * 0.18} ${y + r * 0.18} ${x - r} ${y} Q${x - r * 0.18} ${y - r * 0.18} ${x} ${y - r}Z" fill="${fill}" opacity="${op}"/>`;

const heartPath = (cx, cy, s) =>
  `M${cx} ${cy + s * 0.9} C${cx - s * 1.6} ${cy - s * 0.1} ${cx - s * 0.9} ${cy - s * 1.25} ${cx} ${cy - s * 0.45} C${cx + s * 0.9} ${cy - s * 1.25} ${cx + s * 1.6} ${cy - s * 0.1} ${cx} ${cy + s * 0.9}Z`;

const dots = (x0, y0, w, h, step, r, fill, op = 0.35) => {
  let out = '';
  for (let y = y0; y <= y0 + h; y += step) {
    for (let x = x0 + ((y - y0) / step % 2 ? step / 2 : 0); x <= x0 + w; x += step) out += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r}" fill="${fill}" opacity="${op}"/>`;
  }
  return out;
};

const gloss = (x, y, w, h, op = 0.28) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${w / 2}" fill="#ffffff" opacity="${op}"/>`;

/* ------------------------------ items ------------------------------ */
const ITEMS = {
  saree([m, s, a]) {
    const g = id('g');
    return `<defs><linearGradient id="${g}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${lighten(m, 0.12)}"/><stop offset="1" stop-color="${m}"/></linearGradient></defs>
    <rect x="196" y="488" width="408" height="128" rx="20" fill="${s}"/>
    <rect x="196" y="584" width="408" height="22" fill="${a}"/>
    <rect x="196" y="590" width="408" height="4" fill="${lighten(a, 0.5)}" opacity=".7"/>
    <rect x="212" y="410" width="376" height="112" rx="20" fill="${darken(m, 0.06)}"/>
    <rect x="212" y="492" width="376" height="20" fill="${a}"/>
    <path d="M232 292h336a20 20 0 0 1 20 20v104a20 20 0 0 1-20 20H232a20 20 0 0 1-20-20V312a20 20 0 0 1 20-20z" fill="url(#${g})"/>
    <rect x="212" y="404" width="376" height="18" fill="${a}"/>
    <path d="M212 404h376" stroke="${lighten(a, 0.6)}" stroke-width="3" stroke-dasharray="2 8"/>
    <path d="M462 292h106a20 20 0 0 1 20 20v124L462 292z" fill="${s}"/>
    <path d="M470 300l110 120" stroke="${a}" stroke-width="10"/>
    ${dots(240, 318, 210, 70, 28, 5, a, 0.85)}
    ${[0, 1, 2, 3, 4].map((i) => `<path d="M${520 + i * 12} 436 l0 26" stroke="${a}" stroke-width="4" stroke-linecap="round"/>`).join('')}
    <path d="M226 300c40-16 120-10 180 4" stroke="#fff" stroke-width="6" stroke-linecap="round" opacity=".35" fill="none"/>`;
  },

  kurti([m, s, a]) {
    return `<path d="M330 186 Q400 232 470 186 L562 220 L624 362 L572 384 L540 300 L560 642 Q400 668 240 642 L260 300 L228 384 L176 362 L238 220 Z" fill="${m}"/>
    <path d="M330 186 Q400 232 470 186" fill="none" stroke="${s}" stroke-width="10" stroke-linecap="round"/>
    <path d="M384 212 L400 282 L416 212" fill="${s}"/>
    ${[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => `<circle cx="${400}" cy="${300 + i * 34}" r="5" fill="${a}"/>`).join('')}
    ${[0, 1, 2, 3, 4, 5, 6].map((i) => { const t = i / 6; const x = 334 + t * 132; const y = 190 + Math.sin(t * Math.PI) * 44; return `<circle cx="${x.toFixed(1)}" cy="${(y + 14).toFixed(1)}" r="4.5" fill="${a}"/>`; }).join('')}
    <path d="M244 610 Q400 636 556 610 L560 642 Q400 668 240 642 Z" fill="${s}"/>
    ${dots(258, 612, 286, 10, 22, 4, a, 0.95)}
    <path d="M180 352 L226 372 M620 352 L574 372" stroke="${a}" stroke-width="12" stroke-linecap="round"/>
    <path d="M262 560 L258 642 M538 560 L542 642" stroke="${s}" stroke-width="4"/>
    <path d="M300 260 Q290 420 300 600" stroke="#fff" stroke-width="10" opacity=".18" fill="none" stroke-linecap="round"/>`;
  },

  dress([m, s, a]) {
    const g = id('g');
    return `<defs><linearGradient id="${g}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${lighten(m, 0.1)}"/><stop offset="1" stop-color="${darken(m, 0.08)}"/></linearGradient></defs>
    <path d="M400 112 q0 -28 26 -28 q24 0 24 24 q0 18 -24 26 L400 152" fill="none" stroke="#4a4350" stroke-width="7" stroke-linecap="round"/>
    <path d="M400 152 L252 212 L548 212 Z" fill="none" stroke="#4a4350" stroke-width="7" stroke-linejoin="round"/>
    <rect x="332" y="200" width="16" height="64" rx="8" fill="${s}"/><rect x="452" y="200" width="16" height="64" rx="8" fill="${s}"/>
    <path d="M326 252 Q400 296 474 252 L486 384 L314 384 Z" fill="${m}"/>
    <path d="M314 392 L486 392 L616 650 Q400 708 184 650 Z" fill="url(#${g})"/>
    <path d="M366 400 L292 664 M400 400 L400 680 M434 400 L508 664" stroke="${s}" stroke-width="5" opacity=".35" fill="none"/>
    <rect x="308" y="374" width="184" height="24" rx="12" fill="${a}"/>
    <path d="M400 386 L366 366 L366 406 Z M400 386 L434 366 L434 406 Z" fill="${darken(a, 0.1)}"/><circle cx="400" cy="386" r="9" fill="${a}"/>
    ${sparkle(352, 304, 9, '#fff')}${sparkle(440, 322, 7, '#fff')}${sparkle(398, 284, 6, a)}${sparkle(420, 350, 5, '#fff')}
    <path d="M200 642 Q400 700 600 642" fill="none" stroke="${a}" stroke-width="6" opacity=".7"/>`;
  },

  hijab([m, s, a]) {
    return `<path d="M400 132 q0 -28 26 -28 q24 0 24 24 q0 18 -24 26 L400 172" fill="none" stroke="#4a4350" stroke-width="7" stroke-linecap="round"/>
    <rect x="236" y="168" width="328" height="16" rx="8" fill="#b88a5e"/>
    <path d="M250 182 L392 182 L380 642 Q326 664 262 642 Z" fill="${m}"/>
    <path d="M392 182 L552 182 L540 566 Q474 588 412 566 Z" fill="${s}"/>
    ${dots(272, 214, 100, 400, 34, 6, a, 0.55)}
    <path d="M300 200 Q290 420 296 620 M340 200 Q336 420 344 630" stroke="${darken(m, 0.12)}" stroke-width="5" opacity=".35" fill="none"/>
    <path d="M440 200 Q434 380 446 556 M500 200 Q504 380 498 560" stroke="${lighten(s, 0.2)}" stroke-width="5" opacity=".4" fill="none"/>
    ${Array.from({ length: 11 }, (_, i) => `<path d="M${268 + i * 11} ${646 + Math.sin(i) * 3} l0 24" stroke="${m}" stroke-width="4" stroke-linecap="round"/>`).join('')}
    ${Array.from({ length: 11 }, (_, i) => `<path d="M${416 + i * 11} ${570 + Math.sin(i) * 3} l0 22" stroke="${s}" stroke-width="4" stroke-linecap="round"/>`).join('')}`;
  },

  panjabi([m, s, a], o = {}) {
    const lightBody = lum(m) > 0.8;
    const st = lightBody ? darken(m, 0.12) : lighten(m, 0.12);
    return `<path d="M342 186 L298 204 L232 248 L192 522 L246 532 L272 302 L282 692 Q400 704 518 692 L528 302 L554 532 L608 522 L568 248 L502 204 L458 186 Q400 214 342 186 Z" fill="${m}" stroke="${st}" stroke-width="3"/>
    <rect x="366" y="170" width="68" height="26" rx="8" fill="${s}"/>
    <rect x="388" y="196" width="24" height="168" rx="6" fill="${s}"/>
    ${[0, 1, 2, 3].map((i) => `<circle cx="400" cy="${222 + i * 38}" r="7" fill="${a}"/>`).join('')}
    ${Array.from({ length: 9 }, (_, i) => `<circle cx="378" cy="${206 + i * 18}" r="3.4" fill="${a}"/><circle cx="422" cy="${206 + i * 18}" r="3.4" fill="${a}"/>`).join('')}
    <path d="M196 504 L246 514 M604 504 L554 514" stroke="${a}" stroke-width="10" stroke-linecap="round"/>
    <path d="M284 640 L286 692 M516 640 L514 692" stroke="${st}" stroke-width="4"/>
    <path d="M318 260 Q306 460 314 660" stroke="#fff" stroke-width="12" opacity=".14" fill="none" stroke-linecap="round"/>`;
  },

  shirt([m, s, a]) {
    const st = lum(m) > 0.8 ? darken(m, 0.14) : lighten(m, 0.14);
    return `<path d="M344 186 L298 202 L228 250 L190 512 L244 522 L272 304 L276 604 Q300 640 400 636 Q500 640 524 604 L528 304 L556 522 L610 512 L572 250 L502 202 L456 186 Z" fill="${m}" stroke="${st}" stroke-width="3"/>
    <path d="M356 176 L444 176 L452 198 L348 198 Z" fill="${darken(m, 0.06)}"/>
    <path d="M350 186 L400 236 L384 254 L334 206 Z" fill="${lighten(m, 0.06)}" stroke="${st}" stroke-width="3"/>
    <path d="M450 186 L400 236 L416 254 L466 206 Z" fill="${lighten(m, 0.06)}" stroke="${st}" stroke-width="3"/>
    <path d="M400 240 L400 630" stroke="${st}" stroke-width="4"/>
    ${[0, 1, 2, 3, 4, 5].map((i) => `<circle cx="412" cy="${270 + i * 60}" r="6" fill="${a}"/>`).join('')}
    <rect x="300" y="300" width="64" height="72" rx="6" fill="none" stroke="${st}" stroke-width="4"/><path d="M300 318 L364 318" stroke="${st}" stroke-width="4"/>
    <path d="M196 494 L244 504 M604 494 L556 504" stroke="${st}" stroke-width="10" stroke-linecap="round"/>`;
  },

  tshirt([m, s, a]) {
    return `<path d="M298 200 L356 180 Q400 226 444 180 L502 200 L594 270 L550 334 L506 304 L506 612 Q400 630 294 612 L294 304 L250 334 L206 270 Z" fill="${m}"/>
    <path d="M356 180 Q400 226 444 180" fill="none" stroke="${s}" stroke-width="12" stroke-linecap="round"/>
    <path d="M556 324 L596 268 M244 324 L204 268" stroke="${s}" stroke-width="8" opacity=".6"/>
    <path d="${heartPath(400, 392, 46)}" fill="${a}"/>
    ${sparkle(462, 340, 14, a)}${sparkle(338, 446, 9, a, 0.8)}
    <path d="M330 470 L470 470" stroke="${a}" stroke-width="8" stroke-linecap="round" opacity=".7"/>
    <path d="M350 492 L450 492" stroke="${a}" stroke-width="6" stroke-linecap="round" opacity=".45"/>
    <path d="M322 230 Q308 420 316 590" stroke="#fff" stroke-width="12" opacity=".14" fill="none" stroke-linecap="round"/>`;
  },

  polo([m, s, a]) {
    return `${ITEMS.tshirt([m, s, m])}
    <path d="M356 180 L400 238 L444 180 L462 214 L400 262 L338 214 Z" fill="${lighten(m, 0.08)}" stroke="${a}" stroke-width="4"/>
    <rect x="390" y="236" width="20" height="90" rx="4" fill="${darken(m, 0.1)}"/>
    <circle cx="400" cy="262" r="6" fill="${a}"/><circle cx="400" cy="300" r="6" fill="${a}"/>
    <path d="M430 330 l18 -16 l18 16" fill="none" stroke="${a}" stroke-width="5" stroke-linecap="round"/>`;
  },

  frock([m, s, a]) {
    return `<ellipse cx="318" cy="258" rx="50" ry="42" fill="${lighten(m, 0.1)}"/><ellipse cx="482" cy="258" rx="50" ry="42" fill="${lighten(m, 0.1)}"/>
    <path d="M336 226 Q400 262 464 226 L472 366 L328 366 Z" fill="${m}"/>
    <path d="M352 230 Q376 268 400 252 Q424 268 448 230" fill="${a}" stroke="${lighten(s, 0.2)}" stroke-width="3"/>
    <path d="M328 366 L472 366 Q604 520 626 614 Q400 688 174 614 Q196 520 328 366 Z" fill="${m}"/>
    <path d="M174 614 Q400 688 626 614 L630 640 Q400 716 170 640 Z" fill="${lighten(m, 0.25)}"/>
    ${Array.from({ length: 14 }, (_, i) => `<circle cx="${186 + i * 33}" cy="${652 + Math.sin(i / 13 * Math.PI) * 26}" r="14" fill="${lighten(m, 0.25)}"/>`).join('')}
    ${dots(250, 420, 300, 170, 46, 9, a, 0.5)}
    <path d="M400 370 L350 342 L350 398 Z M400 370 L450 342 L450 398 Z" fill="${s}"/><circle cx="400" cy="370" r="13" fill="${a}"/>
    <path d="M392 380 L372 432 M408 380 L428 432" stroke="${s}" stroke-width="8" stroke-linecap="round"/>`;
  },

  heels([m, s, a]) {
    return `<ellipse cx="450" cy="648" rx="230" ry="14" fill="#000" opacity=".08"/>
    <path d="M268 470 L308 482 L301 642 L288 642 Z" fill="${s}"/>
    <path d="M262 394 L268 470 Q352 482 432 600 Q452 632 502 638 L612 640 Q650 638 648 610 Q642 586 606 580 Q520 568 456 518 Q380 454 322 418 Q292 402 262 394 Z" fill="${m}"/>
    <path d="M268 470 Q352 482 432 600 Q452 632 502 638 L612 640" fill="none" stroke="${darken(s, 0.15)}" stroke-width="9" stroke-linecap="round"/>
    <path d="M268 404 Q300 412 330 432 Q392 472 458 528" fill="none" stroke="${a}" stroke-width="10" stroke-linecap="round" opacity=".9"/>
    <path d="M520 584 Q560 556 596 584" fill="none" stroke="${lighten(m, 0.35)}" stroke-width="6" stroke-linecap="round"/>
    <circle cx="470" cy="540" r="16" fill="${a}"/><circle cx="470" cy="540" r="7" fill="${lighten(a, 0.5)}"/>
    <path d="M300 430 Q360 470 420 560" fill="none" stroke="#fff" stroke-width="8" opacity=".25" stroke-linecap="round"/>`;
  },

  loafer([m, s, a]) {
    return `<ellipse cx="430" cy="640" rx="240" ry="14" fill="#000" opacity=".08"/>
    <path d="M218 566 Q212 500 258 480 L332 470 Q382 500 434 488 Q524 470 594 502 Q654 530 644 578 L634 604 L230 604 Q216 594 218 566 Z" fill="${m}"/>
    <rect x="222" y="598" width="424" height="26" rx="12" fill="${darken(m, 0.45)}"/>
    <rect x="228" y="618" width="80" height="14" rx="4" fill="${darken(m, 0.55)}"/>
    <path d="M434 492 Q504 524 604 520" fill="none" stroke="${lighten(m, 0.3)}" stroke-width="4" stroke-dasharray="8 8"/>
    <path d="M446 500 L548 496 L550 524 L452 530 Z" fill="${s}"/>
    <rect x="482" y="504" width="36" height="12" rx="6" fill="${a}"/>
    <path d="M270 500 Q340 480 400 500" fill="none" stroke="#fff" stroke-width="8" opacity=".18" stroke-linecap="round"/>`;
  },

  sneaker([m, s, a]) {
    const sole = lum(m) > 0.7 ? '#e9e5ea' : '#ffffff';
    return `<ellipse cx="430" cy="636" rx="250" ry="14" fill="#000" opacity=".08"/>
    <path d="M198 558 L622 558 Q668 558 662 594 Q656 622 620 622 L214 622 Q194 622 194 594 Z" fill="${sole}" stroke="#d9d1d6" stroke-width="3"/>
    <path d="M198 596 L660 596" stroke="${a}" stroke-width="8"/>
    <path d="M208 562 Q198 468 240 438 L302 428 Q332 470 382 452 L420 420 Q452 408 472 430 L522 470 Q602 490 642 530 Q656 546 652 562 Z" fill="${m}" stroke="${s}" stroke-width="3"/>
    <path d="M520 470 Q602 490 642 530 Q656 546 652 562 L560 562 Q560 510 520 470 Z" fill="${lighten(m, lum(m) > 0.7 ? -0.04 : 0.1)}"/>
    <path d="M292 528 Q420 462 566 520 Q432 500 298 552 Z" fill="${a}"/>
    ${[0, 1, 2, 3].map((i) => `<circle cx="${404 + i * 20}" cy="${452 + i * 14}" r="6" fill="${s}"/>`).join('')}
    ${[0, 1, 2].map((i) => `<path d="M${398 + i * 20} ${462 + i * 14} L${430 + i * 20} ${446 + i * 14}" stroke="${lum(m) > 0.7 ? '#4a4350' : '#fff'}" stroke-width="6" stroke-linecap="round"/>`).join('')}
    <rect x="214" y="452" width="22" height="70" rx="10" fill="${a}"/>
    <path d="M250 470 Q300 452 340 470" fill="none" stroke="#fff" stroke-width="7" opacity=".25" stroke-linecap="round"/>`;
  },

  handbag([m, s, a]) {
    return `<ellipse cx="400" cy="650" rx="230" ry="16" fill="#000" opacity=".08"/>
    <path d="M318 334 Q318 196 400 196 Q482 196 482 334" fill="none" stroke="${s}" stroke-width="24" stroke-linecap="round"/>
    <rect x="300" y="318" width="34" height="28" rx="6" fill="${a}"/><rect x="466" y="318" width="34" height="28" rx="6" fill="${a}"/>
    <path d="M238 334 L562 334 Q582 334 586 356 L612 602 Q614 632 584 632 L216 632 Q186 632 188 602 L214 356 Q218 334 238 334 Z" fill="${m}"/>
    <path d="M232 340 L568 340 L550 436 Q400 478 250 436 Z" fill="${s}"/>
    <path d="M246 352 L554 352 L540 428 Q400 466 260 428 Z" fill="none" stroke="${lighten(m, 0.3)}" stroke-width="3" stroke-dasharray="7 7"/>
    <rect x="378" y="430" width="44" height="38" rx="9" fill="${a}"/><rect x="390" y="440" width="20" height="18" rx="4" fill="${darken(a, 0.25)}"/>
    <path d="M220 600 Q400 616 580 600" fill="none" stroke="${lighten(m, 0.3)}" stroke-width="3" stroke-dasharray="7 7"/>
    <path d="M250 470 Q240 540 244 600" stroke="#fff" stroke-width="10" opacity=".16" fill="none" stroke-linecap="round"/>`;
  },

  tote([m, s, a]) {
    return `<ellipse cx="400" cy="656" rx="220" ry="14" fill="#000" opacity=".07"/>
    <path d="M300 320 Q306 150 400 150 Q494 150 500 320" fill="none" stroke="${s}" stroke-width="22" stroke-linecap="round"/>
    <path d="M226 304 L574 304 L604 642 L196 642 Z" fill="${m}"/>
    <rect x="226" y="304" width="348" height="28" fill="${s}"/>
    <path d="${heartPath(400, 466, 70)}" fill="${a}"/>
    <path d="M330 590 L470 590" stroke="${a}" stroke-width="10" stroke-linecap="round"/>
    ${sparkle(492, 404, 16, a)}${sparkle(300, 520, 10, a, 0.7)}`;
  },

  backpack([m, s, a]) {
    return `<ellipse cx="400" cy="660" rx="180" ry="14" fill="#000" opacity=".08"/>
    <path d="M356 204 Q400 158 444 204" fill="none" stroke="${s}" stroke-width="16" stroke-linecap="round"/>
    <rect x="248" y="196" width="304" height="446" rx="96" fill="${m}"/>
    <path d="M270 300 Q400 236 530 300" fill="none" stroke="${a}" stroke-width="5" stroke-dasharray="10 6"/>
    <rect x="286" y="418" width="228" height="190" rx="44" fill="${s}"/>
    <path d="M300 470 L500 470" stroke="${a}" stroke-width="5" stroke-dasharray="10 6"/>
    <rect x="378" y="440" width="44" height="18" rx="6" fill="${a}"/>
    <rect x="482" y="276" width="14" height="40" rx="5" fill="${a}"/>
    <rect x="234" y="360" width="18" height="120" rx="8" fill="${s}"/><rect x="548" y="360" width="18" height="120" rx="8" fill="${s}"/>
    <path d="M280 260 Q266 360 272 440" stroke="#fff" stroke-width="12" opacity=".16" fill="none" stroke-linecap="round"/>`;
  },

  clutch([m, s, a]) {
    return `<ellipse cx="400" cy="590" rx="220" ry="14" fill="#000" opacity=".08"/>
    <path d="M266 340 Q400 150 534 340" fill="none" stroke="${a}" stroke-width="8" stroke-dasharray="10 9" stroke-linecap="round"/>
    <rect x="216" y="332" width="368" height="236" rx="44" fill="${m}"/>
    <path d="M222 348 L578 348 Q566 430 400 480 Q234 430 222 348 Z" fill="${s}"/>
    ${Array.from({ length: 13 }, (_, i) => { const t = i / 12; const x = 228 + t * 344; const y = 350 + Math.sin(t * Math.PI) * 126; return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="10" fill="#fffaf2"/><circle cx="${(x - 3).toFixed(1)}" cy="${(y - 3).toFixed(1)}" r="3" fill="#fff"/>`; }).join('')}
    <circle cx="400" cy="480" r="20" fill="${a}"/><circle cx="400" cy="480" r="9" fill="${lighten(a, 0.5)}"/>
    ${sparkle(520, 520, 12, '#fff', 0.8)}`;
  },

  wallet([m, s, a]) {
    return `<ellipse cx="410" cy="584" rx="200" ry="14" fill="#000" opacity=".08"/>
    <rect x="226" y="316" width="340" height="252" rx="30" fill="${s}"/>
    <rect x="248" y="270" width="96" height="70" rx="8" fill="${a}" transform="rotate(-8 296 305)"/>
    <rect x="318" y="262" width="96" height="70" rx="8" fill="${lighten(a, 0.35)}" transform="rotate(4 366 297)"/>
    <rect x="246" y="296" width="336" height="252" rx="30" fill="${m}"/>
    <rect x="262" y="312" width="304" height="220" rx="22" fill="none" stroke="${lighten(m, 0.35)}" stroke-width="3" stroke-dasharray="8 7"/>
    <rect x="470" y="388" width="112" height="70" rx="18" fill="${s}"/><circle cx="508" cy="423" r="10" fill="${a}"/>
    <path d="M280 340 Q272 420 278 500" stroke="#fff" stroke-width="10" opacity=".14" fill="none" stroke-linecap="round"/>`;
  },

  watch([m, s, a]) {
    const dial = lum(a) > 0.75 ? '#ffffff' : '#1e1b22';
    const ink = dial === '#ffffff' ? '#2a2530' : a;
    const g = id('g');
    let marks = '';
    for (let i = 0; i < 12; i++) marks += `<rect x="396" y="${i % 3 === 0 ? 312 : 318}" width="8" height="${i % 3 === 0 ? 22 : 12}" rx="3" fill="${ink}" transform="rotate(${i * 30} 400 400)"/>`;
    return `<defs><radialGradient id="${g}" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="${lighten(m, 0.35)}"/><stop offset="1" stop-color="${m}"/></radialGradient></defs>
    <path d="M352 150 L448 150 L438 298 L362 298 Z" fill="${s}"/><path d="M362 502 L438 502 L448 662 L352 662 Z" fill="${s}"/>
    ${[0, 1, 2].map((i) => `<circle cx="400" cy="${568 + i * 28}" r="6" fill="${darken(s, 0.3)}"/>`).join('')}
    <circle cx="400" cy="400" r="128" fill="url(#${g})"/>
    <circle cx="400" cy="400" r="110" fill="none" stroke="${lighten(m, 0.45)}" stroke-width="4"/>
    <rect x="522" y="386" width="22" height="28" rx="5" fill="${m}"/>
    <circle cx="400" cy="400" r="102" fill="${dial}"/>
    ${marks}
    <circle cx="368" cy="430" r="20" fill="none" stroke="${ink}" stroke-width="3" opacity=".5"/><circle cx="432" cy="430" r="20" fill="none" stroke="${ink}" stroke-width="3" opacity=".5"/>
    <rect x="395" y="338" width="10" height="66" rx="5" fill="${ink}" transform="rotate(-58 400 400)"/>
    <rect x="396" y="314" width="8" height="90" rx="4" fill="${ink}" transform="rotate(64 400 400)"/>
    <rect x="399" y="320" width="3" height="100" rx="1.5" fill="#d6246e" transform="rotate(158 400 400)"/>
    <circle cx="400" cy="400" r="10" fill="${m}"/><circle cx="400" cy="400" r="4" fill="${dial}"/>
    <path d="M330 330 Q350 304 382 296" fill="none" stroke="#fff" stroke-width="7" opacity=".35" stroke-linecap="round"/>`;
  },

  smartwatch([m, s, a]) {
    return `<rect x="340" y="140" width="120" height="160" rx="26" fill="${m}"/><rect x="340" y="500" width="120" height="170" rx="26" fill="${m}"/>
    ${[0, 1, 2].map((i) => `<circle cx="400" cy="${580 + i * 26}" r="6" fill="${darken(m, 0.35)}"/>`).join('')}
    <rect x="292" y="262" width="216" height="276" rx="58" fill="#2a2530"/>
    <rect x="304" y="274" width="192" height="252" rx="48" fill="#0e0c10"/>
    <rect x="506" y="330" width="14" height="44" rx="6" fill="#4a4350"/>
    <circle cx="400" cy="400" r="78" fill="none" stroke="#2a2530" stroke-width="12"/>
    <path d="M400 322 A78 78 0 1 1 330 434" fill="none" stroke="${a}" stroke-width="12" stroke-linecap="round"/>
    <text x="400" y="408" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="44" font-weight="700" fill="#ffffff">10:09</text>
    <path d="${heartPath(400, 446, 12)}" fill="${a}"/>
    <text x="400" y="364" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="16" fill="#b9b1bd">MON 27</text>
    <path d="M326 300 Q340 284 362 280" fill="none" stroke="#fff" stroke-width="6" opacity=".25" stroke-linecap="round"/>`;
  },

  necklace([m, s, a], o = {}) {
    let beads = '';
    for (let i = 0; i <= 34; i++) {
      const t = i / 34;
      const x = (1 - t) * (1 - t) * 236 + 2 * (1 - t) * t * 400 + t * t * 564;
      const y = (1 - t) * (1 - t) * 196 + 2 * (1 - t) * t * 640 + t * t * 196;
      beads += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${i % 2 ? 7 : 9}" fill="${i % 2 ? lighten(m, 0.2) : m}"/>`;
    }
    const heart = /heart/.test(o.slug || '');
    const pendant = heart
      ? `<path d="M400 420 L400 440" stroke="${m}" stroke-width="5"/><path d="${heartPath(400, 486, 52)}" fill="${m}"/><path d="${heartPath(400, 484, 34)}" fill="${a}"/>${sparkle(384, 470, 8, '#fff')}`
      : `<circle cx="400" cy="458" r="46" fill="${m}"/><circle cx="400" cy="458" r="28" fill="${a}"/>${Array.from({ length: 10 }, (_, i) => { const ang = i / 10 * Math.PI * 2; return `<circle cx="${(400 + Math.cos(ang) * 46).toFixed(1)}" cy="${(458 + Math.sin(ang) * 46).toFixed(1)}" r="9" fill="${lighten(m, 0.3)}"/>`; }).join('')}
         ${[-40, 0, 40].map((dx) => `<path d="M${400 + dx} ${dx === 0 ? 506 : 496} l0 30" stroke="${m}" stroke-width="4"/><path d="M${400 + dx} ${dx === 0 ? 546 : 536} q-12 18 0 30 q12 -12 0 -30z" fill="${a}"/>`).join('')}
         ${sparkle(388, 448, 8, '#fff')}`;
    return `${beads}${pendant}`;
  },

  earrings([m, s, a], o = {}) {
    const pearl = /pearl/.test(o.slug || '');
    const one = (x) => pearl
      ? `<path d="M${x - 8} 240 Q${x - 10} 200 ${x + 8} 206 Q${x + 24} 214 ${x} 262" fill="none" stroke="${s}" stroke-width="6" stroke-linecap="round"/>
         <circle cx="${x}" cy="272" r="16" fill="${s}"/><path d="M${x} 288 L${x} 356" stroke="${s}" stroke-width="5"/>
         <circle cx="${x}" cy="420" r="62" fill="${m}"/><circle cx="${x - 20}" cy="398" r="16" fill="#fff" opacity=".85"/><circle cx="${x + 18}" cy="446" r="22" fill="${darken(m, 0.06)}" opacity=".6"/>
         <rect x="${x - 18}" y="350" width="36" height="16" rx="6" fill="${s}"/>`
      : `<path d="M${x - 8} 210 Q${x - 10} 170 ${x + 8} 176 Q${x + 24} 184 ${x} 232" fill="none" stroke="${m}" stroke-width="6" stroke-linecap="round"/>
         <circle cx="${x}" cy="248" r="22" fill="${m}"/><circle cx="${x}" cy="248" r="12" fill="${a}"/>
         <path d="M${x} 270 L${x} 300" stroke="${m}" stroke-width="6"/>
         <path d="M${x - 70} 450 Q${x - 66} 316 ${x} 300 Q${x + 66} 316 ${x + 70} 450 Z" fill="${m}"/>
         ${dots(x - 50, 340, 100, 90, 22, 4, darken(m, 0.25), 0.6)}
         <ellipse cx="${x}" cy="450" rx="74" ry="16" fill="${s}"/>
         ${Array.from({ length: 9 }, (_, i) => `<path d="M${x - 64 + i * 16} 462 l0 26" stroke="${m}" stroke-width="3"/><circle cx="${x - 64 + i * 16}" cy="498" r="9" fill="#fffaf2" stroke="#e5dfd5" stroke-width="2"/>`).join('')}
         ${sparkle(x - 28, 360, 9, '#fff')}`;
    return one(304) + one(496);
  },

  bangles([m, s, a]) {
    let out = '';
    for (let i = 0; i < 5; i++) {
      const cy = 330 + i * 46;
      const col = i % 2 ? a : m;
      out += `<ellipse cx="400" cy="${cy}" rx="176" ry="66" fill="none" stroke="${darken(col, 0.18)}" stroke-width="26"/>
      <ellipse cx="400" cy="${cy - 3}" rx="176" ry="66" fill="none" stroke="${col}" stroke-width="20"/>`;
      for (let k = 0; k < 9; k++) {
        const ang = Math.PI * (0.12 + k * 0.095);
        out += `<circle cx="${(400 + Math.cos(ang) * 176).toFixed(1)}" cy="${(cy - 3 + Math.sin(ang) * 66).toFixed(1)}" r="5" fill="${i % 2 ? lighten(m, 0.4) : '#fff'}"/>`;
      }
    }
    return `<ellipse cx="400" cy="640" rx="200" ry="16" fill="#000" opacity=".07"/>${out}${sparkle(250, 290, 12, '#fff')}${sparkle(560, 520, 10, '#fff')}`;
  },

  ring([m, s, a]) {
    const g = id('g');
    return `<defs><linearGradient id="${g}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset=".5" stop-color="${a}"/><stop offset="1" stop-color="${darken(a, 0.2)}"/></linearGradient></defs>
    <ellipse cx="400" cy="636" rx="160" ry="14" fill="#000" opacity=".07"/>
    <circle cx="400" cy="478" r="142" fill="none" stroke="${darken(m, 0.2)}" stroke-width="34"/>
    <circle cx="400" cy="474" r="142" fill="none" stroke="${m}" stroke-width="28"/>
    <path d="M300 400 Q330 360 380 346" fill="none" stroke="#fff" stroke-width="8" opacity=".5" stroke-linecap="round"/>
    <path d="M360 340 L380 300 M440 340 L420 300" stroke="${m}" stroke-width="10" stroke-linecap="round"/>
    <path d="M326 252 L474 252 L506 284 L294 284 Z" fill="url(#${g})"/>
    <path d="M294 284 L506 284 L400 372 Z" fill="${a}"/>
    <path d="M326 252 L356 284 L400 252 L444 284 L474 252 M356 284 L400 372 L444 284" fill="none" stroke="#fff" stroke-width="3" opacity=".7"/>
    ${sparkle(530, 230, 22, '#fff')}${sparkle(270, 300, 14, '#fff')}${sparkle(560, 330, 10, a)}`;
  },

  sunglasses([m, s, a]) {
    const g = id('g');
    const lens = (flip) => `<path d="M206 362 Q214 326 266 326 L362 338 Q390 344 384 382 Q372 456 300 460 Q222 460 208 412 Q200 388 206 362 Z" fill="url(#${g})" stroke="${m}" stroke-width="12" ${flip ? 'transform="translate(800 0) scale(-1 1)"' : ''}/>`;
    return `<defs><linearGradient id="${g}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}" stop-opacity=".9"/><stop offset="1" stop-color="#1e1b22"/></linearGradient></defs>
    <ellipse cx="400" cy="560" rx="230" ry="14" fill="#000" opacity=".07"/>
    <path d="M200 356 L150 346 M600 356 L650 346" stroke="${m}" stroke-width="12" stroke-linecap="round"/>
    ${lens(false)}${lens(true)}
    <path d="M382 372 Q400 352 418 372" fill="none" stroke="${m}" stroke-width="12" stroke-linecap="round"/>
    <path d="M236 352 L282 342 L246 420 Z M564 352 L518 342 L554 420 Z" fill="#fff" opacity=".22"/>`;
  },

  cap([m, s, a]) {
    return `<ellipse cx="430" cy="560" rx="260" ry="16" fill="#000" opacity=".07"/>
    <path d="M216 486 Q226 298 400 288 Q566 288 594 452 L594 486 Z" fill="${m}"/>
    <path d="M400 290 Q330 380 300 486 M400 290 Q472 380 492 486" fill="none" stroke="${darken(m, 0.15)}" stroke-width="4"/>
    <path d="M560 470 Q700 466 712 522 Q650 548 540 524 Z" fill="${darken(m, 0.12)}"/>
    <rect x="214" y="472" width="382" height="22" rx="8" fill="${s}"/>
    <ellipse cx="400" cy="292" rx="20" ry="8" fill="${darken(m, 0.2)}"/>
    <path d="${heartPath(430, 396, 26)}" fill="${a}"/>
    <circle cx="320" cy="360" r="6" fill="${darken(m, 0.2)}"/><circle cx="490" cy="350" r="6" fill="${darken(m, 0.2)}"/>
    <path d="M260 420 Q280 340 340 310" fill="none" stroke="#fff" stroke-width="8" opacity=".2" stroke-linecap="round"/>`;
  },

  belt([m, s, a]) {
    return `<path d="M200 430 C330 330 470 530 600 430 L690 430" fill="none" stroke="${m}" stroke-width="72"/>
    <path d="M200 430 C330 330 470 530 600 430 L690 430" fill="none" stroke="${lighten(m, 0.3)}" stroke-width="3" stroke-dasharray="9 8"/>
    ${[612, 638, 664].map((x) => `<circle cx="${x}" cy="430" r="7" fill="${darken(m, 0.45)}"/>`).join('')}
    <rect x="118" y="372" width="96" height="116" rx="16" fill="none" stroke="${a}" stroke-width="16"/>
    <path d="M166 430 L236 430" stroke="${a}" stroke-width="9" stroke-linecap="round"/>
    <rect x="232" y="392" width="24" height="76" rx="6" fill="${darken(m, 0.2)}"/>
    <path d="M128 384 L128 420" stroke="#fff" stroke-width="6" opacity=".5" stroke-linecap="round"/>`;
  },

  lipstick([m, s, a]) {
    return `<ellipse cx="410" cy="648" rx="190" ry="14" fill="#000" opacity=".08"/>
    <g transform="rotate(20 520 552)"><rect x="474" y="452" width="94" height="196" rx="14" fill="#1e1b22"/><rect x="474" y="452" width="94" height="22" fill="${a}"/></g>
    <rect x="318" y="438" width="116" height="206" rx="14" fill="#1e1b22"/>
    <rect x="318" y="426" width="116" height="24" rx="6" fill="${a}"/>
    <rect x="334" y="328" width="84" height="104" rx="6" fill="${a}"/>
    <rect x="334" y="328" width="84" height="104" rx="6" fill="#fff" opacity=".14"/>
    <path d="M342 332 L342 232 Q342 212 362 202 L410 176 Q418 172 418 182 L418 332 Z" fill="${m}"/>
    <path d="M356 318 L356 238" stroke="#fff" stroke-width="8" opacity=".3" stroke-linecap="round"/>
    <path d="M330 470 L330 620" stroke="#fff" stroke-width="7" opacity=".14" stroke-linecap="round"/>`;
  },

  nailpolish([m, s, a]) {
    return `<ellipse cx="400" cy="640" rx="140" ry="12" fill="#000" opacity=".08"/>
    <rect x="364" y="210" width="72" height="210" rx="14" fill="${s}"/>
    <rect x="352" y="402" width="96" height="30" rx="8" fill="${darken(s, 0.2)}"/>
    <path d="M330 432 L470 432 Q500 432 500 470 L500 590 Q500 630 460 630 L340 630 Q300 630 300 590 L300 470 Q300 432 330 432 Z" fill="${m}"/>
    <path d="M326 470 Q318 540 330 600" stroke="#fff" stroke-width="12" opacity=".35" fill="none" stroke-linecap="round"/>
    <rect x="352" y="510" width="96" height="40" rx="8" fill="#fff" opacity=".85"/><path d="${heartPath(400, 528, 9)}" fill="${m}"/>`;
  },

  perfume([m, s, a]) {
    const g = id('g');
    return `<defs><linearGradient id="${g}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${lighten(m, 0.3)}"/><stop offset="1" stop-color="${m}"/></linearGradient></defs>
    <ellipse cx="400" cy="652" rx="170" ry="14" fill="#000" opacity=".08"/>
    <path d="M300 340 L500 340 Q536 340 536 376 L536 604 Q536 640 500 640 L300 640 Q264 640 264 604 L264 376 Q264 340 300 340 Z" fill="url(#${g})" opacity=".95"/>
    <path d="M286 380 L514 380 L514 600 Q514 618 496 618 L304 618 Q286 618 286 600 Z" fill="${darken(m, 0.06)}" opacity=".35"/>
    <rect x="370" y="300" width="60" height="44" rx="6" fill="${a}"/>
    <path d="M336 300 L464 300 L490 238 L400 196 L310 238 Z" fill="${s}"/>
    <path d="M336 300 L400 240 L464 300 M310 238 L400 240 L490 238" fill="none" stroke="#fff" stroke-width="3" opacity=".45"/>
    <rect x="322" y="456" width="156" height="96" rx="12" fill="#fff" opacity=".9"/>
    <path d="M350 490 L450 490" stroke="${a}" stroke-width="7" stroke-linecap="round"/><path d="M366 516 L434 516" stroke="${s}" stroke-width="5" stroke-linecap="round" opacity=".7"/>
    <path d="${heartPath(400, 536, 7)}" fill="${a}"/>
    <rect x="282" y="370" width="18" height="230" rx="9" fill="#fff" opacity=".32"/>`;
  },

  serum([m, s, a]) {
    return `<ellipse cx="400" cy="656" rx="130" ry="12" fill="#000" opacity=".08"/>
    <rect x="374" y="184" width="52" height="128" rx="26" fill="#1e1b22"/>
    <rect x="358" y="300" width="84" height="56" rx="8" fill="#2a2530"/>
    <path d="M338 356 L462 356 Q486 356 486 384 L486 616 Q486 646 456 646 L344 646 Q314 646 314 616 L314 384 Q314 356 338 356 Z" fill="${m}" opacity=".92"/>
    <rect x="334" y="452" width="132" height="132" rx="12" fill="${a}"/>
    <circle cx="400" cy="504" r="30" fill="none" stroke="${m}" stroke-width="8"/><path d="M412 486 A20 20 0 1 0 412 522" fill="none" stroke="${m}" stroke-width="8" stroke-linecap="round"/>
    <path d="M360 556 L440 556" stroke="${m}" stroke-width="6" stroke-linecap="round" opacity=".7"/>
    <rect x="328" y="380" width="14" height="236" rx="7" fill="#fff" opacity=".35"/>`;
  },

  creamjar([m, s, a]) {
    const rose = (x, y) => `<circle cx="${x}" cy="${y}" r="26" fill="${m}"/><path d="M${x - 12} ${y} q12 -18 24 0 q-12 16 -24 0" fill="none" stroke="${darken(m, 0.2)}" stroke-width="4"/><circle cx="${x}" cy="${y}" r="7" fill="${darken(m, 0.2)}"/>`;
    return `<ellipse cx="400" cy="626" rx="190" ry="14" fill="#000" opacity=".08"/>
    <rect x="246" y="420" width="308" height="198" rx="34" fill="${m}"/>
    <rect x="246" y="470" width="308" height="94" fill="#fff" opacity=".92"/>
    ${rose(318, 516)}<path d="M350 506 L470 506" stroke="${a}" stroke-width="8" stroke-linecap="round"/><path d="M350 532 L440 532" stroke="${s}" stroke-width="6" stroke-linecap="round" opacity=".8"/>
    <rect x="234" y="350" width="332" height="84" rx="22" fill="${a}"/>
    ${Array.from({ length: 15 }, (_, i) => `<path d="M${254 + i * 20} 362 l0 60" stroke="${darken(a, 0.18)}" stroke-width="3" opacity=".6"/>`).join('')}
    <rect x="262" y="440" width="16" height="160" rx="8" fill="#fff" opacity=".3"/>`;
  },

  candle([m, s, a]) {
    const g = id('g');
    return `<defs><radialGradient id="${g}"><stop offset="0" stop-color="#ffd86b" stop-opacity=".7"/><stop offset="1" stop-color="#ffd86b" stop-opacity="0"/></radialGradient></defs>
    <circle cx="400" cy="280" r="120" fill="url(#${g})"/>
    <ellipse cx="400" cy="646" rx="170" ry="14" fill="#000" opacity=".08"/>
    <rect x="276" y="352" width="248" height="284" rx="26" fill="#ffffff" opacity=".55" stroke="#e8dde3" stroke-width="4"/>
    <rect x="290" y="378" width="220" height="244" rx="18" fill="${m}"/>
    <ellipse cx="400" cy="380" rx="110" ry="16" fill="${lighten(m, 0.25)}"/>
    <rect x="304" y="470" width="192" height="94" rx="10" fill="#fff" opacity=".92"/>
    <path d="M340 502 L460 502" stroke="${a}" stroke-width="8" stroke-linecap="round"/><path d="M356 528 L444 528" stroke="${s}" stroke-width="5" stroke-linecap="round" opacity=".8"/>
    <path d="M400 380 L400 332" stroke="#2a2530" stroke-width="5"/>
    <path d="M400 236 Q438 292 400 334 Q362 292 400 236 Z" fill="#ff9f43"/>
    <path d="M400 270 Q420 302 400 326 Q380 302 400 270 Z" fill="#ffe08a"/>
    <rect x="290" y="390" width="14" height="220" rx="7" fill="#fff" opacity=".3"/>`;
  },

  mug([m, s, a]) {
    return `<ellipse cx="410" cy="652" rx="190" ry="14" fill="#000" opacity=".08"/>
    <path d="M330 290 q-20 -30 0 -60 q20 -30 0 -60 M400 280 q-20 -30 0 -60 q20 -30 0 -60 M470 290 q-20 -30 0 -60 q20 -30 0 -60" fill="none" stroke="#b9aeb6" stroke-width="7" stroke-linecap="round" opacity=".55"/>
    <path d="M514 384 Q626 384 622 474 Q618 566 504 566" fill="none" stroke="${s}" stroke-width="36" stroke-linecap="round"/>
    <path d="M258 330 L522 330 L506 612 Q502 642 470 642 L310 642 Q278 642 274 612 Z" fill="${m}"/>
    <ellipse cx="390" cy="330" rx="132" ry="24" fill="${s}"/><ellipse cx="390" cy="332" rx="116" ry="17" fill="#6b3e26"/>
    <path d="${heartPath(390, 480, 54)}" fill="${a}"/>
    <rect x="290" y="368" width="16" height="230" rx="8" fill="#fff" opacity=".25"/>`;
  },

  notebook([m, s, a]) {
    const flower = (x, y, r, c) => Array.from({ length: 5 }, (_, i) => { const ang = i / 5 * Math.PI * 2; return `<circle cx="${(x + Math.cos(ang) * r).toFixed(1)}" cy="${(y + Math.sin(ang) * r).toFixed(1)}" r="${r * 0.8}" fill="${c}"/>`; }).join('') + `<circle cx="${x}" cy="${y}" r="${r * 0.6}" fill="${a}"/>`;
    return `<ellipse cx="400" cy="648" rx="190" ry="14" fill="#000" opacity=".08"/>
    <rect x="262" y="214" width="306" height="416" rx="16" fill="#fff" stroke="#e8dde3" stroke-width="4"/>
    <rect x="240" y="202" width="306" height="416" rx="18" fill="${m}"/>
    <rect x="240" y="202" width="44" height="416" rx="18" fill="${s}"/>
    <rect x="478" y="202" width="16" height="416" fill="${darken(m, 0.35)}" opacity=".7"/>
    <path d="M330 612 L330 690 L346 672 L362 690 L362 612 Z" fill="${a}"/>
    ${flower(380, 330, 20, lighten(m, 0.35))}${flower(430, 400, 14, '#fff')}${flower(340, 430, 12, lighten(m, 0.5))}
    <rect x="320" y="500" width="140" height="56" rx="10" fill="#fff" opacity=".9"/><path d="M344 528 L436 528" stroke="${s}" stroke-width="7" stroke-linecap="round"/>`;
  },

  bottle([m, s, a]) {
    return `<ellipse cx="400" cy="664" rx="130" ry="12" fill="#000" opacity=".08"/>
    <path d="M372 176 Q400 128 428 176" fill="none" stroke="#2a2530" stroke-width="10"/>
    <rect x="348" y="170" width="104" height="74" rx="18" fill="#2a2530"/>
    <rect x="360" y="240" width="80" height="30" rx="6" fill="${darken(m, 0.2)}"/>
    <rect x="298" y="262" width="204" height="392" rx="72" fill="${m}"/>
    <rect x="298" y="420" width="204" height="90" fill="${darken(m, 0.1)}"/>
    <path d="${heartPath(400, 462, 22)}" fill="${a}"/>
    <rect x="322" y="300" width="18" height="320" rx="9" fill="#fff" opacity=".3"/>`;
  },

  giftbox([m, s, a]) {
    return `<ellipse cx="400" cy="646" rx="200" ry="14" fill="#000" opacity=".08"/>
    <rect x="240" y="388" width="320" height="248" rx="12" fill="${m}"/>
    <rect x="220" y="338" width="360" height="72" rx="12" fill="${s}"/>
    <rect x="380" y="338" width="40" height="298" fill="${a}"/>
    <rect x="240" y="490" width="320" height="34" fill="${a}" opacity=".85"/>
    <ellipse cx="346" cy="306" rx="60" ry="34" fill="${a}" transform="rotate(-24 346 306)"/>
    <ellipse cx="454" cy="306" rx="60" ry="34" fill="${a}" transform="rotate(24 454 306)"/>
    <ellipse cx="346" cy="306" rx="30" ry="14" fill="${darken(a, 0.2)}" transform="rotate(-24 346 306)"/>
    <ellipse cx="454" cy="306" rx="30" ry="14" fill="${darken(a, 0.2)}" transform="rotate(24 454 306)"/>
    <circle cx="400" cy="330" r="22" fill="${darken(a, 0.12)}"/>
    <path d="M384 346 L350 400 M416 346 L450 400" stroke="${a}" stroke-width="14" stroke-linecap="round"/>
    ${sparkle(210, 300, 16, a)}${sparkle(600, 380, 12, a)}${sparkle(580, 260, 9, '#fff')}
    <circle cx="250" cy="250" r="6" fill="${m}"/><circle cx="560" cy="300" r="5" fill="${s}"/><circle cx="620" cy="460" r="6" fill="${a}"/>`;
  },

  bouquet([m, s, a]) {
    const rose = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${m}"/><circle cx="${x}" cy="${y}" r="${r * 0.68}" fill="${darken(m, 0.12)}"/><path d="M${x - r * 0.4} ${y} q${r * 0.4} ${-r * 0.55} ${r * 0.8} 0 q${-r * 0.4} ${r * 0.45} ${-r * 0.6} 0" fill="none" stroke="${lighten(m, 0.35)}" stroke-width="4"/><circle cx="${x}" cy="${y}" r="${r * 0.18}" fill="${lighten(m, 0.3)}"/>`;
    const leaf = (x, y, rot) => `<ellipse cx="${x}" cy="${y}" rx="34" ry="14" fill="#3f8f5a" transform="rotate(${rot} ${x} ${y})"/>`;
    return `${leaf(286, 400, -30)}${leaf(514, 400, 30)}${leaf(330, 300, -60)}${leaf(470, 300, 60)}
    ${rose(400, 286, 48)}${rose(326, 340, 44)}${rose(474, 340, 44)}${rose(360, 410, 42)}${rose(440, 410, 42)}${rose(290, 420, 34)}${rose(510, 420, 34)}
    <path d="M286 430 L514 430 L424 700 L376 700 Z" fill="${a}"/>
    <path d="M266 408 L400 704 L534 408 Q400 470 266 408 Z" fill="${lighten(a, 0.4)}"/>
    <path d="M360 620 L440 620" stroke="${m}" stroke-width="20" stroke-linecap="round"/>
    <path d="M400 620 L370 660 M400 620 L430 660" stroke="${m}" stroke-width="10" stroke-linecap="round"/>`;
  },

  teddy([m, s, a]) {
    const lt = lighten(m, 0.4);
    return `<ellipse cx="400" cy="672" rx="190" ry="14" fill="#000" opacity=".08"/>
    <circle cx="300" cy="226" r="50" fill="${m}"/><circle cx="500" cy="226" r="50" fill="${m}"/>
    <circle cx="300" cy="226" r="26" fill="${lt}"/><circle cx="500" cy="226" r="26" fill="${lt}"/>
    <ellipse cx="400" cy="512" rx="134" ry="150" fill="${m}"/>
    <ellipse cx="400" cy="530" rx="84" ry="100" fill="${lt}"/>
    <ellipse cx="320" cy="634" rx="56" ry="40" fill="${m}"/><ellipse cx="480" cy="634" rx="56" ry="40" fill="${m}"/>
    <ellipse cx="320" cy="640" rx="30" ry="22" fill="${lt}"/><ellipse cx="480" cy="640" rx="30" ry="22" fill="${lt}"/>
    <circle cx="400" cy="306" r="110" fill="${m}"/>
    <ellipse cx="400" cy="344" rx="50" ry="38" fill="${lt}"/>
    <ellipse cx="400" cy="326" rx="17" ry="12" fill="#2a1a10"/>
    <path d="M400 338 L400 356 M386 362 Q400 372 414 362" fill="none" stroke="#2a1a10" stroke-width="5" stroke-linecap="round"/>
    <circle cx="358" cy="290" r="10" fill="#2a1a10"/><circle cx="442" cy="290" r="10" fill="#2a1a10"/>
    <circle cx="361" cy="287" r="3" fill="#fff"/><circle cx="445" cy="287" r="3" fill="#fff"/>
    <circle cx="336" cy="330" r="14" fill="${a}" opacity=".25"/><circle cx="464" cy="330" r="14" fill="${a}" opacity=".25"/>
    <path d="${heartPath(400, 486, 58)}" fill="${a}"/>${sparkle(380, 466, 9, '#fff')}
    <ellipse cx="304" cy="480" rx="40" ry="64" fill="${m}" transform="rotate(35 304 480)"/>
    <ellipse cx="496" cy="480" rx="40" ry="64" fill="${m}" transform="rotate(-35 496 480)"/>`;
  },

  cushion([m, s, a]) {
    const petal = (cx, cy, r, n, c) => Array.from({ length: n }, (_, i) => { const ang = i / n * Math.PI * 2; return `<ellipse cx="${(cx + Math.cos(ang) * r).toFixed(1)}" cy="${(cy + Math.sin(ang) * r).toFixed(1)}" rx="${r * 0.62}" ry="${r * 0.34}" fill="${c}" transform="rotate(${(ang * 180 / Math.PI).toFixed(1)} ${(cx + Math.cos(ang) * r).toFixed(1)} ${(cy + Math.sin(ang) * r).toFixed(1)})"/>`; }).join('');
    return `<ellipse cx="400" cy="620" rx="210" ry="16" fill="#000" opacity=".08"/>
    <path d="M226 252 Q400 222 574 252 Q606 400 574 566 Q400 596 226 566 Q194 400 226 252 Z" fill="${m}"/>
    <path d="M226 252 Q400 222 574 252 Q606 400 574 566 Q400 596 226 566 Q194 400 226 252 Z" fill="none" stroke="${s}" stroke-width="8"/>
    <path d="M250 274 Q400 250 550 274 Q578 400 550 544 Q400 568 250 544 Q222 400 250 274 Z" fill="none" stroke="${a}" stroke-width="3" stroke-dasharray="6 8"/>
    ${petal(400, 404, 46, 8, a)}<circle cx="400" cy="404" r="24" fill="${s}"/><circle cx="400" cy="404" r="10" fill="${a}"/>
    <ellipse cx="320" cy="490" rx="30" ry="12" fill="#3f8f5a" transform="rotate(-30 320 490)"/><ellipse cx="480" cy="320" rx="30" ry="12" fill="#3f8f5a" transform="rotate(-30 480 320)"/>
    <path d="M262 300 Q252 400 262 500" stroke="#fff" stroke-width="10" opacity=".18" fill="none" stroke-linecap="round"/>`;
  },

  vase([m, s, a]) {
    return `<ellipse cx="400" cy="652" rx="150" ry="14" fill="#000" opacity=".08"/>
    <path d="M400 316 Q380 220 330 170 M400 316 Q420 230 470 186 M400 316 Q400 220 406 150" fill="none" stroke="#3f8f5a" stroke-width="6" stroke-linecap="round"/>
    ${[[330, 170], [470, 186], [406, 150], [356, 214], [446, 226]].map(([x, y]) => `<ellipse cx="${x}" cy="${y}" rx="22" ry="11" fill="#5aa874" transform="rotate(-35 ${x} ${y})"/>`).join('')}
    <path d="M338 644 Q284 560 296 470 Q308 400 360 368 L360 330 Q360 308 382 308 L418 308 Q440 308 440 330 L440 368 Q492 400 504 470 Q516 560 462 644 Z" fill="${m}"/>
    <rect x="352" y="306" width="96" height="22" rx="10" fill="${darken(m, 0.15)}"/>
    <path d="M318 470 Q360 430 400 470 Q440 510 482 470" fill="none" stroke="${a}" stroke-width="8" stroke-linecap="round"/>
    <path d="M314 540 Q358 500 400 540 Q442 580 486 540" fill="none" stroke="${a}" stroke-width="8" stroke-linecap="round"/>
    ${dots(330, 584, 140, 20, 28, 6, a, 0.9)}
    <path d="M322 430 Q306 520 336 610" stroke="#fff" stroke-width="12" opacity=".22" fill="none" stroke-linecap="round"/>`;
  },

  truck([m, s, a]) {
    return `<ellipse cx="400" cy="616" rx="280" ry="14" fill="#000" opacity=".08"/>
    <rect x="150" y="330" width="330" height="240" rx="22" fill="${m}"/>
    <path d="M480 400 L590 400 Q614 400 628 420 L666 480 Q676 494 676 512 L676 570 L480 570 Z" fill="${s}"/>
    <path d="M500 420 L582 420 Q596 420 604 432 L634 480 L500 480 Z" fill="#cfe8ff"/>
    <rect x="150" y="540" width="526" height="30" rx="10" fill="${darken(s, 0.2)}"/>
    <circle cx="260" cy="582" r="44" fill="#2a2530"/><circle cx="260" cy="582" r="18" fill="#d9d1d6"/>
    <circle cx="586" cy="582" r="44" fill="#2a2530"/><circle cx="586" cy="582" r="18" fill="#d9d1d6"/>
    <path d="${heartPath(316, 440, 42)}" fill="${a}"/>
    <path d="M90 380 L130 380 M70 430 L130 430 M100 480 L130 480" stroke="${m}" stroke-width="10" stroke-linecap="round" opacity=".5"/>`;
  },
};

/* ------------------------------ scenes ------------------------------ */
function itemSvg(type, palette, opts = {}) {
  const fn = ITEMS[type] || ITEMS.giftbox;
  return fn(palette, opts);
}

/** Square product image (800×800). variant: 1 main, 2 alternate colour, 3 close-up with pattern. */
// Very light or very dark items get a soft brand-pink stage instead of a white/grey one.
const stageTint = (c) => (lum(c) > 0.8 || lum(c) < 0.3 ? '#e27aa6' : c);

function productImage(type, palette, variant = 1, opts = {}) {
  const m = stageTint(palette[0]);
  const bgA = lighten(m, 0.9);
  const bgB = '#ffffff';
  const g = id('bg');
  const p = id('pt');
  let bg;
  let transform = '';
  if (variant === 1) {
    bg = `<defs><linearGradient id="${g}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${bgA}"/><stop offset="1" stop-color="${bgB}"/></linearGradient></defs>
      <rect width="800" height="800" fill="url(#${g})"/>
      <circle cx="400" cy="420" r="300" fill="${lighten(m, 0.82)}"/>
      <circle cx="400" cy="420" r="300" fill="none" stroke="#fff" stroke-width="10" opacity=".6"/>
      ${sparkle(140, 150, 18, '#fff', 0.9)}${sparkle(670, 210, 12, lighten(m, 0.5), 0.9)}${sparkle(660, 660, 16, '#fff', 0.8)}`;
  } else if (variant === 2) {
    bg = `<defs><radialGradient id="${g}" cx=".3" cy=".25" r="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#fbeef4"/></radialGradient></defs>
      <rect width="800" height="800" fill="url(#${g})"/>
      <path d="M0 610 Q200 540 400 600 T800 580 L800 800 L0 800 Z" fill="${lighten(m, 0.86)}"/>
      <circle cx="660" cy="150" r="90" fill="${lighten(m, 0.8)}"/><circle cx="120" cy="250" r="46" fill="#f9c4d9" opacity=".5"/>`;
    transform = 'rotate(-5 400 420) translate(0 -6)';
  } else {
    bg = `<defs><pattern id="${p}" width="40" height="40" patternUnits="userSpaceOnUse"><circle cx="20" cy="20" r="3" fill="${lighten(m, 0.55)}" opacity=".6"/></pattern></defs>
      <rect width="800" height="800" fill="#fffafc"/><rect width="800" height="800" fill="url(#${p})"/>
      <rect x="40" y="40" width="720" height="720" rx="36" fill="none" stroke="${lighten(m, 0.6)}" stroke-width="4" stroke-dasharray="14 12"/>`;
    transform = 'translate(400 430) scale(1.22) translate(-400 -420)';
  }
  const tag = variant === 3
    ? `<g transform="translate(560 690)"><rect width="200" height="56" rx="28" fill="#16131a"/><path d="${heartPath(36, 26, 12)}" fill="#ec4c8e"/><text x="58" y="36" font-family="Arial, Helvetica, sans-serif" font-size="22" font-weight="700" fill="#ffffff">InayaCorner</text></g>`
    : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 800" width="800" height="800">${bg}<g transform="${transform}">${itemSvg(type, palette, opts)}</g>${tag}</svg>`;
}

/** Category tile (square, transparent-friendly). */
function categoryImage(type, palette) {
  const m = stageTint(palette[0]);
  const g = id('cg');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240" width="240" height="240">
  <defs><radialGradient id="${g}" cx=".35" cy=".3" r=".9"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="${lighten(m, 0.78)}"/></radialGradient></defs>
  <rect width="240" height="240" fill="url(#${g})"/>
  <g transform="translate(120 128) scale(.27) translate(-400 -420)">${itemSvg(type, palette)}</g></svg>`;
}

module.exports = { ITEMS, itemSvg, productImage, categoryImage, sparkle, heartPath, lighten, darken, mix, dots, id };
