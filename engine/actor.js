// actor.js — PixelBlock MV pixel actors: one designed person per cast entry, drawn from parts (hair, face, outfit, two-bone limbs) on the logical grid.
// Every pose is a set of joint targets sampled on a coarse clock (8-12 fps), so motion reads as drawn frames, never as a rotated picture.
//
//   const A = person({ hair: 'bob', hairC: 'black', outfit: 'uniform', ... });
//   actor(P, A, x, groundY, { pose: 'walk', t, dir: 1, eyes: 'open', mouth: 'smile', item: 'phone', beat, sing });
//   mini(P, A, x, groundY, { pose, t })            // 13 x 24 px version for wide shots and crowds
// Size: actor = 58 px high (32 % of a 180-row picture), head 26 px. mini = 25 px. Anything bigger is a camera zoom (integer), not a bigger drawing.
import { Pix, C, col } from './pix.js';
import { hash, clamp, clamp01 } from './motion.js';

export const HAIR = { black: ['#17131f', '#2c2438', '#54466b'], brown: ['#3a1f1c', '#5f3427', '#94583a'], blond: ['#a8621f', '#e0a03c', '#ffd978'], red: ['#6e1f22', '#ad3a2e', '#e4704a'], white: ['#8a90a8', '#cfd4e2', '#ffffff'], blue: ['#1f2f66', '#33559e', '#6d9ae0'], pink: ['#8a3560', '#d1679a', '#ffabc9'], grey: ['#4a4b57', '#777985', '#a9acb3'] };
export const SKIN = { light: ['#e39a78', '#ffd3ad', '#ffe6cf'], mid: ['#c07a55', '#eeb282', '#f9cda3'], deep: ['#6e3f2e', '#a0633f', '#c08457'] };
const DEF = { hair: 'short', hairC: 'black', skin: 'light', outfit: 'tee', top: ['b1', 'b0'], top2: 'k5', bottom: 'pants', bot: ['k1', 'k0'], shoe: 'k5', sleeve: 'short', glasses: false, acc: null, eyeC: 'w2', kid: false };
export const person = (o = {}) => { const p = { ...DEF, ...o }; if (p.outfit === 'dress' && !o.bottom) p.bottom = 'skirt'; p.H = HAIR[p.hairC] ?? p.hairC; p.S = SKIN[p.skin] ?? p.skin; p.id = o.id ?? 'x'; p.seed = [...String(p.id)].reduce((a, c) => a * 31 + c.charCodeAt(0) | 0, 7); return p; };

// ---------------------------------------------------------------- pose book: joint targets in px. hl/hr = hands from the neck base, fl/fr = feet from the ground point
const N = { y: 0, lean: 0, turn: 0, hl: [-9, 16], hr: [9, 16], fl: [-4, 0], fr: [4, 0], hd: [0, 0], leg: 16 };
const fr = (t, fps, n) => ((Math.floor(t * fps + 1e-6) % n) + n) % n;
const WALK = [[-7, 7, 0, 0, 0], [-5, 4, 0, -1, -1], [-1, 0, 0, -3, -1], [4, -4, -1, -2, 0], [7, -7, 0, 0, 0], [4, -5, -1, 0, -1], [0, -1, -3, 0, -1], [-4, 4, -2, -1, 0]];     // footA x, footB x, footA y, footB y, body y
export const POSES = {
  stand: (t) => ({ ...N, y: fr(t, 1.6, 2) ? 0 : 1, hl: [-9, 16], hr: [9, 16] }),
  still: () => N,
  walk: (t, o) => { const [a, b, ay, by, y] = WALK[fr(t, o.fps ?? 10, 8)]; return { ...N, turn: 2, y, fl: [a, ay], fr: [b, by], hl: [b * 0.8, 15 - Math.abs(b) * 0.2], hr: [a * 0.8, 15 - Math.abs(a) * 0.2] }; },
  run: (t, o) => { const [a, b, ay, by, y] = WALK[fr(t, o.fps ?? 14, 8)]; return { ...N, turn: 2, lean: 3, y: y * 2, fl: [a * 1.4, ay * 2], fr: [b * 1.4, by * 2], hl: [b * 1.1 + 2, 9], hr: [a * 1.1 + 2, 9] }; },
  carry: (t, o) => ({ ...POSES.walk(t, o), hl: [6, 12], hr: [8, 12] }),
  wave: (t) => ({ ...N, turn: 1, hr: [[13, -10], [16, -8], [13, -10], [10, -11]][fr(t, 8, 4)], y: fr(t, 4, 2) ? 0 : 1 }),
  cheer: (t, o) => { const u = o.beatU ?? (t * 1.6) % 1, up = u < 0.45; return { ...N, y: up ? -6 : 1, hl: up ? [-17, -8] : [-18, 0], hr: up ? [17, -8] : [18, 0], fl: [-5, up ? -5 : 0], fr: [5, up ? -5 : 0] }; },
  jump: (t, o) => { const u = clamp01(o.u ?? (t % 0.8) / 0.8), h = Math.round(Math.sin(u * Math.PI) * 14); return { ...N, y: -h, hl: [-11, 2], hr: [11, 2], fl: [-4, -h + (h > 3 ? 3 : 0)], fr: [5, -h + (h > 3 ? 1 : 0)] }; },
  point: (t) => ({ ...N, turn: 1, hr: [16, 2 + fr(t, 3, 2)], hl: [-8, 13] }),
  reach: (t, o) => ({ ...N, turn: 2, lean: 2, hr: [Math.round(8 + 9 * clamp01(o.u ?? t * 2)), 3], hl: [-3, 15] }),
  offer: (t) => ({ ...N, turn: 2, hr: [14, 7 + fr(t, 2, 2)], hl: [11, 9] }),
  think: (t) => ({ ...N, turn: 1, hr: [5, 1], hl: [2, 10], hd: [0, fr(t, 1.5, 2)] }),
  shy: (t) => ({ ...N, turn: 1, hr: [6, 0], hl: [3, 9], hd: [1, 1], y: 1 }),
  cry: (t) => ({ ...N, y: 1, hd: [0, 1], hl: [-4, -3 + fr(t, 6, 2)], hr: [4, -3 + fr(t + 0.08, 6, 2)] }),
  hold: () => ({ ...N, hl: [-3, 10], hr: [4, 10] }),
  phone: (t) => ({ ...N, turn: 1, hr: [6, 7], hl: [3, 10], hd: [1, 1], y: fr(t, 1.2, 2) }),
  read: (t) => ({ ...N, turn: 1, hr: [8, 9], hl: [2, 10], hd: [1, 1] }),
  sing: (t, o) => ({ ...N, turn: 1, hr: [6, 0], hl: [-10, 8 + fr(t, 2, 2) * 2], y: fr(t, 3.2, 2) }),
  guitar: (t, o) => ({ ...N, turn: 1, hl: [-13, 6 + fr(t, 2, 2)], hr: [5, [11, 13, 15, 13][fr(t, 8, 4)]], y: fr(t, 3.2, 2), hd: [0, fr(t, 1.6, 2)] }),
  drum: (t) => ({ ...N, hl: [-9, fr(t, 6, 2) ? 4 : 12], hr: [9, fr(t, 6, 2) ? 12 : 4], y: fr(t, 3, 2) }),
  keys: (t) => ({ ...N, turn: 1, hl: [4 + fr(t, 7, 3), 12 + fr(t, 7, 2)], hr: [10 + fr(t + 0.4, 6, 3), 12 + fr(t + 0.3, 6, 2)], y: fr(t, 1.8, 2) }),
  dance: (t, o) => { const k = o.k ?? fr(t, 3.4, 4), q = [{ hl: [-13, -8], hr: [8, 9], fl: [-6, 0], fr: [6, -2], lean: -2, y: 1 }, { hl: [-7, 9], hr: [7, 9], y: -1 }, { hl: [-8, 9], hr: [13, -8], fl: [-6, -2], fr: [6, 0], lean: 2, y: 1 }, { hl: [-12, 2], hr: [12, 2], y: -1 }][k % 4]; return { ...N, ...q }; },
  bow: () => ({ ...N, turn: 2, lean: 7, hd: [4, 6], hl: [0, 14], hr: [3, 14] }),
  shiver: (t) => ({ ...N, lean: fr(t, 10, 2) ? 0 : 1, hl: [5, 7], hr: [-5, 8], hd: [0, 1] }),
  stretch: (t) => ({ ...N, hl: [-16, -9], hr: [16, -9], y: -1, hd: [0, -1] }),
  lookup: () => ({ ...N, turn: 1, hd: [-1, -1], up: 1 }),
  shock: (t, o) => ({ ...N, y: (o.u ?? t * 3) < 0.3 ? -4 : 0, hl: [-17, -2], hr: [17, -2], fl: [-6, 0], fr: [6, 0] }),
  shrug: () => ({ ...N, hl: [-12, 5], hr: [12, 5], y: -1 }),
  tug: (t) => ({ ...N, turn: 2, lean: -3, hr: [11, 9 + fr(t, 6, 2)], hl: [9, 11], fl: [-7, 0], fr: [4, 0] }),
  // seated: hips sit `seat` px above the ground; front view (behind a desk) or side view
  sit: (t) => ({ ...N, sit: 1, y: fr(t, 1.4, 2), hl: [-6, 13], hr: [6, 13], fl: [-4, 0], fr: [4, 0] }),
  sitside: (t) => ({ ...N, sit: 2, turn: 2, y: fr(t, 1.4, 2), hl: [7, 13], hr: [9, 13] }),
  write: (t, o) => ({ ...N, sit: 1, turn: 1, y: fr(t, 1.1, 2), hl: [-6, 13], hr: [5 + [0, 1, 2, 1, 3, 2][fr(t, 9, 6)], 12 + fr(t, 9, 2)], hd: [1, 2] }),
  legshake: (t) => ({ ...POSES.write(t, {}), fr: [4, fr(t, 12, 2) ? -2 : 0] }),
  nap: (t) => ({ ...N, sit: 1, y: 6 + fr(t, 0.9, 2), hl: [-9, 8], hr: [9, 8], hd: [2, 5], down: 1 }),
  wake: (t, o) => ({ ...N, sit: 1, y: (o.u ?? t * 4) < 0.5 ? -5 : 0, hl: [-11, -1], hr: [11, -1] }),
  eat: (t) => ({ ...N, turn: 1, hr: fr(t, 2, 2) ? [5, 0] : [7, 8], hl: [2, 10] }),
  crouch: (t) => ({ ...N, sit: 2, seat: 6, turn: 2, y: fr(t, 1.2, 2), hl: [8, 8], hr: [9, 9] }),
  lie: (t) => ({ ...N, lie: 1, y: fr(t, 0.8, 2) }),
  hug: (t) => ({ ...N, turn: 2, lean: 2, hr: [12, 6], hl: [12, 9], hd: [2, 1] }),
  grind: (t) => { const k = [0, 3, 6, 3][fr(t, 9, 4)]; return { ...N, sit: 2, seat: 7, turn: 2, lean: 2 + (k >> 2), hl: [9 + k, 11], hr: [11 + k, 11], hd: [2, 1] }; },
  throwpot: (t) => ({ ...N, sit: 2, turn: 2, lean: 2, hl: [12, 9 + fr(t, 5, 2)], hr: [14, 9 + fr(t + 0.1, 5, 2)], hd: [2, 1] }),
  dig: (t) => { const k = fr(t, 4, 3); return { ...N, turn: 2, lean: [2, 6, 4][k], hl: [[4, -2], [10, 13], [8, 8]][k], hr: [[7, -4], [14, 15], [12, 8]][k], fl: [-6, 0], fr: [6, 0] }; },
  hammer: (t) => { const k = fr(t, 5, 4); return { ...N, turn: 2, lean: [0, 0, 4, 3][k], hr: [[4, -10], [3, -11], [15, 9], [14, 8]][k], hl: [7, 10] }; },
  drink: (t, o) => ({ ...N, turn: 1, hr: [6, (o.u ?? 1) < 0.4 ? 6 : -1], hl: [2, 9], hd: [0, (o.u ?? 1) < 0.4 ? 0 : -1] }),
  overhead: (t) => ({ ...N, turn: 1, hl: [-15, -10], hr: [15, -10], y: fr(t, 2, 2) }),
  push: (t) => ({ ...N, turn: 2, lean: 6, hl: [14, 5], hr: [15, 8], fl: [-9 + fr(t, 5, 2) * 2, 0], fr: [2 - fr(t, 5, 2) * 2, 0], y: fr(t, 5, 2) }),
  back: (t) => ({ ...N, back: 1, y: fr(t, 1.4, 2) }),
  backwalk: (t) => ({ ...N, back: 1, y: fr(t, 6, 2) ? 0 : -1, fl: [-4, fr(t, 6, 2) ? -2 : 0], fr: [4, fr(t, 6, 2) ? 0 : -2], hl: [-9, fr(t, 6, 2) ? 14 : 17], hr: [9, fr(t, 6, 2) ? 17 : 14] }),
};

// ---------------------------------------------------------------- parts
const FACE = [5, 7, 8, 9, 9, 10, 10, 10, 10, 10, 10, 10, 10, 10, 9, 8, 7];               // half widths, chin upward
const SKULL = [4, 7, 9, 10, 11, 11, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 11, 11, 10];  // half widths, crown downward (starts 26 above the chin)
const BANGS = {                                                                         // fringe depth below the hairline for x = -10..10
  short: [6, 6, 5, 4, 5, 6, 5, 4, 3, 4, 5, 6, 5, 4, 3, 4, 5, 6, 5, 6, 7], bob: [9, 8, 6, 6, 6, 7, 6, 6, 6, 7, 6, 6, 6, 7, 6, 6, 6, 7, 6, 8, 9], long: [10, 9, 7, 5, 4, 3, 2, 1, 1, 2, 3, 4, 5, 5, 6, 6, 5, 5, 6, 8, 10],
  pony: [8, 7, 5, 5, 6, 6, 5, 4, 3, 2, 2, 3, 4, 5, 5, 4, 4, 5, 5, 6, 8], spiky: [5, 7, 4, 3, 5, 7, 4, 2, 4, 6, 4, 2, 4, 7, 4, 3, 5, 7, 4, 5, 7], curly: [7, 7, 6, 5, 6, 6, 5, 5, 6, 6, 5, 4, 5, 6, 5, 5, 6, 6, 5, 6, 7],
  bun: [7, 5, 4, 3, 2, 1, 1, 0, 0, 0, 1, 1, 0, 0, 1, 1, 2, 3, 4, 5, 7], bald: Array(21).fill(-3), part: [8, 7, 6, 6, 5, 5, 4, 3, 2, 1, 0, 2, 3, 4, 5, 6, 6, 6, 6, 7, 8],
};
function limb(P, x0, y0, x1, y1, l1, l2, bend, r, cU, cL, edge) {                        // two bones by IK; returns the joint
  const dx = x1 - x0, dy = y1 - y0, d = Math.min(l1 + l2 - 0.01, Math.max(Math.abs(l1 - l2) + 0.01, Math.hypot(dx, dy))), a = Math.atan2(dy, dx), k = Math.acos(clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1));
  const jx = x0 + Math.cos(a + k * bend) * l1, jy = y0 + Math.sin(a + k * bend) * l1, ex = x0 + Math.cos(a) * Math.hypot(dx, dy), ey = y0 + Math.sin(a) * Math.hypot(dx, dy);
  if (edge) { P.thick(x0, y0, jx, jy, r + 2, edge); P.thick(jx, jy, ex, ey, r + 2, edge); }
  P.thick(jx, jy, ex, ey, r, cL); P.thick(x0, y0, jx, jy, r, cU); return [jx, jy];
}
export const EYES = ['open', 'closed', 'happy', 'sad', 'wide', 'down', 'wink', 'angry', 'heart', 'star', 'dead', 'side', 'sleepy'];
export const MOUTHS = ['smile', 'flat', 'open', 'sing', 'frown', 'o', 'grin', 'wave', 'cat', 'none'];
function eye(P, x, y, kind, A, far) {
  const I = 'ink', w = far ? 2 : 3;
  if (kind === 'open' || kind === 'sad' || kind === 'angry' || kind === 'side') { P.rect(x, y, w, 4, I); P.rect(x, y + 3, w, 1, A.eyeC); P.set(kind === 'side' ? x + w - 1 : x, y + 1, '#ffffff'); if (kind === 'sad') { P.set(x + (far ? 0 : 2), y, A.S[1]); } }
  else if (kind === 'closed' || kind === 'sleepy') { P.rect(x, y + 2, w, 1, I); if (kind === 'sleepy') P.rect(x, y + 3, w, 1, A.S[0]); }
  else if (kind === 'down') { P.rect(x, y + 2, w, 2, I); P.rect(x, y + 1, w, 1, A.S[0]); }
  else if (kind === 'happy') { P.set(x - 1, y + 3, I); P.set(x, y + 2, I); P.set(x + 1, y + 1, I); P.set(x + 2, y + 2, I); if (!far) P.set(x + 3, y + 3, I); }
  else if (kind === 'wide') { P.rect(x - 1, y - 1, w + 2, 6, I); P.rect(x, y, w, 4, '#ffffff'); P.rect(x + (far ? 0 : 1), y + 1, 1, 2, I); }
  else if (kind === 'dead') { P.set(x, y, I); P.set(x + 2, y, I); P.set(x + 1, y + 1, I); P.set(x, y + 2, I); P.set(x + 2, y + 2, I); }
  else if (kind === 'heart') { P.rect(x - 1, y, 2, 2, 'r2'); P.rect(x + 2, y, 2, 2, 'r2'); P.rect(x - 1, y + 1, 5, 1, 'r2'); P.rect(x, y + 2, 3, 1, 'r2'); P.set(x + 1, y + 3, 'r2'); }
  else if (kind === 'star') { P.rect(x + 1, y - 1, 1, 5, 'y2'); P.rect(x - 1, y + 1, 5, 1, 'y2'); P.set(x + 1, y + 1, '#ffffff'); }
}
function mouth(P, x, y, kind) {
  const I = '#7a2d3a';
  if (kind === 'smile') { P.rect(x - 1, y + 1, 3, 1, I); P.set(x - 2, y, I); P.set(x + 2, y, I); }
  else if (kind === 'flat') P.rect(x - 1, y, 3, 1, I);
  else if (kind === 'open') { P.rect(x - 1, y, 3, 2, I); P.set(x, y + 1, 'r3'); }
  else if (kind === 'sing') { P.rect(x - 1, y - 1, 3, 4, I); P.rect(x, y + 1, 1, 1, 'r3'); }
  else if (kind === 'frown') { P.rect(x - 1, y, 3, 1, I); P.set(x - 2, y + 1, I); P.set(x + 2, y + 1, I); }
  else if (kind === 'o') P.rect(x, y, 2, 2, I);
  else if (kind === 'grin') { P.rect(x - 2, y, 5, 2, '#ffffff'); P.rect(x - 2, y + 2, 5, 1, I); P.set(x - 3, y, I); P.set(x + 3, y, I); }
  else if (kind === 'wave') { P.set(x - 2, y, I); P.set(x - 1, y + 1, I); P.set(x, y, I); P.set(x + 1, y + 1, I); P.set(x + 2, y, I); }
  else if (kind === 'cat') { P.set(x - 2, y, I); P.set(x - 1, y + 1, I); P.set(x, y, I); P.set(x + 1, y + 1, I); P.set(x + 2, y, I); }
}
function backHair(P, A, cx, chin, turn) {                                                // hair behind the body: long / pony / bun
  const [d, m] = A.H, s = turn === 2 ? -3 : 0;
  if (A.hair === 'long') { for (let y = -18; y < 15; y++) { const k = y < 10 ? 12 : 12 - (y - 9); P.rect(cx - k + s, chin + y, 2 * k + 1 - (turn === 2 ? 4 : 0), 1, y % 5 === 4 ? d : m); } }
  if (A.hair === 'pony') { const bx = turn === 2 ? -14 : 10; P.rect(cx + bx - 1, chin - 21, 5, 4, A.acc === 'bow' ? 'r2' : m); for (let y = 0; y < 17; y++) P.rect(cx + bx + (turn === 2 ? -1 : 1) - (y > 12 ? 0 : 1), chin - 18 + y, y > 12 ? 3 : 5, 1, y % 6 === 5 ? d : m); }
}
function head(P, A, cx, chin, o) {
  const [d, m, l] = A.H, [sd, sm, sl] = A.S, turn = o.turn | 0, f = turn === 0 ? 0 : turn === 1 ? 2 : 5, back = o.back, hs = A.hair;
  const wide = hs === 'curly' ? 1 : 0, long = hs === 'long' || hs === 'bob' || hs === 'elder';
  if (hs === 'bun') { P.ell(cx - (turn === 2 ? 3 : 0), chin - 28, 5, 4, m); P.rect(cx - 5, chin - 25, 11, 1, d); }
  if (hs !== 'bald') for (let i = 0; i < SKULL.length; i++) { const k = SKULL[i] + wide + (hs === 'curly' && i % 3 === 0 ? 1 : 0); P.rect(cx - k, chin - 26 + i, 2 * k + 1, 1, m); }
  if (hs === 'spiky') for (const [x, h] of [[-9, 3], [-4, 5], [1, 4], [6, 5], [10, 2]]) for (let j = 0; j < h; j++) P.rect(cx + x - ((h - j) >> 1), chin - 25 - (h - j - 1), Math.max(1, h - j), 1, m);
  if (hs === 'bob') for (let y = -9; y <= 1; y++) P.rect(cx - 13, chin + y, 27, 1, m);
  if (back) {
    if (hs === 'long') for (let y = -8; y < 16; y++) P.rect(cx - (y > 11 ? 10 : 12), chin + y, y > 11 ? 21 : 25, 1, m); else if (hs !== 'bald') for (let y = -8; y < (hs === 'bob' ? 2 : -2); y++) P.rect(cx - 11 + (y > -5 ? 1 : 0), chin + y, 23 - (y > -5 ? 2 : 0), 1, m);
    if (hs !== 'bob' && hs !== 'long') P.rect(cx - 5, chin - 2, 11, 3, sm);
    P.rect(cx - 6, chin - 23, 8, 1, l); P.rect(cx - 8, chin - 21, 4, 1, l); for (let k = -8; k <= 8; k += 4) P.rect(cx + k, chin - 14, 1, 9, d);
    accessory(P, A, cx, chin, turn, true); return;
  }
  // face
  for (let i = 0; i < FACE.length; i++) { const k = FACE[i], y = chin - i, x0 = cx - k + Math.min(f, 3), x1 = cx + k + (turn === 2 ? 1 : 0); P.rect(x0, y, x1 - x0 + 1, 1, sm); if (i < 3) P.rect(x0, y, x1 - x0 + 1, 1, i === 0 ? sd : sm); }
  if (turn === 2) { P.set(cx + 12, chin - 6, sm); P.rect(cx - 5, chin - 8, 3, 4, sm); P.rect(cx - 4, chin - 7, 1, 2, sd); } else if (!long) { P.rect(cx - 12 + (turn ? 1 : 0), chin - 9, 2, 4, sm); if (!turn) P.rect(cx + 11, chin - 9, 2, 4, sm); P.set(cx - 11 + (turn ? 1 : 0), chin - 7, sd); }
  // side hair
  if (hs !== 'bald') {
    const bk = turn === 2 ? 9 : turn === 1 ? 4 : 2, end = long ? 1 : -9;
    for (let y = -20; y <= end; y++) { P.rect(cx - 12, chin + y, bk + (y < -10 ? 2 : 0), 1, m); if (turn < 2) P.rect(cx + 13 - (turn ? 1 : 2), chin + y, turn ? 1 : 2, 1, m); }
    if (hs === 'long') for (let y = 0; y < 8; y++) { P.rect(cx - 12, chin + y, 3, 1, m); if (turn < 2) P.rect(cx + 10, chin + y, 3, 1, m); }
    const B = BANGS[hs] ?? BANGS.short; for (let i = 0; i < 21; i++) { const x = cx - 10 + i, dep = 3 + B[i]; P.rect(x, chin - 21, 1, dep, m); P.set(x, chin - 21 + dep - 1, d); if (dep < 11 && dep > 3 && x > cx - 12 + bk + 2 && x < cx + 11) P.set(x, chin - 21 + dep, sd); }
    P.rect(cx - 5, chin - 24, 7, 1, l); P.rect(cx - 7, chin - 23, 3, 1, l); P.rect(cx + 4, chin - 23, 2, 1, l);
  } else P.rect(cx - 4, chin - 20, 5, 1, sl);
  // features
  const up = (o.up ? -1 : 0) + (o.down ? 2 : 0), ey = chin - 10 + up; let kind = o.eyes ?? 'open';
  const bl = kind === 'open' || kind === 'side' || kind === 'sad'; if (bl && o.t != null) { const c = (o.t + hash(A.seed) * 3.1) % 3.3; if (c < 0.13) kind = 'closed'; }
  const ex2 = cx + 4 + f - (turn === 2 ? 2 : 0), ex1 = cx - 7 + f;
  eye(P, ex2, ey, kind === 'wink' ? 'closed' : kind, A, turn === 2); if (turn < 2) eye(P, ex1, ey, kind === 'wink' ? 'open' : kind, A, false);
  if (kind === 'sad' || kind === 'angry' || o.brow) { const g = kind === 'angry' || o.brow === 'angry'; P.rect(ex2, ey - 2 - (g ? 1 : 0), 2, 1, m); P.set(ex2 + (g ? 2 : 2), ey - (g ? 3 : 1), m); P.set(ex2 - 1, ey - (g ? 2 : 3), m); if (turn < 2) { P.rect(ex1 + 1, ey - 2 - (g ? 1 : 0), 2, 1, m); P.set(ex1, ey - (g ? 3 : 1), m); P.set(ex1 + 3, ey - (g ? 2 : 3), m); } }
  if (o.blush !== false) { P.rect(ex2 + (turn === 2 ? -1 : 2), ey + 5, turn === 2 ? 2 : 3, 1, 'p2'); if (turn < 2) P.rect(ex1 - 2, ey + 5, 3, 1, 'p2'); if (o.blush === 'big') { P.rect(ex2 + 1, ey + 6, 3, 1, 'p2'); if (turn < 2) P.rect(ex1 - 1, ey + 6, 3, 1, 'p2'); } }
  mouth(P, cx + f + (turn === 2 ? 2 : 0), chin - 4 + Math.min(1, up), o.mouth ?? 'smile');
  if (A.glasses) { const g = 'ink'; P.frame(ex2 - 1, ey - 1, turn === 2 ? 5 : 6, 6, u(g)); if (turn < 2) { P.frame(ex1 - 2, ey - 1, 6, 6, u(g)); P.rect(ex1 + 4, ey + 1, Math.max(1, ex2 - ex1 - 5), 1, g); } }
  if (o.tear) { const ty = ey + 4 + (Math.floor((o.t ?? 0) * 6) % 5); P.rect(ex2 + 1, ty, 1, 2, 'b2'); if (turn < 2) P.rect(ex1 + 1, ty - 1, 1, 2, 'b2'); }
  if (o.sweat) { P.rect(cx + 10, chin - 17, 2, 3, 'b3'); P.set(cx + 10, chin - 18, 'b3'); }
  accessory(P, A, cx, chin, turn, false);
}
const u = c => C[c] ?? c;
function accessory(P, A, cx, chin, turn, back) {
  const a = A.acc;
  if (a === 'clip' && !back) { P.rect(cx - 8, chin - 18, 4, 2, 'p2'); P.set(cx - 7, chin - 18, '#ffffff'); }
  if (a === 'bow') { const x = cx + (turn === 2 ? -10 : 7), y = chin - 24; P.rect(x - 3, y - 1, 3, 4, 'r2'); P.rect(x + 1, y - 1, 3, 4, 'r2'); P.rect(x, y, 1, 2, 'r1'); }
  if (a === 'cap') { for (let i = 0; i < 8; i++) P.rect(cx - SKULL[i] - 1, chin - 27 + i, 2 * SKULL[i] + 3, 1, i === 7 ? A.capC?.[1] ?? 'r1' : A.capC?.[0] ?? 'r2'); if (!back) P.rect(cx + (turn ? 6 : -9), chin - 19, turn ? 12 : 19, 2, A.capC?.[1] ?? 'r1'); }
  if (a === 'headphones') { for (let i = 0; i < 5; i++) P.rect(cx - SKULL[i] - 1, chin - 28 + i, 2 * SKULL[i] + 3, 1, i < 2 ? 'k1' : 'k0'); P.rect(cx - 14, chin - 14, 4, 8, 'r2'); P.rect(cx - 14, chin - 14, 1, 8, 'r1'); if (turn < 2) P.rect(cx + 11, chin - 14, 4, 8, 'r2'); }
  if (a === 'beanie') { for (let i = 0; i < 9; i++) P.rect(cx - SKULL[i] - 1, chin - 28 + i, 2 * SKULL[i] + 3, 1, i > 6 ? A.capC?.[1] ?? 't1' : A.capC?.[0] ?? 't2'); P.rect(cx - 2, chin - 31, 5, 3, 'k5'); }
  if (a === 'flower') { P.rect(cx + 7, chin - 22, 3, 3, 'p3'); P.set(cx + 8, chin - 21, 'y2'); P.set(cx + 8, chin - 23, 'p2'); P.set(cx + 10, chin - 21, 'p2'); }
  if (a === 'hairpin') { P.rect(cx - 9, chin - 29, 19, 1, 'y1'); P.rect(cx + 9, chin - 30, 2, 3, 'y2'); P.rect(cx + 10, chin - 27, 1, 5, 'r2'); }
}

const L = new Pix(110, 110), OX = 55, OY = 96;
export const metrics = { height: 58, head: 26, width: 27 };
/** draw one actor; (x, gy) = the ground point between the feet. Returns the anchor points in P's coordinates (head top, hands, mouth) for bubbles and props. */
export function actor(P, A, x, gy, o = {}) {
  x = Math.round(x); gy = Math.round(gy); const t = o.t ?? 0, st = o.hold ? 0 : t, J = (POSES[o.pose ?? 'stand'] ?? POSES.stand)(st, o), dir = o.dir ?? 1, B = L.clear();
  const turn = o.turn ?? J.turn, back = o.back ?? J.back, legLen = A.kid ? 12 : 16, tor = A.kid ? 13 : 16, seat = J.seat ?? 11, hipY = OY - (J.sit ? seat : legLen) + J.y, top = hipY - tor, lean = J.lean, cx = OX + lean;
  const [tb, ts] = A.top, [bb, bs] = A.bot, longS = A.sleeve === 'long', of = A.outfit, E = 'ink', skirt = A.bottom === 'skirt' || of === 'dress' || of === 'hanfu';
  if (J.lie) return lie(P, A, x, gy, o, t);
  const shL = turn === 2 ? -1 : -8, shR = turn === 2 ? 2 : 8, chin = top + 1 + J.hd[1], hx = cx + J.hd[0];
  // back hair + back arm
  const H = new Pix(110, 110); if (!back) { backHair(H, A, hx, chin, turn); H.outline(E); B.spr(H, 0, 0); }
  const armC = longS ? tb : A.S[1], armU = tb, arm = (sx, hand, bend, shadeIt) => { const X = cx + sx, Y = top + 4; limb(B, X, Y, cx + hand[0], top + hand[1], 7, 8, bend, 3, shadeIt ? ts : armU, longS ? (shadeIt ? ts : tb) : A.S[shadeIt ? 0 : 1], E); const hxx = Math.round(cx + hand[0]), hyy = Math.round(top + hand[1]); B.rect(hxx - 2, hyy - 2, 5, 5, E); B.rect(hxx - 1, hyy - 1, 3, 3, A.S[1]); };
  const over = o.armsOver ?? (J.hl[1] < -1 || J.hr[1] < -1 || J.down);
  if (turn === 2) arm(shL, J.hl, 1, true);
  // legs
  const legC = A.bottom === 'pants' ? bb : A.sock ?? A.S[1], legU = A.bottom === 'pants' || A.bottom === 'shorts' ? bb : A.S[1], bend = turn === 2 ? -1 : 0.0001;
  const leg = (hx0, foot, far) => {
    const fx = OX + foot[0], fy = OY + foot[1] - 2;
    if (J.sit === 2) { const kx = OX + 11, ky = hipY - 1; B.thick(OX + hx0, hipY - 1, kx, ky, 7, E); B.thick(kx, ky, kx + 1, OY - 3, 6, E); B.thick(kx, ky, kx + 1, OY - 3, 4, far ? bs : legC); B.thick(OX + hx0, hipY - 1, kx, ky, 5, far ? bs : legU); B.rect(kx - 2, OY - 4, 8, 5, E); B.rect(kx - 1, OY - 3, 6, 3, A.shoe); return; }
    limb(B, OX + hx0, hipY - 1, fx, fy, legLen / 2, legLen / 2 + 0.5, bend, 4, far ? bs : legU, far ? bs : legC, E);
    const tw = turn === 2 ? 2 : turn === 1 ? 1 : 0; B.rect(fx - 4 + tw, fy - 1, 8, 4, E); B.rect(fx - 3 + tw, fy, 6, 2, A.shoe); B.rect(fx - 3 + tw, fy + 1, 6, 1, A.shoe2 ?? 'k3');
  };
  if (!(J.sit === 1 && o.desk)) { leg(turn === 2 ? -1 : -4, J.fl, turn === 2); leg(turn === 2 ? 1 : 4, J.fr, false); }
  // torso
  const w0 = turn === 2 ? 6 : 8, w1 = turn === 2 ? 7 : 9, T = new Pix(110, 110);
  for (let j = 0; j < tor + 1; j++) { const k = Math.round(j < 2 ? w0 - 2 + j : w0 + (w1 - w0) * j / tor), sx = Math.round(cx - lean * j / tor); T.rect(sx - k, top + j, 2 * k + 1, 1, tb); T.rect(sx + k - 3, top + j, 4, 1, ts); }
  outfit(T, A, cx, top, tor, hipY, turn, back, lean, J);
  T.outline(E); B.spr(T, 0, 0);
  if (A.acc2 === 'backpack' && back) { B.box(cx - 8, top + 3, 17, 15, A.bagC?.[0] ?? 'r2', E, 2); B.rect(cx - 5, top + 10, 11, 5, A.bagC?.[1] ?? 'r1'); }
  const front = () => { if (turn !== 2) arm(shL, J.hl, J.hl[1] < 4 ? -1 : 1, false); arm(shR, J.hr, turn === 2 ? 1 : J.hr[1] < 4 ? 1 : -1, false); };
  if (o.item === 'guitar' && ITEMS.guitar) ITEMS.guitar(B, cx, top + 11, 1, t);
  if (!over) front();
  // head
  const F = new Pix(110, 110); head(F, A, hx, chin, { ...o, turn, back, t: o.hold ? null : t, up: J.up, down: J.down ? 1 : 0, eyes: o.eyes ?? (J.down ? 'closed' : 'open') }); if (!back) face2(F, A, hx, chin, turn); F.outline(E); B.spr(F, 0, 0);
  if (over) front();
  const hand = [cx + J.hr[0], top + J.hr[1]]; if (o.item && o.item !== 'guitar' && ITEMS[o.item]) ITEMS[o.item](B, Math.round(hand[0]), Math.round(hand[1]), 1, t);
  const sx = x - OX; if (dir < 0) P.spr({ w: B.w, h: B.h, u: B.u }, x - (B.w - 1 - OX), gy - OY, { flip: true, tint: o.tint, dither: o.dither }); else P.spr({ w: B.w, h: B.h, u: B.u }, sx, gy - OY, { tint: o.tint, dither: o.dither });
  const mx = v => (dir < 0 ? x - (v - OX) : x + (v - OX));
  return { top: gy - OY + chin - 27, head: [mx(hx), gy - OY + chin - 13], hand: [mx(hand[0]), gy - OY + hand[1]], mouth: [mx(hx + 6), gy - OY + chin - 4], x: mx(hx), chin: gy - OY + chin };
}
function face2(F, A, hx, chin, turn) {                                                    // beard, headband, scholar's hat
  const d = turn === 2 ? 3 : turn === 1 ? 1 : 0;
  if (A.beard) { const [c0, c1, c2] = HAIR[A.beard] ?? HAIR.white; for (let j = 0; j < 9; j++) { const k = [4, 6, 6, 5, 5, 4, 3, 2, 1][j]; F.rect(hx - k + d, chin - 1 + j, 2 * k + 1, 1, c1); F.set(hx + d - 1, chin + j, c0); F.set(hx + d + 2, chin - 1 + j, c2); } F.rect(hx - 4 + d, chin - 4, 3, 1, c1); F.rect(hx + 2 + d, chin - 4, 3, 1, c1); }
  if (A.band) { F.rect(hx - 11, chin - 17, 22, 3, A.band[0]); F.rect(hx - 11, chin - 15, 22, 1, A.band[1]); F.rect(hx - 14, chin - 17, 4, 2, A.band[0]); F.rect(hx - 15, chin - 15, 2, 4, A.band[1]); }
  if (A.gat) { F.rect(hx - 16, chin - 18, 33, 2, 'k0'); F.rect(hx - 7, chin - 28, 15, 10, 'n2'); F.rect(hx - 5, chin - 27, 2, 8, 'n4'); F.rect(hx - 7, chin - 20, 15, 2, 'n1'); F.rect(hx - 8, chin - 1, 1, 7, 'k0'); }
}
function outfit(T, A, cx, top, tor, hipY, turn, back, lean, J) {
  const [tb, ts] = A.top, [bb, bs] = A.bot, of = A.outfit, fx = turn === 2 ? 3 : turn === 1 ? 1 : 0, base = cx - lean;
  if (A.bottom === 'skirt' || of === 'dress') { const n = J.sit ? 6 : 8, c = of === 'dress' ? A.top : A.bot; for (let j = 0; j < n; j++) { const k = 8 + Math.round(j * 0.5) - (turn === 2 ? 1 : 0); T.rect(base - k, hipY - 3 + j, 2 * k + 1, 1, c[0]); for (let q = -k + 3; q < k; q += 5) T.rect(base + q, hipY - 2 + j, 1, 1, c[1]); } }
  else if (of !== 'hanfu') T.rect(base - (turn === 2 ? 6 : 8), hipY - 2, turn === 2 ? 13 : 17, 3, bb);
  if (back) { if (of === 'hoodie') { T.rect(cx - 6, top, 13, 5, ts); } if (of === 'uniform') T.rect(cx - 8, top, 17, 3, A.top2); return; }
  if (of === 'tee' && A.print) { const x = cx - 1 + fx, y = top + 6; if (A.print === 'heart') { T.rect(x - 2, y, 2, 2, 'p2'); T.rect(x + 1, y, 2, 2, 'p2'); T.rect(x - 2, y + 1, 5, 2, 'p2'); T.rect(x - 1, y + 3, 3, 1, 'p2'); T.set(x, y + 4, 'p2'); } if (A.print === 'stripe') for (let j = 4; j < tor - 2; j += 4) T.rect(cx - 8, top + j, 17, 2, A.top2); if (A.print === 'star') { T.rect(x, y, 1, 5, 'y2'); T.rect(x - 2, y + 2, 5, 1, 'y2'); T.rect(x - 1, y + 1, 3, 3, 'y2'); } }
  if (of === 'hoodie') { T.rect(cx - 6, top, 13, 3, ts); T.rect(cx - 3 + fx, top + 3, 1, 6, A.top2); T.rect(cx + 2 + fx, top + 3, 1, 6, A.top2); T.rect(cx - 5 + fx, top + 10, 11, 5, ts); }
  if (of === 'uniform') { for (let j = 0; j < 6; j++) { T.rect(cx - 5 + fx + (j >> 1), top + j, 11 - 2 * (j >> 1), 1, A.top2); } T.rect(cx + fx - 1, top + 2, 3, 3, A.tie ?? 'r2'); T.rect(cx + fx, top + 5, 1, 6, A.tie ?? 'r2'); T.set(cx + fx - 5, top + 9, 'y2'); T.rect(cx + fx, top + 11, 1, 4, ts); }
  if (of === 'coat') { T.rect(cx + fx, top + 2, 1, tor + 4, ts); T.rect(cx - 5 + fx, top, 4, 5, ts); T.rect(cx + 2 + fx, top, 4, 5, ts); for (let j = 6; j < tor; j += 4) T.set(cx + fx - 2, top + j, 'y2'); for (let j = 0; j < 6; j++) T.rect(base - 8, hipY + j, 17, 1, j === 5 ? ts : tb); }
  if (of === 'suit') { for (let j = 0; j < 8; j++) T.rect(cx - 3 + fx + (j >> 2), top + j, 7 - 2 * (j >> 2), 1, 'k5'); T.rect(cx + fx, top + 1, 1, 7, A.tie ?? 'r2'); }
  if (of === 'sweater') { T.rect(cx - 8, top + tor - 3, 17, 2, ts); for (let q = -7; q < 8; q += 3) { T.set(cx + q, top + 6, A.top2); T.set(cx + q + 1, top + 7, A.top2); } T.rect(cx - 4 + fx, top, 9, 2, A.top2); }
  if (of === 'hanfu') { for (let j = 0; j < 9; j++) { T.rect(cx - 4 + fx + (j >> 1), top + j, 2, 1, A.top2); T.rect(cx + 4 + fx - (j >> 1), top + j, 2, 1, A.top2); } T.rect(cx - 8, top + 9, 17, 3, A.sash ?? 'r2'); T.rect(cx + 2 + fx, top + 12, 2, 7, A.sash ?? 'r2'); const n = (hipY - top) + 14; for (let j = 12; j < n; j++) { const k = 8 + ((j - 12) >> 2); T.rect(base - k, top + j, 2 * k + 1, 1, tb); T.rect(base + k - 3, top + j, 4, 1, ts); } T.rect(base - 11, top + n - 1, 23, 1, A.top2); }
  if (of === 'apron') { T.rect(cx - 5 + fx, top + 4, 11, tor + 2, A.top2); T.rect(cx - 3 + fx, top + 11, 7, 3, 'k4'); }
  if (A.scarf) { T.rect(cx - 7, top - 1, 15, 4, A.scarf[0]); T.rect(cx + 2 + fx, top + 2, 4, 9, A.scarf[0]); T.rect(cx + 2 + fx, top + 9, 4, 1, A.scarf[1]); }
  if (A.acc2 === 'backpack') { T.rect(cx - 6, top + 1, 2, 11, A.bagC?.[1] ?? 'r1'); if (turn < 2) T.rect(cx + 5, top + 1, 2, 11, A.bagC?.[1] ?? 'r1'); }
}
function lie(P, A, x, gy, o, t) {                                                        // lying on the back, head to the left (dir 1)
  const B = L.clear(), [tb, ts] = A.top, y = OY - 6; const F = new Pix(110, 110); B.rect(OX - 4, y - 6, 26, 10, tb); B.rect(OX - 4, y + 1, 26, 3, ts); B.rect(OX + 22, y - 4, 16, 7, A.bottom === 'pants' ? A.bot[0] : A.S[1]); B.rect(OX + 38, y - 6, 4, 9, A.shoe); B.outline('ink');
  head(F, A, OX - 14, y + 10 - (Math.floor(t) % 2 ? 0 : 0), { ...o, turn: 1, t: o.hold ? null : t, eyes: o.eyes ?? 'closed', mouth: o.mouth ?? 'flat' }); F.outline('ink'); B.spr(F, 0, 0);
  P.spr({ w: B.w, h: B.h, u: B.u }, o.dir === -1 ? x - (B.w - 1 - OX) : x - OX, gy - OY, { flip: o.dir === -1 }); return { top: gy - 26, head: [x - 14, gy - 10], hand: [x + 6, gy - 8], mouth: [x - 10, gy - 2], x: x - 14, chin: gy };
}

// ---------------------------------------------------------------- hand items (drawn at the front hand)
export const ITEMS = {
  axe: (P, x, y) => { P.thick(x - 2, y + 2, x + 8, y - 9, 2, 'w3'); P.poly([[x + 5, y - 13], [x + 13, y - 11], [x + 14, y - 3], [x + 8, y - 6]], C.k2); P.line(x + 13, y - 11, x + 14, y - 3, C.k4); },
  needle: (P, x, y) => { P.line(x, y, x + 9, y - 9, '#ffffff'); P.set(x + 9, y - 9, 'e0'); },
  basket: (P, x, y) => { P.poly([[x - 6, y - 5], [x + 14, y - 5], [x + 10, y + 5], [x - 2, y + 5]], C.w3); for (let i = 0; i < 5; i++) P.rect(x - 4 + i * 4, y - 4 + (i % 2), 2, 8, 'w4'); P.ell(x + 4, y - 7, 8, 3, 'w1'); P.set(x + 1, y - 9, 'w2'); P.set(x + 7, y - 8, 'g2'); },
  clay: (P, x, y) => { P.ell(x + 2, y - 4, 7, 6, 'w3'); P.ell(x, y - 6, 3, 2, 'w4'); },
  bowl: (P, x, y) => { P.poly([[x - 5, y - 6], [x + 9, y - 6], [x + 6, y + 1], [x - 2, y + 1]], C.w2); P.rect(x - 5, y - 7, 15, 2, 'w4'); P.rect(x - 3, y - 7, 11, 1, 'ink2'); },
  celadon: (P, x, y) => { P.poly([[x - 5, y - 6], [x + 9, y - 6], [x + 6, y + 1], [x - 2, y + 1]], C.t2); P.rect(x - 5, y - 7, 15, 2, 't3'); P.set(x - 1, y - 4, '#ffffff'); },
  hammer: (P, x, y) => { P.thick(x, y + 2, x + 6, y - 10, 2, 'w3'); P.box(x + 1, y - 16, 12, 7, 'k2', 'ink', 0); },
  persimmon: (P, x, y) => { P.ell(x + 2, y - 4, 4, 3, 'e4'); P.rect(x, y - 8, 5, 2, 'g2'); P.set(x, y - 5, 'e0'); },
  bugbag: (P, x, y, d, t) => { P.ell(x + 2, y + 6, 6, 7, 'y3'); P.rect(x, y - 2, 5, 3, 'r2'); for (let i = 0; i < 4; i++) if ((Math.floor(t * 4) + i) % 3) P.rect(x - 2 + (i % 2) * 5, y + 2 + (i >> 1) * 5, 2, 2, 'e5'); },
  scroll: (P, x, y) => { P.box(x - 7, y - 7, 15, 11, 'y3', 'ink', 0); P.rect(x - 8, y - 8, 2, 13, 'r2'); P.rect(x + 7, y - 8, 2, 13, 'r2'); for (let i = 0; i < 4; i++) P.rect(x - 4 + i * 3, y - 5, 1, 7, 'k1'); },
  trophy: (P, x, y) => { P.poly([[x - 3, y - 11], [x + 7, y - 11], [x + 4, y - 4], [x, y - 4]], C.y2); P.rect(x + 1, y - 4, 3, 3, 'y1'); P.rect(x - 2, y - 1, 9, 2, 'w2'); P.rect(x - 1, y - 10, 1, 4, 'y3'); },
  wood: (P, x, y) => { for (let i = 0; i < 3; i++) { P.box(x - 5, y - 4 - i * 4, 18, 5, 'w3', 'ink', 1); P.rect(x + 9, y - 3 - i * 4, 2, 3, 'w5'); } },
  spyglass: (P, x, y) => { P.thick(x - 1, y - 6, x + 9, y - 8, 4, 'y1'); P.thick(x + 9, y - 8, x + 14, y - 9, 6, 'w1'); },
  phone: (P, x, y, d, t) => { P.box(x - 1, y - 7, 6, 9, 'e6', 'ink', 1); P.rect(x, y - 6, 4, 7, 'e6'); P.rect(x + 1, y - 5, 2, 1, '#ffffff'); P.rect(x + 1, y - 3, 3, 1, 'b0'); },
  pen: (P, x, y) => { P.line(x + 1, y + 1, x + 4, y - 5, 'ink'); P.line(x + 2, y + 1, x + 5, y - 5, C.y2); },
  book: (P, x, y) => { P.box(x - 7, y - 6, 14, 9, 'k5', 'ink', 0); P.rect(x - 7, y - 6, 3, 9, 'r2'); P.rect(x, y - 5, 1, 7, 'k3'); for (let j = 0; j < 3; j++) { P.rect(x - 3, y - 4 + j * 2, 2, 1, 'k2'); P.rect(x + 2, y - 4 + j * 2, 3, 1, 'k2'); } },
  cup: (P, x, y, d, t) => { P.box(x - 1, y - 6, 7, 8, 'k5', 'ink', 0); P.rect(x, y - 3, 5, 2, 'r2'); const s = Math.floor(t * 5) % 3; P.set(x + 1, y - 9 - s, '#ffffff'); P.set(x + 3, y - 8 - ((s + 1) % 3), '#ffffff'); },
  can: (P, x, y) => { P.box(x - 1, y - 6, 6, 8, 'y2', 'ink', 0); P.rect(x, y - 3, 4, 2, 'r2'); P.rect(x, y - 5, 4, 1, 'k4'); },
  snack: (P, x, y) => { P.box(x - 3, y - 7, 10, 10, 'r2', 'ink', 1); P.rect(x - 1, y - 4, 6, 3, 'y2'); P.rect(x - 2, y - 6, 8, 1, 'r3'); },
  bread: (P, x, y) => { P.box(x - 2, y - 4, 10, 6, 'w4', 'ink', 1); P.rect(x, y - 3, 5, 1, 'w5'); },
  icecream: (P, x, y) => { P.poly([[x - 2, y - 3], [x + 4, y - 3], [x + 1, y + 4]], C.w4); P.ell(x + 1, y - 5, 3, 3, 'p3'); P.set(x, y - 7, '#ffffff'); },
  letter: (P, x, y) => { P.box(x - 2, y - 6, 12, 8, 'k5', 'ink', 0); P.line(x - 1, y - 5, x + 4, y - 2, C.k3); P.line(x + 4, y - 2, x + 8, y - 5, C.k3); P.rect(x + 3, y - 3, 2, 2, 'r2'); },
  mic: (P, x, y) => { P.rect(x, y - 1, 2, 6, 'k0'); P.ell(x + 1, y - 4, 2, 2, 'k3'); P.rect(x - 1, y - 2, 5, 1, 'k1'); },
  flower: (P, x, y) => { P.rect(x + 1, y - 7, 1, 8, 'g2'); P.ell(x + 1, y - 9, 3, 3, 'r2'); P.rect(x, y - 10, 2, 2, 'r3'); P.set(x + 3, y - 4, 'g3'); },
  umbrella: (P, x, y) => { P.rect(x, y - 30, 1, 32, 'ink'); for (let j = 0; j < 9; j++) { const k = Math.round(19 * Math.sqrt(1 - ((9 - j) / 9.5) ** 2)); P.rect(x - k, y - 39 + j, 2 * k + 1, 1, 'r2'); P.rect(x + Math.round(k * 0.45), y - 39 + j, Math.round(k * 0.55), 1, 'r1'); } P.rect(x - 19, y - 30, 39, 1, 'ink'); P.rect(x, y - 41, 1, 2, 'ink'); },
  balloon: (P, x, y, d, t) => { const s = Math.round(Math.sin(t * 2) * 1); P.line(x, y, x + s, y - 22, 'k3'); P.ell(x + s, y - 29, 6, 7, 'r2'); P.rect(x + s - 3, y - 33, 2, 3, 'r3'); },
  bag: (P, x, y) => { P.box(x - 5, y + 1, 12, 12, 'k5', 'ink', 0); P.rect(x - 3, y + 5, 8, 3, 'g2'); P.frame(x - 2, y - 2, 6, 4, C.ink); },
  camera: (P, x, y) => { P.box(x - 4, y - 6, 13, 9, 'k1', 'ink', 1); P.ell(x + 2, y - 2, 3, 3, 'k0'); P.ell(x + 2, y - 2, 1, 1, 'b2'); P.rect(x + 5, y - 5, 2, 1, 'y2'); },
  lantern: (P, x, y, d, t) => { P.line(x, y, x + 5, y + 3, C.w1); P.rect(x + 2, y + 4, 8, 1, 'w1'); P.box(x + 2, y + 5, 8, 9, 'e4', 'ink', 1); P.rect(x + 5, y + 7, 2, 5, 'e0'); },
  sword: (P, x, y) => { P.thick(x, y, x + 15, y - 14, 2, 'k4'); P.line(x + 1, y, x + 16, y - 14, 'ink'); P.thick(x - 2, y - 3, x + 3, y + 3, 2, 'y1'); },
  star: (P, x, y, d, t) => { P.rect(x + 1, y - 9, 1, 7, 'e0'); P.rect(x - 2, y - 6, 7, 1, 'e0'); P.rect(x, y - 7, 3, 3, 'e1'); },
  gamepad: (P, x, y) => { P.box(x - 7, y - 4, 14, 7, 'k4', 'ink', 2); P.rect(x - 5, y - 1, 3, 1, 'ink'); P.rect(x - 4, y - 2, 1, 3, 'ink'); P.set(x + 2, y - 1, 'r2'); P.set(x + 4, y - 2, 'b2'); },
  guitar: (P, x, y, d, t) => { P.thick(x - 2, y, x - 21, y - 10, 4, 'ink'); P.thick(x - 3, y, x - 20, y - 9, 2, 'w3'); P.rect(x - 25, y - 14, 6, 6, 'ink'); P.rect(x - 24, y - 13, 4, 4, 'w2'); P.ell(x + 3, y + 2, 8, 7, 'ink'); P.ell(x - 3, y, 5, 5, 'ink'); P.ell(x + 3, y + 2, 7, 6, 'w4'); P.ell(x - 3, y, 4, 4, 'w4'); P.ell(x + 1, y + 1, 2, 2, 'w0'); P.rect(x + 6, y + 1, 1, 4, 'w1'); },
};

// ---------------------------------------------------------------- small figure for wide shots and crowds (13 x 25)
export function mini(P, A, x, gy, o = {}) {
  x = Math.round(x); gy = Math.round(gy); const t = o.t ?? 0, B = new Pix(26, 34), cx = 13, g = 31, [d, m, l] = A.H, S = A.S, pose = o.pose ?? 'stand', back = o.back || pose === 'back' || pose === 'backwalk';
  const w = pose === 'walk' || pose === 'run' || pose === 'backwalk' ? fr(t + hash(A.seed) * 0.4, pose === 'run' ? 12 : 8, 4) : -1, sit = /sit|write|nap|legshake/.test(pose), bob = w >= 0 ? (w % 2 ? -1 : 0) : fr(t + hash(A.seed), 1.5, 2) ? 0 : 1, nap = pose === 'nap' ? 3 : 0, y = g - (sit ? 13 : 15) + bob + (pose === 'jump' || pose === 'cheer' ? -(fr(t + hash(A.seed) * 0.5, 4, 2) * 3) : 0) + nap;
  const lx = w < 0 ? [-2, 1] : [[-4, 2], [-2, 0], [2, -4], [0, -2]][w]; const lc = A.bottom === 'pants' ? A.bot[0] : S[1];
  if (!sit) { B.rect(cx + lx[0], y + 8, 2, g - y - 8, lc); B.rect(cx + lx[1], y + 8, 2, g - y - 8, lc); B.rect(cx + lx[0], g - 1, 3, 1, A.shoe); B.rect(cx + lx[1], g - 1, 3, 1, A.shoe); }
  if (A.hair === 'long' && !back) B.rect(cx - 6, y - 8, 12, 14, m);
  B.rect(cx - 4, y, 8, 9, A.top[0]); B.rect(cx + 2, y, 2, 9, A.top[1]); if (A.bottom === 'skirt' || A.outfit === 'dress' || A.outfit === 'hanfu') B.rect(cx - 5, y + 7, 10, A.outfit === 'hanfu' ? 7 : 4, A.outfit === 'dress' || A.outfit === 'hanfu' ? A.top[0] : A.bot[0]);
  const up = pose === 'cheer' || pose === 'wave'; B.rect(cx - 6, y + (pose === 'cheer' ? -6 : 1), 2, pose === 'cheer' ? 8 : 6, A.sleeve === 'long' ? A.top[0] : S[1]); B.rect(cx + 4, y + (up ? -6 : 1), 2, up ? 8 : 6, A.sleeve === 'long' ? A.top[1] : S[1]);
  const hy = y - 11; if (A.hair === 'long' && back) B.rect(cx - 6, hy + 2, 12, 15, m); for (let j = 0; j < 11; j++) { const k = [3, 5, 6, 6, 6, 6, 6, 6, 6, 5, 4][j]; B.rect(cx - k, hy + j, 2 * k, 1, j < 5 || back ? m : S[1]); } if (!back) { B.rect(cx - 6, hy + 4, 2, 4, m); B.rect(cx + 4, hy + 4, 2, A.hair === 'bob' || A.hair === 'long' ? 6 : 3, m); if (A.hair === 'bob') B.rect(cx - 6, hy + 4, 2, 6, m); const e = nap || o.eyes === 'closed'; B.rect(cx - 2, hy + (e ? 7 : 6), 1, e ? 1 : 2, 'ink'); B.rect(cx + 2, hy + (e ? 7 : 6), 1, e ? 1 : 2, 'ink'); B.rect(cx - 3, hy + 8, 1, 1, 'p2'); B.rect(cx + 3, hy + 8, 1, 1, 'p2'); } B.rect(cx - 3, hy + 1, 3, 1, l);
  if (A.glasses && !back) B.rect(cx - 3, hy + 6, 7, 1, 'ink');
  if (A.beard && !back) { const c = (HAIR[A.beard] ?? HAIR.white)[1]; B.rect(cx - 3, hy + 9, 6, 3, c); B.rect(cx - 2, hy + 12, 4, 2, c); } if (A.band && !back) B.rect(cx - 6, hy + 3, 12, 2, A.band[0]); if (A.gat) { B.rect(cx - 9, hy + 3, 18, 1, 'k0'); B.rect(cx - 4, hy - 2, 8, 5, 'k0'); } if (o.load) { B.poly([[cx + 3, y + 1], [cx + 12, y + 1], [cx + 10, y + 6], [cx + 5, y + 6]], C.w3); B.rect(cx + 5, y - 1, 6, 2, 'w1'); }
  if (A.acc2 === 'backpack') B.rect(cx - (back ? 3 : 6), y + 1, back ? 6 : 2, 7, A.bagC?.[0] ?? 'r2');
  B.outline('ink'); P.spr({ w: B.w, h: B.h, u: B.u }, x - cx, gy - g, { flip: (o.dir ?? 1) < 0, tint: o.tint, dither: o.dither }); return { top: gy - g + hy - 1, x, head: [x, gy - g + hy + 5], hand: [x + 5, gy - g + y + 6] };
}
