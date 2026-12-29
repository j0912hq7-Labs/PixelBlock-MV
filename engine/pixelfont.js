// pixelfont.js — PixelBlock MV pixel-font runtime. Browser AND Node (no DOM needed).
//
// Reads the glyph atlas baked by scripts/bake_pixelfont.py (1-bit bitmaps at the font's native pixel size):
//   { font, native, asc, desc, box, space, tracking, glyphs: { ch: { w, oy, rows: ['..##..', ...] } } }
// and gives the caption / panel code what it needs: measure, per-character layout, ink bounds, glyph cells and row wrapping
// (orphan control, no punctuation at a row start / end). All numbers are logical pixels (= cells of the pixel layer).
//
//   const atlas = await loadAtlas('fonts/pixelfont-galmuri11.json');           // or parseAtlas(jsonObject)
//   const rows = wrapLine(['CITY', 'OF', 'LIGHTS'], atlas, 140, { maxRows: 2 });   // { rows:[[0,1],[2]], texts, widths, ok, flags }

export function parseAtlas(obj) {
  if (obj && obj._parsed) return obj;
  const a = obj;
  a.tracking = a.tracking ?? 0;
  a.space = a.space ?? Math.round(a.native / 2);
  a.box = a.box ?? (a.asc + a.desc);
  a._cells = new Map(); a._ink = new Map(); a._parsed = true;
  return a;
}
export async function loadAtlas(url) {
  const r = await fetch(url); if (!r.ok) throw new Error(`pixel font atlas ${url}: ${r.status}`);
  return parseAtlas(await r.json());
}
// the three atlases the caption + panel use: main (lyrics), small (neighbour rows, title, labels), mono (optional digits)
export async function loadAtlases(base = 'fonts/', names = { main: 'galmuri11', small: 'galmuri9', mono: 'pressstart2p' }) {
  const out = {}; await Promise.all(Object.entries(names).map(async ([k, n]) => { try { out[k] = await loadAtlas(`${base}pixelfont-${n}.json`); } catch (e) { if (k === 'main') throw e; } }));
  return bundle(out);
}
// accepts a single atlas or { main, small, mono }; returns { main, small, mono } with sensible fall-backs
export function bundle(a) {
  const b = a && a.glyphs ? { main: a } : { ...a };
  for (const k of Object.keys(b)) b[k] = parseAtlas(b[k]);
  b.small = b.small ?? b.main; b.mono = b.mono ?? b.small;
  return b;
}

export const glyphOf = (a, ch) => a.glyphs[ch] ?? a.glyphs['?'] ?? null;
export function advance(a, ch) {
  if (ch === ' ') return a.space + a.tracking;
  const g = glyphOf(a, ch); return (g ? g.w : a.native) + a.tracking;
}
export function measure(a, text) {
  let w = 0, n = 0; for (const ch of String(text)) { w += advance(a, ch); n++; }
  return n ? w - a.tracking : 0;
}
// per-character layout: [{ ch, x, w }] and the total width (x is the left edge of the glyph box, relative to the string origin)
export function layoutText(a, text, x0 = 0) {
  const out = []; let x = x0;
  for (const ch of String(text)) { out.push({ ch, x, w: ch === ' ' ? a.space : (glyphOf(a, ch)?.w ?? a.native) }); x += advance(a, ch); }
  return { chars: out, width: out.length ? x - x0 - a.tracking : 0 };
}
// cells of one glyph relative to its box top-left: [[dx, dy], ...] (dy already includes the glyph's row offset oy). Cached.
export function glyphCells(a, ch) {
  let c = a._cells.get(ch); if (c) return c;
  const g = glyphOf(a, ch); c = [];
  if (g) for (let j = 0; j < g.rows.length; j++) { const r = g.rows[j]; for (let i = 0; i < r.length; i++) if (r[i] === '#') c.push([i, j + (g.oy ?? 0)]); }
  a._cells.set(ch, c); return c;
}
// ink bounds of one glyph (columns / rows inside its box); null for blank glyphs
export function glyphInk(a, ch) {
  if (a._ink.has(ch)) return a._ink.get(ch);
  const c = glyphCells(a, ch); let r = null;
  if (c.length) { r = { x0: 1e9, x1: -1e9, y0: 1e9, y1: -1e9 }; for (const [x, y] of c) { r.x0 = Math.min(r.x0, x); r.x1 = Math.max(r.x1, x); r.y0 = Math.min(r.y0, y); r.y1 = Math.max(r.y1, y); } }
  a._ink.set(ch, r); return r;
}
// ink bounds of a string relative to its origin: { x0, x1 (inclusive columns), y0, y1 (inclusive rows in the box) }, null when blank
export function inkBounds(a, text) {
  const { chars } = layoutText(a, text); let r = null;
  for (const c of chars) { const k = glyphInk(a, c.ch); if (!k) continue; r = r ?? { x0: 1e9, x1: -1e9, y0: 1e9, y1: -1e9 }; r.x0 = Math.min(r.x0, c.x + k.x0); r.x1 = Math.max(r.x1, c.x + k.x1); r.y0 = Math.min(r.y0, k.y0); r.y1 = Math.max(r.y1, k.y1); }
  return r;
}

// ---------- row wrapping ----------
const END_BAD = /[,.:;、，。；：（「『《【“‘]$/;                 // a row must not end with these
const LEAD_BAD = /^[,.!?:;)\]}»”’…·~、，。！？；：）」』》】—]/;   // a row must not start with these
export const countChars = w => [...String(w)].filter(c => !/\s/.test(c)).length;
// Chinese / Japanese text is written without spaces: two words whose touching characters are both CJK (ideographs, kana, CJK / full-width punctuation)
// are joined without a space; every other boundary (Korean, Latin, digits) keeps the one-cell space. Hangul is outside this range.
const CJK = /[\u2E80-\u9FFF\uF900-\uFAFF\u3000-\u303F\uFF00-\uFFEF]/;
export const wordGap = (a, b) => (CJK.test([...String(a)].pop() ?? '') && CJK.test([...String(b)][0] ?? '') ? 0 : 1);
export const joinWords = ws => ws.reduce((s, w, i) => s + (i ? ' '.repeat(wordGap(ws[i - 1], w)) : '') + w, '');

// words: array of strings (or { w }) ; returns { rows: [[wordIndex, ...], ...], texts, widths, ok, flags }
//   opts: maxRows (default 2), minCharsPerRow (3), noLeadPunct (true), noTailPunct (true)
// Breaks only between words. Prefers the fewest rows, then the most even widths. When nothing satisfies the orphan rule the result is
// flagged ('orphan') instead of silently accepted; when nothing fits the width it is flagged 'overflow' (single widest-first fit).
export function wrapLine(wordsIn, a, maxWidth, opts = {}) {
  const words = (typeof wordsIn === 'string' ? wordsIn.split(/\s+/) : wordsIn).map(w => (typeof w === 'string' ? w : w.w)).filter(w => w.length);
  const maxRows = opts.maxRows ?? 2, minC = opts.minCharsPerRow ?? 3, noLead = opts.noLeadPunct !== false, noTail = opts.noTailPunct !== false;
  const n = words.length, sp = a.space + a.tracking;
  if (!n) return { rows: [], texts: [], widths: [], ok: true, flags: [] };
  const wd = words.map(w => measure(a, w)), cc = words.map(countChars);
  const rowW = (i, j) => { let s = 0; for (let k = i; k < j; k++) s += wd[k] + (k > i ? wordGap(words[k - 1], words[k]) * sp : 0); return s; };
  const rowC = (i, j) => { let s = 0; for (let k = i; k < j; k++) s += cc[k]; return s; };
  const breakOk = i => !(noTail && END_BAD.test(words[i - 1])) && !(noLead && LEAD_BAD.test(words[i]));   // may a row start at word i?
  const result = (cuts, flags) => {
    const rows = [], b = [0, ...cuts, n]; for (let r = 0; r + 1 < b.length; r++) rows.push(Array.from({ length: b[r + 1] - b[r] }, (_, k) => b[r] + k));
    const texts = rows.map(r => joinWords(r.map(i => words[i]))), widths = rows.map(r => rowW(r[0], r[r.length - 1] + 1));
    return { rows, texts, widths, ok: flags.length === 0, flags };
  };
  // enumerate all cut sets with k-1 cuts (k <= maxRows <= 4)
  const cutSets = k => { const out = []; const rec = (start, left, cur) => { if (!left) { out.push(cur.slice()); return; } for (let i = start; i <= n - left; i++) { cur.push(i); rec(i + 1, left - 1, cur); cur.pop(); } }; rec(1, k - 1, []); return out; };
  const cost = cuts => { const b = [0, ...cuts, n], ws = []; for (let r = 0; r + 1 < b.length; r++) ws.push(rowW(b[r], b[r + 1])); return Math.max(...ws) - Math.min(...ws) + Math.max(...ws) * 0.01; };
  let best = null;
  for (let k = 1; k <= Math.min(maxRows, n) && !best; k++) {                       // strict pass: fewest rows that satisfy every rule
    let bc = Infinity;
    for (const cuts of cutSets(k)) {
      const b = [0, ...cuts, n]; let ok = true;
      for (let r = 0; r + 1 < b.length && ok; r++) { if (rowW(b[r], b[r + 1]) > maxWidth || rowC(b[r], b[r + 1]) < minC) ok = false; if (r > 0 && !breakOk(b[r])) ok = false; }
      if (ok) { const c = cost(cuts); if (c < bc) { bc = c; best = result(cuts, []); } }
    }
  }
  if (best) return best;
  // relaxed passes, flagged: (1) allow short rows, (2) allow overflow
  for (const [relaxMin, relaxW, flag] of [[true, false, 'orphan'], [true, true, 'overflow']]) {
    let bc = Infinity, pick = null;
    for (let k = 1; k <= Math.min(maxRows, n); k++) for (const cuts of cutSets(k)) {
      const b = [0, ...cuts, n]; let ok = true, over = 0;
      for (let r = 0; r + 1 < b.length; r++) { const w = rowW(b[r], b[r + 1]); if (!relaxW && w > maxWidth) ok = false; over = Math.max(over, w - maxWidth); if (!relaxMin && rowC(b[r], b[r + 1]) < minC) ok = false; if (r > 0 && !breakOk(b[r])) ok = false; }
      if (ok) { const c = cost(cuts) + Math.max(0, over) * 100 + k * 0.001; if (c < bc) { bc = c; pick = cuts; } }
    }
    if (pick) { const flags = [flag]; if (flag === 'overflow') flags.push('orphan?'); return result(pick, flags); }
  }
  return result([], ['overflow']);
}

// truncate to a single row with an ellipsis when wider than maxWidth (used for the neighbour rows)
export function fitRow(a, text, maxWidth) {
  if (measure(a, text) <= maxWidth) return text;
  const chars = [...text]; while (chars.length > 1 && measure(a, chars.join('') + '…') > maxWidth) chars.pop();
  return chars.join('').trimEnd() + '…';
}

// draw a plain string with the atlas into a Px (thin wrapper so callers need not remember Px.text's option names)
export function drawText(P, a, str, x, y, color, opts = {}) {
  return P.text(str, x, y, a, { color, shadow: opts.shadow, spacing: a.tracking, mask: opts.mask });
}
