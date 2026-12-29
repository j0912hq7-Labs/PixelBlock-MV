// px_png.mjs — Node-only helper for headless checks of the pixel layers: write a Px framebuffer (or a grid of them) as a PNG.
//   import { writePng, sheet } from './px_png.mjs';   (any path works; this file is not copied into films)
//   writePng('out.png', px, { scale: 3, bg: '#0b1426' });            one layer, nearest-neighbour upscaled, over an optional background
//   writePng('sheet.png', sheet([px1, px2, px3], { cols: 3, gap: 4, scale: 2, bg: '#202a40' }));
import zlib from 'node:zlib';
import fs from 'node:fs';

const crcT = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc = buf => { let c = 0xFFFFFFFF; for (const b of buf) c = crcT[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };

function rgbaOf(hex) { const s = hex.replace('#', ''); return [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)]; }

export function encodePng(w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; Buffer.from(rgba.buffer, rgba.byteOffset + y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1); }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 6 })), chunk('IEND', Buffer.alloc(0))]);
}

// px: { w, h, data } ; returns { w, h, data } scaled by an integer and composited over bg (opaque)
export function flatten(px, { scale = 1, bg = null } = {}) {
  const W = px.w * scale, H = px.h * scale, out = new Uint8ClampedArray(W * H * 4), b = bg ? rgbaOf(bg) : null;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const s = (((y / scale) | 0) * px.w + ((x / scale) | 0)) * 4, d = (y * W + x) * 4, a = px.data[s + 3];
    if (a === 255 || !b) { out[d] = px.data[s]; out[d + 1] = px.data[s + 1]; out[d + 2] = px.data[s + 2]; out[d + 3] = b ? 255 : a; }
    else { const k = a / 255; out[d] = px.data[s] * k + b[0] * (1 - k); out[d + 1] = px.data[s + 1] * k + b[1] * (1 - k); out[d + 2] = px.data[s + 2] * k + b[2] * (1 - k); out[d + 3] = 255; }
  }
  return { w: W, h: H, data: out };
}
export function writePng(file, px, o = {}) { const f = o.scale || o.bg ? flatten(px, o) : px; fs.writeFileSync(file, encodePng(f.w, f.h, f.data)); return file; }

// contact sheet of layers (each over bg), cols x rows, gap pixels between
export function sheet(layers, { cols = 4, gap = 4, scale = 1, bg = '#0b1426', cell = null } = {}) {
  const cw = cell ? cell[0] * scale : Math.max(...layers.map(l => l.w)) * scale, ch = cell ? cell[1] * scale : Math.max(...layers.map(l => l.h)) * scale;
  const rows = Math.ceil(layers.length / cols), W = cols * cw + (cols + 1) * gap, H = rows * ch + (rows + 1) * gap, out = new Uint8ClampedArray(W * H * 4), b = rgbaOf('#202a40');
  for (let i = 0; i < W * H; i++) { out[i * 4] = b[0]; out[i * 4 + 1] = b[1]; out[i * 4 + 2] = b[2]; out[i * 4 + 3] = 255; }
  layers.forEach((l, i) => {
    const f = flatten(l, { scale, bg }), ox = gap + (i % cols) * (cw + gap), oy = gap + ((i / cols) | 0) * (ch + gap);
    for (let y = 0; y < Math.min(f.h, ch); y++) for (let x = 0; x < Math.min(f.w, cw); x++) { const s = (y * f.w + x) * 4, d = ((oy + y) * W + ox + x) * 4; out[d] = f.data[s]; out[d + 1] = f.data[s + 1]; out[d + 2] = f.data[s + 2]; out[d + 3] = 255; }
  });
  return { w: W, h: H, data: out };
}
