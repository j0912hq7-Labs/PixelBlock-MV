// pix.js — PixelBlock MV pixel stage core: a fast opaque framebuffer (extends Px, so every graphics module can still draw into it),
// the master palette, palette swaps (time of day) and dithered light. Browser AND Node, pure functions, no DOM.
//
// One grid for everything: U = 6 frame pixels per logical pixel in BOTH orientations (landscape 320 x 180, portrait 180 x 320).
// Never mix pixel sizes inside a frame: close-ups are integer zooms of the whole picture (see film.js camera), not bigger sprites.
import { Px, rgba, BAYER4, bayer } from './px.js';
export { BAYER4, bayer, rgba };
export const U = 6;

// ---------------------------------------------------------------- master palette (hue-shifted ramps, dark -> light)
export const C = {
  ink: '#1a1423', ink2: '#2b2238',
  n0: '#12101f', n1: '#1d1b38', n2: '#2a2b55', n3: '#3d4478', n4: '#5a6aa3', n5: '#8a9fd0', n6: '#c3d3f0',
  w0: '#3a2029', w1: '#5c3230', w2: '#8a4b36', w3: '#b8703f', w4: '#dd9a55', w5: '#f3c98a',
  s0: '#a85a4a', s1: '#e39a78', s2: '#ffcfa4', s3: '#ffe6c7',
  r0: '#5e1a2e', r1: '#a12c3d', r2: '#e04b4b', r3: '#ff8a6b',
  p0: '#7a2d5c', p1: '#c04f83', p2: '#f58aae', p3: '#ffc6d3',
  y0: '#a8621f', y1: '#e79a32', y2: '#ffcb55', y3: '#fff0a8',
  g0: '#163a37', g1: '#27604a', g2: '#4a9157', g3: '#8cc463', g4: '#cfe58a',
  t0: '#123b4d', t1: '#1e6673', t2: '#35a09a', t3: '#7fdcc0',
  b0: '#1f3a7a', b1: '#3567b8', b2: '#5aa4e6', b3: '#a6dcf7',
  v0: '#3b2460', v1: '#654099', v2: '#9a73d1', v3: '#cfb4f2',
  k0: '#2a2a33', k1: '#4a4b57', k2: '#777985', k3: '#a9acb3', k4: '#d8d9d6', k5: '#f6f4ea', wh: '#ffffff',
  // emissive: never changed by a palette swap (lamps, neon, screens, moon)
  e0: '#ffe9a3', e1: '#fff7dc', e2: '#ff6f91', e3: '#5ff0e0', e4: '#ff9d3c', e5: '#9dff8a', e6: '#86b8ff', e7: '#ff4d5e',
};
export const EMISSIVE = ['e0', 'e1', 'e2', 'e3', 'e4', 'e5', 'e6', 'e7'];
export const col = c => (typeof c === 'string' && c[0] !== '#' ? C[c] ?? '#ff00ff' : c);

const U32 = new Map();
export function u32(c) {                                                       // colour name | '#hex' -> little-endian ABGR
  let v = U32.get(c); if (v !== undefined) return v;
  const [r, g, b] = rgba(col(c)); v = ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0; U32.set(c, v); return v;
}
const EM = new Set(EMISSIVE.map(u32));

// ---------------------------------------------------------------- framebuffer
export class Pix extends Px {
  constructor(w, h) { super(w, h); this.u = new Uint32Array(this.data.buffer); }
  clear() { this.u.fill(0); return this; }
  fill(c) { this.u.fill(u32(c)); return this; }
  set(x, y, c) {
    x |= 0; y |= 0; if (x < 0 || y < 0 || x >= this.w || y >= this.h) return this;
    if (Array.isArray(c)) { if (c.length > 3 && c[3] !== 255) { if (c[3] < 128) return this; } this.u[y * this.w + x] = ((255 << 24) | (c[2] << 16) | (c[1] << 8) | c[0]) >>> 0; return this; }
    this.u[y * this.w + x] = u32(c); return this;
  }
  rect(x, y, w, h, c) {
    x = Math.round(x); y = Math.round(y); w = Math.round(w); h = Math.round(h); const v = Array.isArray(c) ? u32('#' + c.slice(0, 3).map(n => n.toString(16).padStart(2, '0')).join('')) : u32(c);
    const x0 = Math.max(0, x), x1 = Math.min(this.w, x + w), y0 = Math.max(0, y), y1 = Math.min(this.h, y + h);
    if (x1 > x0) for (let j = y0; j < y1; j++) this.u.fill(v, j * this.w + x0, j * this.w + x1);
    return this;
  }
  ell(cx, cy, rx, ry, c) {                                                     // filled ellipse, row spans (no anti-aliasing)
    cx = Math.round(cx); cy = Math.round(cy);
    for (let y = -ry; y <= ry; y++) { const k = Math.floor(rx * Math.sqrt(Math.max(0, 1 - (y * y) / (ry * ry + ry * 0.7 + 0.01))) + 0.35); if (k >= 0) this.rect(cx - k, cy + y, 2 * k + 1, 1, c); }
    return this;
  }
  box(x, y, w, h, fill, edge = 'ink', r = 1) {                                 // panel with r clipped corner pixels
    x = Math.round(x); y = Math.round(y); w = Math.round(w); h = Math.round(h);
    for (let j = 0; j < h; j++) { const k = Math.max(0, r - Math.min(j, h - 1 - j)); this.rect(x + k, y + j, w - 2 * k, 1, edge); }
    for (let j = 1; j < h - 1; j++) { const k = Math.max(0, r - Math.min(j - 1, h - 2 - j)); this.rect(x + 1 + k, y + j, w - 2 - 2 * k, 1, fill); }
    return this;
  }
  grad(x, y, w, h, cols, o = {}) {                                             // vertical ramp: flat bands, Bayer-dithered only at the seams
    const n = cols.length, soft = o.soft ?? 0.5, V = cols.map(u32); x |= 0; y |= 0;
    for (let j = Math.max(0, -y); j < h && y + j < this.h; j++) {
      const f = (j + 0.5) / h * n - 0.5, i = Math.max(0, Math.min(n - 1, Math.floor(f))), k = f - Math.floor(f), i2 = Math.min(n - 1, i + 1);
      const lv = f < 0 ? 0 : Math.round(Math.max(0, Math.min(1, (k - 0.5) / soft + 0.5)) * 16), row = (y + j) * this.w;
      for (let q = Math.max(0, x); q < Math.min(this.w, x + w); q++) this.u[row + q] = BAYER4[(y + j) & 3][q & 3] < lv ? V[i2] : V[i];
    }
    return this;
  }
  dith(x, y, w, h, c, lv) { const v = u32(c); x = Math.round(x); y = Math.round(y); for (let j = Math.max(0, y); j < Math.min(this.h, y + h); j++) for (let i = Math.max(0, x); i < Math.min(this.w, x + w); i++) if (BAYER4[j & 3][i & 3] < lv) this.u[j * this.w + i] = v; return this; }
  thick(x0, y0, x1, y1, r, c) {                                                // limb: a run of squares/discs of size r along a line
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)))), o = (r - 1) / 2;
    for (let i = 0; i <= n; i++) this.rect(Math.round(x0 + (x1 - x0) * i / n - o), Math.round(y0 + (y1 - y0) * i / n - o), r, r, c);
    return this;
  }
  spr(s, x, y, o = {}) {                                                       // opaque sprite blit (Uint32), flip / tint / dither / mask
    x = Math.round(x); y = Math.round(y); const src = s.u ?? new Uint32Array(s.data.buffer, s.data.byteOffset, s.w * s.h), tint = o.tint ? u32(o.tint) : 0, k = o.k ?? 1;
    for (let j = 0; j < s.h * k; j++) {
      const Y = y + j; if (Y < 0 || Y >= this.h) continue; const sy = (j / k) | 0;
      for (let i = 0; i < s.w * k; i++) {
        const X = x + i; if (X < 0 || X >= this.w) continue; const q = (i / k) | 0, v = src[sy * s.w + (o.flip ? s.w - 1 - q : q)];
        if (v >>> 24 === 0 || (o.dither != null && BAYER4[Y & 3][X & 3] >= o.dither) || (o.mask && !o.mask(X, Y))) continue;
        this.u[Y * this.w + X] = tint || v;
      }
    }
    return this;
  }
  outline(c = 'ink') {                                                         // 1 px outline outside the opaque silhouette (4-neighbour)
    const v = u32(c), s = this.u.slice(), w = this.w, h = this.h;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (s[i] >>> 24) continue; if ((x && s[i - 1] >>> 24) || (x < w - 1 && s[i + 1] >>> 24) || (y && s[i - w] >>> 24) || (y < h - 1 && s[i + w] >>> 24)) this.u[i] = v; }
    return this;
  }
  copy(src) { this.u.set(src.u); return this; }
}

// ---------------------------------------------------------------- palette swap = time of day / mood. Every colour of a frame goes through ONE table.
// { mul: rgb gain, tint, amt: mix toward tint, sat, lift } ; `lit` = the grade used inside a light pool
export const GRADES = {
  day: { mul: [1, 1, 1], tint: '#ffffff', amt: 0 },
  noon: { mul: [1.06, 1.05, 1.0], tint: '#fff6d8', amt: 0.06 },
  dusk: { mul: [1.0, 0.74, 0.70], tint: '#ff7a4a', amt: 0.13 },
  evening: { mul: [0.68, 0.56, 0.78], tint: '#6a3f8f', amt: 0.16 },
  night: { mul: [0.44, 0.50, 0.78], tint: '#1b2458', amt: 0.18 },
  deep: { mul: [0.28, 0.33, 0.58], tint: '#0f1236', amt: 0.24 },
  dawn: { mul: [0.92, 0.80, 0.88], tint: '#ff9fb0', amt: 0.14 },
  snow: { mul: [0.86, 0.95, 1.08], tint: '#dbe9ff', amt: 0.14 },
  rain: { mul: [0.62, 0.70, 0.80], tint: '#4a5f7a', amt: 0.20, sat: 0.7 },
  memory: { mul: [1.02, 0.88, 0.68], tint: '#e8b878', amt: 0.24, sat: 0.35 },
  mono: { mul: [1, 1, 1], tint: '#000000', amt: 0, sat: 0 },
  alarm: { mul: [1.0, 0.42, 0.42], tint: '#c01830', amt: 0.22 },
  neon: { mul: [0.55, 0.42, 0.90], tint: '#5a1f9a', amt: 0.20 },
  fluor: { mul: [0.88, 0.97, 0.95], tint: '#cfeee0', amt: 0.07 },
};
export const LIT = { mul: [1.0, 0.93, 0.80], tint: '#ffd68a', amt: 0.10 };      // warm lamp light
export const LIT_COOL = { mul: [0.86, 0.95, 1.0], tint: '#bfe0ff', amt: 0.08 };  // screen / moon light
const LUTS = new Map();
export function shade(v, G) {
  let r = v & 255, g = (v >> 8) & 255, b = (v >> 16) & 255; const T = rgba(G.tint);
  if (G.sat != null) { const y = 0.3 * r + 0.59 * g + 0.11 * b; r = y + (r - y) * G.sat; g = y + (g - y) * G.sat; b = y + (b - y) * G.sat; }
  r = r * G.mul[0] * (1 - G.amt) + T[0] * G.amt; g = g * G.mul[1] * (1 - G.amt) + T[1] * G.amt; b = b * G.mul[2] * (1 - G.amt) + T[2] * G.amt;
  const q = x => Math.max(0, Math.min(255, Math.round(x)));
  return ((255 << 24) | (q(b) << 16) | (q(g) << 8) | q(r)) >>> 0;
}
export const gradeOf = g => (typeof g === 'string' ? GRADES[g] ?? GRADES.day : g ?? GRADES.day);
function lut(key, G) { let m = LUTS.get(key); if (!m) { m = new Map(); LUTS.set(key, m); m.G = G; } return m; }
const look = (m, v) => { let r = m.get(v); if (r === undefined) { r = EM.has(v) ? v : shade(v, m.G); m.set(v, r); } return r; };

// light map: level 0..16 per pixel; lamps are stacked dithered rings, not alpha glows
export class Lights {
  constructor(w, h) { this.w = w; this.h = h; this.l = new Uint8Array(w * h); this.on = false; }
  clear() { if (this.on) this.l.fill(0); this.on = false; return this; }
  lamp(cx, cy, rx, ry = rx, k = 1) {
    this.on = true; const x0 = Math.max(0, Math.floor(cx - rx)), x1 = Math.min(this.w - 1, Math.ceil(cx + rx)), y0 = Math.max(0, Math.floor(cy - ry)), y1 = Math.min(this.h - 1, Math.ceil(cy + ry));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const d = Math.hypot((x - cx) / rx, (y - cy) / ry); if (d >= 1) continue; const v = Math.round(Math.min(1, (1 - d) * 2.2) * 16 * k), i = y * this.w + x; if (v > this.l[i]) this.l[i] = v; }
    return this;
  }
  cone(x, y, w0, w1, h, k = 1) {                                               // ceiling lamp / spotlight falling down from (x, y)
    this.on = true; for (let j = 0; j < h; j++) { const hw = (w0 + (w1 - w0) * j / h) / 2, Y = Math.round(y + j); if (Y < 0 || Y >= this.h) continue; const f = Math.min(1, (h - j) / h * 1.6);
      for (let X = Math.max(0, Math.round(x - hw)); X <= Math.min(this.w - 1, Math.round(x + hw)); X++) { const e = Math.min(1, (hw - Math.abs(X - x)) / 5), v = Math.round(16 * k * f * e), i = Y * this.w + X; if (v > this.l[i]) this.l[i] = v; } }
    return this;
  }
}
// people stay readable at night: pixels marked in `mask` (actors) use a brighter version of the same grade
export const ACTOR_GRADES = { night: { mul: [0.74, 0.74, 0.95], tint: '#33479a', amt: 0.10 }, deep: { mul: [0.52, 0.55, 0.82], tint: '#1c2766', amt: 0.16 }, evening: { mul: [0.86, 0.76, 0.92], tint: '#7a4aa0', amt: 0.10 }, neon: { mul: [0.78, 0.66, 1.0], tint: '#6a2fb0', amt: 0.12 }, rain: { mul: [0.80, 0.86, 0.94], tint: '#5a7090', amt: 0.12, sat: 0.85 } };
export function applyGrade(P, grade, lights = null, lit = LIT, kept = null, mask = null) {
  const G = gradeOf(grade), gk = typeof grade === 'string' ? grade : JSON.stringify(G); if (gk === 'day' && !(lights && lights.on)) return P;
  const A = lut(gk, G), M = mask && ACTOR_GRADES[gk] ? lut('actor' + gk, ACTOR_GRADES[gk]) : null, B = lut('lit' + JSON.stringify(lit), lit), u = P.u, w = P.w, L = lights && lights.on ? lights.l : null;
  let pv = 0, pr = 0, qv = 0, qr = 0;
  for (let i = 0, y = 0; y < P.h; y++) for (let x = 0; x < w; x++, i++) {
    const v = u[i]; if (v >>> 24 === 0 || (kept && kept[i] === v)) continue;
    if (L && BAYER4[y & 3][x & 3] < L[i]) { if (v !== qv) { qv = v; qr = look(B, v); } u[i] = qr; } else if (M && mask[i]) u[i] = look(M, v); else { if (v !== pv) { pv = v; pr = look(A, v); } u[i] = pr; }
  }
  return P;
}
export function countColours(P) { const s = new Set(); let p = 0; for (const v of P.u) if (v !== p) { s.add(v); p = v; } return s.size; }
// integer zoom of the picture around a focus point (camera distance; only ever changed on a cut)
export function zoomInto(dst, src, k, fx, fy) {
  if (k <= 1) return dst.copy(src); const vw = src.w / k, vh = src.h / k, x0 = Math.round(Math.max(0, Math.min(src.w - vw, fx - vw / 2))), y0 = Math.round(Math.max(0, Math.min(src.h - vh, fy - vh / 2)));
  for (let y = 0; y < dst.h; y++) { const s = Math.min(src.h - 1, y0 + ((y / k) | 0)) * src.w; for (let x = 0; x < dst.w; x++) dst.u[y * dst.w + x] = src.u[s + Math.min(src.w - 1, x0 + ((x / k) | 0))]; }
  return dst;
}
