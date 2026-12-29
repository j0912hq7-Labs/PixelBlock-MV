// caption.js — PixelBlock MV captions: one sung line at a time on a themed strip, every word in three states (not yet / singing / sung), Browser AND Node.
// The strip is as wide as the sentence and is redrawn for each line; it may sit at the top when the action needs the floor. The lead-in defaults to 0.25 s and can be disabled with lead: 0.
import { C } from './pix.js';
import { clamp01, ease, prog } from './motion.js';
export const SKINS = {
  bar: { fill: 'n1', edge: 'ink', dim: 'n5', on: 'y2', done: '#ffffff', line: 'e7', note: '深色条 + 红色下划线' },
  wood: { fill: 'w5', edge: 'ink', dim: 'w3', on: 'r2', done: 'w0', frame: ['w3', 'y1'], icon: 1, note: '米黄木框 + 音符' },
  scroll: { fill: 'p3', edge: 'ink', dim: 'p1', on: 'r1', done: 'ink2', rods: 'r1', note: '卷轴，两头带轴' },
  chalk: { fill: 'g0', edge: 'w3', dim: 'g2', on: 'e0', done: 'k5', frame: ['w3', 'w4'], note: '黑板条' },
  paper: { fill: 'k5', edge: 'ink', dim: 'k3', on: 'r2', done: 'ink', holes: 1, note: '活页纸条' },
  hud: { fill: 'n0', edge: 'n6', dim: 'n4', on: 'e3', done: '#ffffff', frame: ['n2', 'n4'], note: '游戏框' },
  neon: { fill: 'v0', edge: 'e2', dim: 'v2', on: 'e2', done: 'e1', note: '霓虹框' },
  bare: { fill: null, edge: 'ink', dim: 'k3', on: 'e0', done: '#ffffff', outline: 1, note: '无底条，描边字' },
};
export function wrapWords(S, words, max) {                                     // greedy rows by word, then balance two rows
  // A single unspaced line (often Chinese or Japanese) must fit the phone frame.
  // Subdivide the timing in proportion to the number of characters in each run.
  const W = [];
  for (const w of words) {
    const chars = [...w.txt];
    let offset = 0;
    while (offset < chars.length) {
      let end = offset + 1;
      while (end < chars.length && S.textW(chars.slice(offset, end + 1).join('')) <= max) end++;
      if (end < chars.length && end - offset > 1 && /^[，。！？、：；）”]$/u.test(chars[end])) end--;
      const txt = chars.slice(offset, end).join('');
      const time = n => w.s + (w.e - w.s) * n / chars.length;
      W.push({ ...w, txt, px: S.textW(txt), s: time(offset), e: time(end) });
      offset = end;
    }
  }
  const sp = 5, width = r => r.reduce((a, w) => a + w.px + sp, -sp), rows = [[]];
  for (const w of W) { if (rows.at(-1).length && width(rows.at(-1)) + sp + w.px > max) rows.push([]); rows.at(-1).push(w); }
  if (rows.length === 2) for (; ;) { const [r0, r1] = rows; if (r0.length < 2) break; const a = r0.slice(0, -1), b = [r0.at(-1), ...r1]; if (width(b) > max || Math.abs(width(a) - width(b)) >= Math.abs(width(r0) - width(r1))) break; rows[0] = a; rows[1] = b; }
  return { rows, widths: rows.map(width), sp };
}
export function drawCaption(S, line, o = {}) {                                  // returns the strip rectangle [x, y, w, h] while visible, else null
  const t = S.t, lead = o.lead ?? 0.25, tail = o.tail ?? 0.35, SW = 0.08, near = q => q != null && q < 0.7, joinA = near(line.prevEnd != null ? line.start - line.prevEnd : null), joinB = near(line.next != null ? line.next - line.end : null), a = line.start - (joinA ? SW : lead), b = joinB ? line.next - SW : line.end + tail;   // sung back to back: the strip stays and only the words change, never an empty strip
  if (t < a || t >= b) return null;
  const sk = { ...SKINS[o.skin ?? 'bar'], ...(o.over ?? {}) }, { P, W } = S, port = S.H > S.W, pad = sk.icon ? 18 : sk.rods ? 12 : 10, { rows, widths, sp } = wrapWords(S, line.words.map(w => ({ txt: w.w, s: w.start, e: w.end })), W - Math.max(port ? 30 : 48, 2 * pad + 6)), lh = 15;
  const bw = Math.max(...widths) + pad * 2, bh = rows.length * lh + 7, y = Math.round((o.pos ?? 'bottom') === 'top' ? S.capTopY : S.capBottomY - bh), k = Math.min(joinA ? 0.9 + 0.1 * ease.out3(prog(t, a, 0.12)) : ease.out3(prog(t, a, 0.16)), joinB ? 1 : 1 - ease.in2(prog(t, b - 0.12, 0.12))), w = Math.round(bw * k / 2) * 2, x = Math.round(W / 2 - w / 2);
  if (k <= 0.85) return null;                                                  // the strip is drawn only together with its words, never empty
  if (sk.fill) {
    P.box(x, y, w, bh, sk.fill, sk.edge, 2); if (sk.frame && w > 12) { P.frame(x + 1, y + 1, w - 2, bh - 2, C[sk.frame[0]]); P.frame(x + 2, y + 2, w - 4, bh - 4, C[sk.frame[1]]); }
    if (sk.rods) for (const q of [x - 3, x + w - 3]) { P.box(q, y - 2, 6, bh + 4, sk.rods, 'ink', 1); P.rect(q + 1, y - 1, 1, bh + 2, 'r3'); } if (sk.holes && w > 20) for (let i = 0; i < 2; i++) P.rect(x + 4, y + 5 + i * (bh - 13), 2, 3, 'k3');
  }
  if (sk.icon) { S.icon('note', x + 9, y + bh / 2 - (S.beatU < 0.3 ? 1 : 0), 'r2'); S.icon('heart', x + w - 8, y + bh - 7, 'r2'); }
  rows.forEach((r, j) => {
    let q = Math.round(W / 2 - widths[j] / 2); const yy = y + 4 + j * lh;
    for (const z of r) {
      const chars = [...z.txt], u = clamp01((t - z.s) / Math.max(0.12, (z.e - z.s) * 0.85)), n = t < z.s ? 0 : Math.min(chars.length, Math.floor(u * chars.length) + 1), over = t >= z.e; let xx = q;
      chars.forEach((c, i) => { const col = over ? sk.done : i < n ? sk.on : sk.dim, up = !over && i === n - 1 ? -1 : 0; if (sk.outline) for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [1, 1]]) S.text(c, xx + dx, yy + up + dy, { color: C.ink }); S.text(c, xx, yy + up, { color: C[col] ?? col }); xx += S.textW(c); });
      if (sk.line && n > 0) P.rect(q, yy + 14 - (j < rows.length - 1 ? 1 : 0), Math.round(z.px * (over ? 1 : u)), 1, sk.line); q += z.px + sp;
    }
  });
  return [x, y, w, bh];
}
