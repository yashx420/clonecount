// Drawing helpers: rubber stamps, the seven-segment counter, the barcode,
// the README badge and the shareable bill image. No network.

import { formatIN, hash32 } from './engine.js';

export const STAMP_INK = {
  copy: '#5a39c6', seen: '#c5241b', partial: '#b26a00', common: '#b26a00',
  clear: '#157a3c', fork: '#5d6470', skip: '#5d6470', original: '#157a3c', fail: '#c5241b', specimen: '#c5241b',
};

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** Shared SVG filter that makes flat shapes look like rubber-stamp ink. Put once in the page. */
export function inkDefs() {
  return `<svg class="defs" width="0" height="0" aria-hidden="true" focusable="false"><defs>
<filter id="ink" x="-5%" y="-10%" width="110%" height="120%" color-interpolation-filters="sRGB">
<feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="4" result="grain"/>
<feDisplacementMap in="SourceGraphic" in2="grain" scale="1.8" xChannelSelector="R" yChannelSelector="G" result="rough"/>
<feTurbulence type="fractalNoise" baseFrequency="0.03 0.05" numOctaves="3" seed="11" result="blotch"/>
<feColorMatrix in="blotch" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -3.3 2.65" result="wear"/>
<feColorMatrix in="grain" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -5 4.1" result="pin"/>
<feComposite in="wear" in2="pin" operator="in" result="mask"/>
<feComposite in="rough" in2="mask" operator="in"/>
</filter></defs></svg>`;
}

/** Rectangular rubber stamp. lines: one or two lines of text. */
export function rectStamp(lines, color, { sub = '', filter = true } = {}) {
  const longest = Math.max(...lines.map((l) => l.length), sub.length * 0.55);
  const w = Math.max(190, Math.round(longest * 19.5 + 44));
  const lineH = 34;
  const h = 26 + lines.length * lineH + (sub ? 22 : 0);
  const text = lines.map((l, i) => `<text x="${w / 2}" y="${24 + (i + 1) * lineH - 8}" text-anchor="middle" font-size="31" font-weight="800" letter-spacing="1.5" textLength="${Math.min(w - 40, l.length * 19.5)}" lengthAdjust="spacingAndGlyphs">${esc(l)}</text>`).join('');
  const subT = sub ? `<text x="${w / 2}" y="${h - 14}" text-anchor="middle" font-size="13.5" font-weight="700" letter-spacing="1.2">${esc(sub)}</text>` : '';
  return `<svg class="stamp" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${esc(lines.join(' ') + (sub ? ', ' + sub : ''))}" style="color:${color}">
<g fill="none" stroke="currentColor" ${filter ? 'filter="url(#ink)"' : ''}>
<rect x="4" y="4" width="${w - 8}" height="${h - 8}" rx="9" stroke-width="5"/>
<rect x="12" y="12" width="${w - 24}" height="${h - 24}" rx="4" stroke-width="1.6"/>
<g fill="currentColor" stroke="none" font-family="'Anek Latin','Arial Narrow',Arial,sans-serif" style="font-stretch:75%">${text}${subT}</g>
</g></svg>`;
}

/** Round seal, used for the "original" verdict. */
export function roundStamp(top, mid, bottom, color, { ring = 'CLONECOUNT · COUNTED IN YOUR BROWSER ·', filter = true, id = 'r' } = {}) {
  const pid = `arc-${id}`;
  return `<svg class="stamp stamp--round" viewBox="0 0 220 220" width="220" height="220" role="img" aria-label="${esc([top, mid, bottom].filter(Boolean).join(' '))}" style="color:${color}">
<defs><path id="${pid}" d="M110,110 m-84,0 a84,84 0 1,1 168,0 a84,84 0 1,1 -168,0"/></defs>
<g fill="none" stroke="currentColor" ${filter ? 'filter="url(#ink)"' : ''}>
<circle cx="110" cy="110" r="104" stroke-width="5"/><circle cx="110" cy="110" r="96" stroke-width="1.6"/><circle cx="110" cy="110" r="66" stroke-width="1.6"/>
<g fill="currentColor" stroke="none" font-family="'Anek Latin','Arial Narrow',Arial,sans-serif">
<text font-size="14.5" font-weight="700" letter-spacing="2.6"><textPath href="#${pid}" startOffset="1%">${esc(ring)}</textPath></text>
<text x="110" y="${mid ? 98 : 106}" text-anchor="middle" font-size="29" font-weight="800" letter-spacing="1" style="font-stretch:75%">${esc(top)}</text>
${mid ? `<text x="110" y="122" text-anchor="middle" font-size="16" font-weight="700" letter-spacing="1.4" style="font-stretch:75%">${esc(mid)}</text>` : ''}
${bottom ? `<text x="110" y="${mid ? 143 : 130}" text-anchor="middle" font-size="12.5" font-weight="600" letter-spacing="1">${esc(bottom)}</text>` : ''}
</g></g></svg>`;
}

/* ------------------------------------------------------- seven segments */

//            a
//          f   b
//            g
//          e   c
//            d
const SEGMENTS = {
  a: '6,2 26,2 22,6 10,6', b: '28,4 28,24 24,22 24,8', c: '28,28 28,48 24,44 24,30',
  d: '6,50 26,50 22,46 10,46', e: '4,28 4,48 8,44 8,30', f: '4,4 4,24 8,22 8,8',
  g: '7,26 10,24 22,24 25,26 22,28 10,28',
};
const DIGITS = { 0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abfgcd', '-': 'g', ' ': '' };

/** Seven-segment readout as an SVG string. value: number or string. */
export function sevenSegment(value, digits = 7) {
  let s = typeof value === 'number' ? String(Math.min(value, 10 ** digits - 1)) : String(value);
  s = s.slice(-digits).padStart(digits, ' ');
  let out = `<svg class="seg" viewBox="0 0 ${digits * 36} 52" role="img" aria-label="${esc(s.trim() || '0')}">`;
  [...s].forEach((ch, i) => {
    const on = DIGITS[ch] ?? '';
    out += `<g transform="translate(${i * 36 + 2},0) skewX(-5)">`;
    for (const k of 'abcdefg') out += `<polygon class="${on.includes(k) ? 'on' : 'off'}" points="${SEGMENTS[k]}"/>`;
    out += '</g>';
  });
  return out + '</svg>';
}

/** Barcode-looking strip derived from a string. Decorative. */
export function barcode(seed, bars = 46) {
  let h = hash32(seed);
  let out = '';
  for (let i = 0; i < bars; i++) {
    h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0;
    const w = 1 + (h % 4);
    out += `<i style="width:${w}px;margin-right:${1 + ((h >>> 3) % 3)}px"></i>`;
  }
  return out;
}

/* --------------------------------------------------------------- badge */

/**
 * Self-contained SVG for a README: the "original" stamp with the repo's numbers on it.
 * GitHub shows it as an image with whatever fonts the viewer has, so every line is pinned to a
 * width with textLength, and it sits on its own paper so it reads on light and dark pages.
 */
export function badgeSVG({ repo, commits, days, date }) {
  const sub = commits != null ? `${formatIN(commits)} COMMITS · ${formatIN(days)} DAYS` : 'CLICK TO RE-CHECK';
  const line2 = `0% MATCH WITH KNOWN TUTORIALS · ${sub}`;
  const line3 = date ? `CLONECOUNT · ${date}` : 'CLONECOUNT';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="380" height="104" viewBox="0 0 380 104" role="img" aria-label="CloneCount: original, seen and verified. ${esc(sub)}">
<title>CloneCount: no match with known tutorial projects${repo ? `. ${esc(repo)}` : ''}</title>
<g transform="rotate(-1.5 190 52)">
<rect x="6" y="8" width="368" height="88" rx="12" fill="#f7f8f3"/>
<g fill="none" stroke="#157a3c">
<rect x="10.5" y="12.5" width="359" height="79" rx="9" stroke-width="5"/>
<rect x="18" y="20" width="344" height="64" rx="4" stroke-width="1.6"/>
</g>
<g fill="#157a3c" font-family="'Arial Narrow','Helvetica Neue',Arial,sans-serif" text-anchor="middle">
<text x="190" y="50" font-size="26" font-weight="800" textLength="314" lengthAdjust="spacingAndGlyphs">ORIGINAL · SEEN &amp; VERIFIED</text>
<text x="190" y="67" font-size="12.5" font-weight="700" textLength="${Math.min(322, Math.round(line2.length * 6.5))}" lengthAdjust="spacingAndGlyphs">${esc(line2)}</text>
<text x="190" y="79" font-size="9" font-weight="600" textLength="${Math.round(line3.length * 6.1)}" lengthAdjust="spacingAndGlyphs">${esc(line3)}</text>
</g></g></svg>`;
}

/* --------------------------------------------------------- share image */

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

function fit(ctx, text, maxW) {
  if (ctx.measureText(text).width <= maxW) return text;
  let t = text;
  while (t.length > 3 && ctx.measureText(t + '...').width > maxW) t = t.slice(0, -1);
  return t + '...';
}

function drawStamp(ctx, cx, cy, lines, color, angle, scale = 1) {
  // Drawn on its own canvas first, so the speckle eats into the ink and not into the paper below.
  const font = "800 44px 'Anek Latin', 'Arial Narrow', Arial, sans-serif";
  ctx.save(); ctx.font = font;
  const w = Math.ceil(Math.max(...lines.map((l) => ctx.measureText(l).width)) + 70);
  ctx.restore();
  const h = 40 + lines.length * 50;
  const pad = 8;
  const off = document.createElement('canvas');
  off.width = w + pad * 2; off.height = h + pad * 2;
  const o = off.getContext('2d');
  o.translate(off.width / 2, off.height / 2);
  o.font = font; o.strokeStyle = color; o.fillStyle = color;
  o.lineWidth = 7; roundRect(o, -w / 2, -h / 2, w, h, 12); o.stroke();
  o.lineWidth = 2; roundRect(o, -w / 2 + 11, -h / 2 + 11, w - 22, h - 22, 6); o.stroke();
  o.textAlign = 'center'; o.textBaseline = 'middle';
  lines.forEach((l, i) => o.fillText(l, 0, (i - (lines.length - 1) / 2) * 50 + 3));
  o.globalCompositeOperation = 'destination-out';
  let s = hash32(lines.join(''));
  for (let i = 0; i < 260; i++) {
    s = Math.imul(s ^ (s >>> 13), 1274126177) >>> 0;
    const px = ((s % 1000) / 1000 - 0.5) * w, py = (((s >>> 10) % 1000) / 1000 - 0.5) * h;
    o.globalAlpha = 0.55; o.beginPath(); o.arc(px, py, 0.8 + ((s >>> 20) % 3), 0, 6.3); o.fill();
  }
  ctx.save();
  ctx.translate(cx, cy); ctx.rotate(angle); ctx.scale(scale, scale);
  ctx.globalAlpha = 0.86;
  ctx.drawImage(off, -off.width / 2, -off.height / 2);
  ctx.restore();
}

/**
 * Draw the bill as a 1080 x 1350 image for sharing. Returns a canvas.
 * bill: { login, items:[{name, what, qty, tag, verdict}], summary, stampLines, stampColor, date, url, specimen }
 */
export async function drawShareImage(bill) {
  const W = 1080, H = 1350;
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (document.fonts && document.fonts.load) {
    await Promise.all(["400 80px Shrikhand", "700 30px 'Courier Prime'", "400 30px 'Courier Prime'", "800 40px 'Anek Latin'"].map((f) => document.fonts.load(f).catch(() => {})));
  }
  // Cutting mat.
  ctx.fillStyle = '#1c6a4d'; ctx.fillRect(0, 0, W, H);
  for (let x = 0; x <= W; x += 30) { ctx.fillStyle = x % 150 === 0 ? 'rgba(255,255,255,.2)' : 'rgba(255,255,255,.1)'; ctx.fillRect(x, 0, 1.5, H); }
  for (let y = 0; y <= H; y += 30) { ctx.fillStyle = y % 150 === 0 ? 'rgba(255,255,255,.2)' : 'rgba(255,255,255,.1)'; ctx.fillRect(0, y, W, 1.5); }

  // Signboard.
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = 30; ctx.shadowOffsetY = 14;
  ctx.fillStyle = '#f7c600'; roundRect(ctx, 60, 48, W - 120, 210, 10); ctx.fill();
  ctx.restore();
  ctx.strokeStyle = '#16130a'; ctx.lineWidth = 5; roundRect(ctx, 60, 48, W - 120, 210, 10); ctx.stroke();
  ctx.lineWidth = 2.5; roundRect(ctx, 74, 62, W - 148, 182, 5); ctx.stroke();
  ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  ctx.font = "400 118px Shrikhand, 'Cooper Black', Georgia, serif";
  ctx.fillStyle = '#16130a'; ctx.fillText('CloneCount', W / 2 + 8, 176);
  ctx.fillStyle = '#1b3e9b'; ctx.fillText('CloneCount', W / 2 + 5, 173);
  ctx.fillStyle = '#d1261c'; ctx.fillText('CloneCount', W / 2, 168);
  ctx.font = "800 27px 'Anek Latin', Arial, sans-serif"; ctx.fillStyle = '#16130a';
  ctx.fillText('COPIES COUNTED WHILE YOU WAIT', W / 2, 222);

  // Paper.
  const px = 150, py = 300, pw = W - 300, ph = 920;
  ctx.save();
  ctx.translate(W / 2, py + ph / 2); ctx.rotate(-0.012); ctx.translate(-W / 2, -(py + ph / 2));
  ctx.shadowColor = 'rgba(0,0,0,.4)'; ctx.shadowBlur = 36; ctx.shadowOffsetY = 18;
  ctx.fillStyle = '#f7f8f3';
  ctx.beginPath(); ctx.moveTo(px, py);
  for (let x = px; x < px + pw; x += 26) { ctx.lineTo(x + 13, py - 11); ctx.lineTo(x + 26, py); }
  ctx.lineTo(px + pw, py + ph);
  for (let x = px + pw; x > px; x -= 26) { ctx.lineTo(x - 13, py + ph + 11); ctx.lineTo(x - 26, py + ph); }
  ctx.closePath(); ctx.fill();
  ctx.shadowColor = 'transparent';

  const L = px + 44, R = px + pw - 44;
  let y = py + 62;
  ctx.fillStyle = '#17191c'; ctx.textAlign = 'center';
  ctx.font = "700 40px 'Courier Prime', 'Courier New', monospace"; ctx.fillText('CLONECOUNT', W / 2, y); y += 34;
  ctx.font = "400 22px 'Courier Prime', 'Courier New', monospace"; ctx.fillText('PHOTOCOPY & PROJECT REPORTS', W / 2, y); y += 40;
  const rule = () => { ctx.save(); ctx.setLineDash([7, 7]); ctx.strokeStyle = '#4b4f55'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(L, y); ctx.lineTo(R, y); ctx.stroke(); ctx.restore(); };
  rule(); y += 40;
  ctx.textAlign = 'left'; ctx.font = "700 28px 'Courier Prime', 'Courier New', monospace";
  ctx.fillText(fit(ctx, `CUSTOMER  @${bill.login}`, R - L - 190), L, y);
  ctx.textAlign = 'right'; ctx.font = "400 24px 'Courier Prime', 'Courier New', monospace"; ctx.fillText(bill.date, R, y); y += 26;
  rule(); y += 38;
  ctx.font = "700 21px 'Courier Prime', 'Courier New', monospace"; ctx.fillStyle = '#4b4f55';
  ctx.textAlign = 'left'; ctx.fillText('PARTICULARS', L, y); ctx.textAlign = 'right'; ctx.fillText('COPIES', R, y); y += 42;

  // Show as many lines as leave room for the four total rows above the footer.
  const lastRule = py + ph - 250;
  let fits = Math.min(6, bill.items.length);
  while (fits > 1 && y + fits * 70 + (fits < bill.items.length ? 36 : 0) > lastRule) fits--;
  const shown = bill.items.slice(0, fits);
  for (const it of shown) {
    ctx.fillStyle = '#17191c'; ctx.textAlign = 'right'; ctx.font = "700 29px 'Courier Prime', 'Courier New', monospace";
    const qty = it.qty; const qw = ctx.measureText(qty).width;
    ctx.fillText(qty, R, y);
    ctx.textAlign = 'left'; ctx.fillText(fit(ctx, it.name, R - L - qw - 30), L, y); y += 30;
    ctx.font = "400 21px 'Courier Prime', 'Courier New', monospace"; ctx.fillStyle = STAMP_INK[it.verdict] || '#4b4f55';
    ctx.fillText(fit(ctx, `${it.tag}  ${it.what}`, R - L), L, y); y += 40;
  }
  if (bill.items.length > shown.length) {
    ctx.fillStyle = '#4b4f55'; ctx.font = "400 22px 'Courier Prime', 'Courier New', monospace";
    ctx.fillText(`... and ${bill.items.length - shown.length} more`, L, y); y += 36;
  }
  y = Math.max(y, py + ph - 300);
  rule(); y += 42;
  const s = bill.summary;
  const row = (label, val, bold) => {
    ctx.fillStyle = '#17191c'; ctx.font = `${bold ? 700 : 400} ${bold ? 31 : 25}px 'Courier Prime', 'Courier New', monospace`;
    ctx.textAlign = 'left'; ctx.fillText(label, L, y); ctx.textAlign = 'right'; ctx.fillText(val, R, y); y += bold ? 44 : 35;
  };
  row('PROJECTS COUNTED', String(s.counted));
  row('SEEN BEFORE', String(s.seenBefore));
  row('NO MATCH FOUND', String(s.clear));
  row('COPIES IN CIRCULATION', formatIN(s.copies), true);
  ctx.textAlign = 'center'; ctx.font = "400 21px 'Courier Prime', 'Courier New', monospace"; ctx.fillStyle = '#4b4f55';
  ctx.fillText('Projects once cloned will not be taken back.', W / 2, py + ph - 52);
  ctx.fillText('Thank you. Visit again.', W / 2, py + ph - 24);
  drawStamp(ctx, px + pw - 250, py + ph - 330, bill.stampLines, bill.stampColor, -0.17, 1);
  if (bill.specimen) drawStamp(ctx, W / 2, py + 330, ['SPECIMEN'], 'rgba(197,36,27,.55)', -0.5, 2.2);
  ctx.restore();

  ctx.textAlign = 'center'; ctx.fillStyle = '#eef6f0'; ctx.font = "700 28px 'Anek Latin', Arial, sans-serif";
  ctx.fillText(fit(ctx, `Get yours counted: ${bill.url}`, W - 120), W / 2, H - 50);
  return canvas;
}
