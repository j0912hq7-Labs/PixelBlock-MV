// px.js — PixelBlock MV software pixel framebuffer. Runs in the browser AND in Node (no DOM needed), so every pixel layer
// (captions, player panel, MG cues, transitions) can be drawn and checked headless.
//
// Rules of the pixel layers (logical grid): logical resolution = frame / U (U = whole pixels), binary alpha (0 or 255, fades are Bayer
// dither, never alpha ramps), palette colours from pix.js, integer coordinates, no scaling of drawn
// things (sprites may be drawn at integer multiples only), pure functions of time (use mulberry32 for randomness).
//
//   const P = new Px(320, 180);               // landscape layer, U = 6
//   P.rect(10, 10, 40, 8, '#EABF83');  P.text('안녕', 12, 12, atlas, { color: '#FFF8EC', shadow: '#0b1426' });
//   P.toCanvas(canvas);                        // browser: putImageData; CSS makes the canvas W x H with image-rendering: pixelated

const HEX = new Map();
export function rgba(c, a) {
  if (Array.isArray(c)) return [c[0] | 0, c[1] | 0, c[2] | 0, c.length > 3 ? c[3] | 0 : (a ?? 255)];
  if (typeof c === 'number') return [(c >> 16) & 255, (c >> 8) & 255, c & 255, a ?? 255];
  let v = HEX.get(c);
  if (!v) {
    const s = String(c).replace('#', '');
    v = s.length === 3 ? [parseInt(s[0] + s[0], 16), parseInt(s[1] + s[1], 16), parseInt(s[2] + s[2], 16), 255]
      : [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16), s.length >= 8 ? parseInt(s.slice(6, 8), 16) : 255];
    HEX.set(c, v);
  }
  return a == null ? v : [v[0], v[1], v[2], a];
}
export const hex = ([r, g, b]) => '#' + [r, g, b].map(x => Math.max(0, Math.min(255, x | 0)).toString(16).padStart(2, '0')).join('');
export function mix(a, b, t) { const A = rgba(a), B = rgba(b); return [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t, 255].map(Math.round); }

// 4x4 ordered-dither thresholds 0..15 (level L shows a pixel when BAYER4[y&3][x&3] < L; L = 0 hides, 16 shows all)
export const BAYER4 = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]];
export const bayer = (x, y, level) => BAYER4[y & 3][x & 3] < level;

export class Px {
  constructor(w, h) { this.w = w | 0; this.h = h | 0; this.data = new Uint8ClampedArray(this.w * this.h * 4); }
  clear() { this.data.fill(0); return this; }
  fill(c) { const [r, g, b, a] = rgba(c); for (let i = 0; i < this.data.length; i += 4) { this.data[i] = r; this.data[i + 1] = g; this.data[i + 2] = b; this.data[i + 3] = a; } return this; }
  clone() { const p = new Px(this.w, this.h); p.data.set(this.data); return p; }
  inside(x, y) { return x >= 0 && y >= 0 && x < this.w && y < this.h; }
  get(x, y) { if (!this.inside(x, y)) return [0, 0, 0, 0]; const i = (y * this.w + x) * 4; const d = this.data; return [d[i], d[i + 1], d[i + 2], d[i + 3]]; }
  set(x, y, c) {
    x |= 0; y |= 0;
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return this;
    const [r, g, b, a] = Array.isArray(c) && c.length > 3 ? c : rgba(c); if (a === 0) return this;
    const i = (y * this.w + x) * 4, d = this.data;
    if (a === 255) { d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = 255; return this; }
    const da = d[i + 3] / 255, sa = a / 255, oa = sa + da * (1 - sa);     // "over" for the rare partial alpha (panels never use it)
    d[i] = (r * sa + d[i] * da * (1 - sa)) / oa; d[i + 1] = (g * sa + d[i + 1] * da * (1 - sa)) / oa; d[i + 2] = (b * sa + d[i + 2] * da * (1 - sa)) / oa; d[i + 3] = oa * 255;
    return this;
  }
  erase(x, y) { x |= 0; y |= 0; if (this.inside(x, y)) this.data[(y * this.w + x) * 4 + 3] = 0; return this; }
  rect(x, y, w, h, c) { const col = rgba(c); x |= 0; y |= 0; for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, col); return this; }
  frame(x, y, w, h, c, th = 1) { this.rect(x, y, w, th, c); this.rect(x, y + h - th, w, th, c); this.rect(x, y + th, th, h - 2 * th, c); this.rect(x + w - th, y + th, th, h - 2 * th, c); return this; }
  hline(x0, x1, y, c) { if (x1 < x0) [x0, x1] = [x1, x0]; return this.rect(x0, y, x1 - x0 + 1, 1, c); }
  vline(x, y0, y1, c) { if (y1 < y0) [y0, y1] = [y1, y0]; return this.rect(x, y0, 1, y1 - y0 + 1, c); }
  line(x0, y0, x1, y1, c) {                                                  // Bresenham, 1 pixel wide
    x0 |= 0; y0 |= 0; x1 |= 0; y1 |= 0; const col = rgba(c);
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1; let err = dx + dy;
    for (;;) { this.set(x0, y0, col); if (x0 === x1 && y0 === y1) break; const e2 = 2 * err; if (e2 >= dy) { err += dy; x0 += sx; } if (e2 <= dx) { err += dx; y0 += sy; } }
    return this;
  }
  polyline(pts, c) { for (let i = 0; i + 1 < pts.length; i++) this.line(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], c); return this; }
  disc(cx, cy, r, c) { const col = rgba(c), R = r * r + r * 0.8; for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (x * x + y * y <= R) this.set(cx + x, cy + y, col); return this; }
  ring(cx, cy, r, c, th = 1) { const col = rgba(c), R = r * r + r * 0.8, r2 = (r - th) * (r - th) + (r - th) * 0.8; for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) { const d = x * x + y * y; if (d <= R && d > r2) this.set(cx + x, cy + y, col); } return this; }
  ringArc(cx, cy, r, c, u, th = 1, start = -90) {                            // ring drawn clockwise from `start` degrees, u in 0..1 (trim path)
    const col = rgba(c), R = r * r + r * 0.8, r2 = (r - th) * (r - th) + (r - th) * 0.8;
    for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) {
      const d = x * x + y * y; if (d > R || d <= r2) continue;
      let a = (Math.atan2(y, x) * 180 / Math.PI - start + 720) % 360; if (a / 360 <= u) this.set(cx + x, cy + y, col);
    }
    return this;
  }
  poly(pts, c) {                                                             // even-odd scanline fill
    const col = rgba(c); let y0 = Infinity, y1 = -Infinity; for (const p of pts) { y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
    for (let y = Math.ceil(y0); y <= Math.floor(y1); y++) {
      const xs = []; for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; if ((a[1] <= y && b[1] > y) || (b[1] <= y && a[1] > y)) xs.push(a[0] + (y - a[1]) / (b[1] - a[1]) * (b[0] - a[0])); }
      xs.sort((p, q) => p - q); for (let i = 0; i + 1 < xs.length; i += 2) for (let x = Math.round(xs[i]); x < Math.round(xs[i + 1]); x++) this.set(x, y, col);
    }
    return this;
  }
  // ordered-dither fill: level 0..16 is the fraction of pixels shown (fades are dither, never alpha)
  dither(x, y, w, h, c, level) { const col = rgba(c); for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (bayer(x + i, y + j, level)) this.set(x + i, y + j, col); return this; }
  // sprite = { w, h, data: RGBA } (see sprite()) ; o = { flipX, flipY, tint (colour for every opaque pixel), dither (0..16), mask: (x, y) => bool }
  blit(spr, x, y, o = {}) {
    x |= 0; y |= 0; const tint = o.tint != null ? rgba(o.tint) : null;
    for (let j = 0; j < spr.h; j++) for (let i = 0; i < spr.w; i++) {
      const sx = o.flipX ? spr.w - 1 - i : i, sy = o.flipY ? spr.h - 1 - j : j, k = (sy * spr.w + sx) * 4, d = spr.data;
      if (d[k + 3] === 0) continue;
      if (o.dither != null && !bayer(x + i, y + j, o.dither)) continue;
      if (o.mask && !o.mask(x + i, y + j)) continue;
      this.set(x + i, y + j, tint ? tint : [d[k], d[k + 1], d[k + 2], d[k + 3]]);
    }
    return this;
  }
  // integer-multiple sprite drawing (k = 1, 2, 3 ...); never fractional
  blitK(spr, x, y, k = 1, o = {}) { if (k === 1) return this.blit(spr, x, y, o); return this.blit(upscale(spr, k), x, y, o); }
  // composite another layer (binary alpha) at an offset
  over(src, dx = 0, dy = 0, o = {}) { return this.blit({ w: src.w, h: src.h, data: src.data }, dx, dy, o); }
  // 1-bit bitmap { w, h, rows: ['..##..', ...] } in one colour
  bits(bmp, x, y, c, o = {}) {
    const col = rgba(c);
    for (let j = 0; j < bmp.rows.length; j++) { const row = bmp.rows[j]; for (let i = 0; i < row.length; i++) if (row[i] === '#') { if (o.mask && !o.mask(x + i, y + j)) continue; this.set(x + i, y + j, col); } }
    return this;
  }
  // text from a baked atlas (scripts/bake_pixelfont.py): font = { native, asc, desc, space, glyphs: { ch: { w, oy, rows: [...] } } }
  // o = { color, shadow: colour | { color, dx, dy }, outline: colour, spacing = 1, k = 1, mask, cell } ; returns the advance width in logical pixels
  text(str, x, y, font, o = {}) {
    const k = o.k ?? 1, sp = o.spacing ?? 1, col = rgba(o.color ?? '#ffffff');
    const sh = o.shadow ? (typeof o.shadow === 'object' && !Array.isArray(o.shadow) ? o.shadow : { color: o.shadow, dx: 1, dy: 1 }) : null;
    const passes = [];
    if (o.outline) for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) passes.push({ c: o.outline, dx, dy });
    if (sh) passes.push({ c: sh.color, dx: sh.dx ?? 1, dy: sh.dy ?? 1 });
    passes.push({ c: col, dx: 0, dy: 0 });
    let adv = 0; const chars = [...String(str)];
    for (const ch of chars) {
      const g = font.glyphs[ch] ?? font.glyphs['?'] ?? null;
      if (ch === ' ') { adv += (font.space ?? Math.round(font.native / 2)) * k + sp * k; continue; }
      if (!g) { adv += font.native * k + sp * k; continue; }
      for (const p of passes) {
        const pc = rgba(p.c);
        for (let j = 0; j < g.rows.length; j++) { const row = g.rows[j]; for (let i = 0; i < row.length; i++) if (row[i] === '#') {
          const gx = x + adv + i * k + p.dx * k, gy = y + (j + (g.oy ?? 0)) * k + p.dy * k;
          if (o.mask && !o.mask(gx, gy)) continue;
          for (let b = 0; b < k; b++) for (let a = 0; a < k; a++) this.set(gx + a, gy + b, pc);
        } }
      }
      adv += g.w * k + sp * k;
    }
    return adv - sp * k;
  }
  toCanvas(canvas) { const ctx = canvas.getContext('2d'); ctx.putImageData(new ImageData(this.data, this.w, this.h), 0, 0); return canvas; }
}

export function textWidth(str, font, o = {}) {
  const k = o.k ?? 1, sp = o.spacing ?? 1; let adv = 0;
  for (const ch of [...String(str)]) { if (ch === ' ') { adv += (font.space ?? Math.round(font.native / 2)) * k + sp * k; continue; } const g = font.glyphs[ch] ?? font.glyphs['?']; adv += (g ? g.w : font.native) * k + sp * k; }
  return Math.max(0, adv - sp * k);
}

// build a sprite from palette-indexed rows: sprite(['.aa.', 'abba'], { a: '#fff', b: '#000' })  ('.' = transparent)
export function sprite(rows, pal) {
  const h = rows.length, w = Math.max(...rows.map(r => r.length)), data = new Uint8ClampedArray(w * h * 4);
  for (let j = 0; j < h; j++) for (let i = 0; i < rows[j].length; i++) { const ch = rows[j][i]; if (ch === '.' || ch === ' ') continue; const c = rgba(pal[ch] ?? '#ff00ff'); const k = (j * w + i) * 4; data[k] = c[0]; data[k + 1] = c[1]; data[k + 2] = c[2]; data[k + 3] = c[3]; }
  return { w, h, data };
}
export function upscale(spr, k) {
  const w = spr.w * k, h = spr.h * k, data = new Uint8ClampedArray(w * h * 4);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const s = (((j / k) | 0) * spr.w + ((i / k) | 0)) * 4, d = (j * w + i) * 4; data[d] = spr.data[s]; data[d + 1] = spr.data[s + 1]; data[d + 2] = spr.data[s + 2]; data[d + 3] = spr.data[s + 3]; }
  return { w, h, data };
}
export function spriteOf(px) { return { w: px.w, h: px.h, data: px.data }; }

// helper for pages: a canvas of logical size, CSS-sized to the frame, nearest-neighbour scaling
export function mountLayer(canvas, W, H, U) {
  const lw = Math.floor(W / U), lh = Math.floor(H / U);
  canvas.width = lw; canvas.height = lh;
  canvas.style.cssText = `position:absolute;left:0;top:0;width:${W}px;height:${H}px;image-rendering:pixelated;image-rendering:crisp-edges;`;
  return new Px(lw, lh);
}
