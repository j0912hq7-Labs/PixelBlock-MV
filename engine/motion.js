// motion.js — PixelBlock MV AE-style motion toolkit for pixel layers. Pure functions of time. No scale, no shake:
// everything here moves POSITION, MASK, COLOUR, DITHER or draws a PATH (trim path). Overshoot is position only.
//
// Vocabulary (what an After Effects artist reaches for): ease curves (named like the graph editor), spring / overshoot settle,
// anticipation, follow-through & drag (delayed copies), stagger (offset by index), trim path (draw-on along a polyline),
// parent/null rigs (compose offsets), time remap (step-hold for sprites at 8-12 fps while the camera stays smooth), wiggle-free noise.

export const clamp = (v, a = 0, b = 1) => Math.min(Math.max(v, a), b);
export const clamp01 = v => clamp(v, 0, 1);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = u => { u = clamp01(u); return u * u * (3 - 2 * u); };
export const prog = (t, t0, dur) => dur <= 0 ? (t >= t0 ? 1 : 0) : clamp01((t - t0) / dur);          // progress of a window
export const snap = (v, U = 1) => Math.round(v / U) * U;
export const stepTime = (t, fps = 10) => Math.floor(t * fps + 1e-6) / fps;                          // time remap: hold each frame of a lower fps

export function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
export function hash(n) { n = Math.imul(n ^ 61, 2654435761) ^ (n >>> 16); n = Math.imul(n, 2246822519); n ^= n >>> 13; return (n >>> 0) / 4294967296; }

// cubic-bezier easing (CSS / AE graph editor handles)
export function bezier(x1, y1, x2, y2) {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx, cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  const X = s => ((ax * s + bx) * s + cx) * s, Y = s => ((ay * s + by) * s + cy) * s, dX = s => (3 * ax * s + 2 * bx) * s + cx;
  return u => {
    u = clamp01(u); let s = u;
    for (let i = 0; i < 8; i++) { const e = X(s) - u; if (Math.abs(e) < 1e-6) break; const d = dX(s); if (Math.abs(d) < 1e-6) break; s -= e / d; }
    let lo = 0, hi = 1; if (s < 0 || s > 1) { s = u; for (let i = 0; i < 24; i++) { const e = X(s); if (e < u) lo = s; else hi = s; s = (lo + hi) / 2; } }
    return Y(s);
  };
}

export const ease = {
  linear: u => clamp01(u),
  in2: u => clamp01(u) ** 2, in3: u => clamp01(u) ** 3,
  out2: u => 1 - (1 - clamp01(u)) ** 2, out3: u => 1 - (1 - clamp01(u)) ** 3, out4: u => 1 - (1 - clamp01(u)) ** 4,
  inOut: smooth, inOut3: u => { u = clamp01(u); return u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2; },
  outExpo: u => u >= 1 ? 1 : 1 - 2 ** (-10 * clamp01(u)),
  inExpo: u => u <= 0 ? 0 : 2 ** (10 * clamp01(u) - 10),
  outBack: (u, s = 1.70158) => { u = clamp01(u) - 1; return 1 + (s + 1) * u * u * u + s * u * u; },        // overshoots the TARGET POSITION, then settles
  inBack: (u, s = 1.70158) => { u = clamp01(u); return (s + 1) * u * u * u - s * u * u; },                // pulls back first (anticipation)
  outElastic: u => { u = clamp01(u); if (u === 0 || u === 1) return u; return 2 ** (-10 * u) * Math.sin((u * 10 - 0.75) * (2 * Math.PI / 3)) + 1; },
  outBounce: u => { u = clamp01(u); const n = 7.5625, d = 2.75; if (u < 1 / d) return n * u * u; if (u < 2 / d) return n * (u -= 1.5 / d) * u + 0.75; if (u < 2.5 / d) return n * (u -= 2.25 / d) * u + 0.9375; return n * (u -= 2.625 / d) * u + 0.984375; },
  steps: (n, u) => Math.min(n, Math.floor(clamp01(u) * n + 1e-9)) / n,                                      // stepped ease: pixel-art motion on a coarse clock
  snap: bezier(0.7, 0, 0.2, 1), glide: bezier(0.16, 1, 0.3, 1), whip: bezier(0.85, 0, 0.15, 1), soft: bezier(0.4, 0, 0.2, 1),
};

// closed-form damped spring 0 -> 1 (position only). freq in Hz-ish, damp 0..1 (1 = no overshoot)
export function spring(u, { freq = 2.4, damp = 0.75 } = {}) {
  u = Math.max(0, u); if (u === 0) return 0; const w = freq * 2 * Math.PI, z = clamp(damp, 0.01, 0.999);
  const wd = w * Math.sqrt(1 - z * z); return 1 - Math.exp(-z * w * u) * (Math.cos(wd * u) + (z * w / wd) * Math.sin(wd * u));
}
// spring in seconds with a window start: springT(t, t0, { freq, damp, dur }) -> 0..1(+overshoot); dur = seconds the settle is allowed to take
export function springT(t, t0, o = {}) { const dur = o.dur ?? 0.6; return t < t0 ? 0 : spring((t - t0) / dur, o); }

// anticipation -> action -> settle: position curve that dips back by `back` (0..1 of the travel) before moving, then overshoots by `over`
export function anticipate(u, { back = 0.12, over = 1.1, split = 0.22 } = {}) {
  u = clamp01(u); if (u < split) return -back * smooth(u / split);
  const v = (u - split) / (1 - split); return -back + (1 + back) * ease.outBack(v, over);
}

// follow-through / drag: the same curve sampled `lag` seconds later (child layers, trailing pixels, secondary actions)
export const follow = (fn, t, lag) => fn(t - lag);
// stagger: start time of item i of n, `each` seconds apart, from 'first' | 'last' | 'centre' | 'edges' | 'random'
export function stagger(i, n, each, from = 'first', seed = 1) {
  if (from === 'last') return (n - 1 - i) * each; if (from === 'centre') return Math.abs(i - (n - 1) / 2) * each;
  if (from === 'edges') return ((n - 1) / 2 - Math.abs(i - (n - 1) / 2)) * each; if (from === 'random') return hash(i * 977 + seed * 131) * (n - 1) * each; return i * each;
}

// trim path: polyline helpers (points = [[x, y], ...]); polyTrim returns the visible part from u0 to u1 (AE "Trim Paths" start / end)
export function polyLen(pts) { let L = 0; for (let i = 0; i + 1 < pts.length; i++) L += Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]); return L; }
export function polyAt(pts, u) {
  const L = polyLen(pts); let d = clamp01(u) * L;
  for (let i = 0; i + 1 < pts.length; i++) { const s = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]); if (d <= s || i === pts.length - 2) { const k = s ? d / s : 0; return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * k, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * k]; } d -= s; }
  return pts[pts.length - 1];
}
export function polyTrim(pts, u0, u1) {
  u0 = clamp01(u0); u1 = clamp01(u1); if (u1 <= u0) return []; const L = polyLen(pts), a = u0 * L, b = u1 * L, out = []; let d = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const s = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]), s0 = d, s1 = d + s; d = s1;
    if (s1 < a || s0 > b) continue;
    const ka = s ? Math.max(0, (a - s0) / s) : 0, kb = s ? Math.min(1, (b - s0) / s) : 1;
    const p = [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * ka, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * ka], q = [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * kb, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * kb];
    if (!out.length) out.push(p); out.push(q);
  }
  return out;
}

// phase helpers for beat-locked motion. beat = { period, phase } (seconds); returns beats since the last beat (0..1) and the beat index
export function beatPhase(t, beat) { const k = (t - beat.phase) / beat.period; const f = Math.floor(k); return { idx: f, u: k - f }; }
// a one-shot window with an in phase and an out phase: win(t, t0, dur, tin, tout) -> { u (0..1 over dur), pin, pout, on }
export function win(t, t0, dur, tin = 0.3, tout = 0.25) {
  const u = prog(t, t0, dur);
  return { on: t >= t0 && t <= t0 + dur, u, pin: prog(t, t0, tin), pout: prog(t, t0 + dur - tout, tout) };
}
