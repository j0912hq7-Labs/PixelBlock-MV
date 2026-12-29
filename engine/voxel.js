// PixelBlock MV · Original voxel renderer. Raw WebGL 1, no external libraries.
// The picture depends only on the arguments of render(): the same inputs always draw the same frame.
// Textures, the character and all UI are original pixel art made in code; no game assets are used.
// Timed block edits (place, mine with cracks, shards and a dropped item that flies to the player), lyric text built from
// blocks with blueprint ghosts, film-set props and crew members, canvas panels in the world (screens, boards, MG cards),
// projection of world points for MG overlays, textured and flat MG looks, stars and a moon, and an orthographic diorama
// camera with tilt-shift.
// Blocks appear, fall or rise once and stop, they never bounce; nothing shakes. `fov` may change per frame (FOV animation).

export function mulberry32(a) {
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
function valueNoise(seed) {
  const hash = (x, z) => { let h = Math.imul(x, 374761393) + Math.imul(z, 668265263) + Math.imul(seed, 69069); h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; };
  const s = t => t * t * (3 - 2 * t);
  return (x, z) => {
    const xi = Math.floor(x), zi = Math.floor(z), u = s(x - xi), v = s(z - zi);
    const a = hash(xi, zi), b = hash(xi + 1, zi), c = hash(xi, zi + 1), d = hash(xi + 1, zi + 1);
    const top = a + (b - a) * u, bottom = c + (d - c) * u;
    return top + (bottom - top) * v;
  };
}

// ---------- vectors and column-major matrices ----------
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const rad = d => d * Math.PI / 180;
const mix = (a, b, k) => Array.isArray(a) ? a.map((v, i) => v + (b[i] - v) * k) : a + (b - a) * k;
export const M = {
  ident: () => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]),
  mul(a, b) { const o = new Float32Array(16); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k]; o[i * 4 + j] = s; } return o; },
  chain(...ms) { return ms.reduce((a, b) => M.mul(a, b)); },
  persp(fovy, aspect, n, f) { const t = 1 / Math.tan(fovy / 2), nf = 1 / (n - f); return new Float32Array([t / aspect, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) * nf, -1, 0, 0, 2 * f * n * nf, 0]); },
  ortho(l, r, b, t, n, f) { return new Float32Array([2 / (r - l), 0, 0, 0, 0, 2 / (t - b), 0, 0, 0, 0, -2 / (f - n), 0, -(r + l) / (r - l), -(t + b) / (t - b), -(f + n) / (f - n), 1]); },
  lookAt(e, c, up) {
    const z = norm(sub(e, c)), x = norm(cross(up, z)), y = cross(z, x);
    return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -(x[0] * e[0] + x[1] * e[1] + x[2] * e[2]), -(y[0] * e[0] + y[1] * e[1] + y[2] * e[2]), -(z[0] * e[0] + z[1] * e[1] + z[2] * e[2]), 1]);
  },
  translate(x, y, z) { const m = M.ident(); m[12] = x; m[13] = y; m[14] = z; return m; },
  rotX(a) { const c = Math.cos(a), s = Math.sin(a); return new Float32Array([1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]); },
  rotZ(a) { const c = Math.cos(a), s = Math.sin(a); return new Float32Array([c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]); },
  rotY(a) { const c = Math.cos(a), s = Math.sin(a); return new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]); },
  size(s) { const m = M.ident(); m[0] = m[5] = m[10] = s; return m; },   // a fixed size for small things (shards, items), never animated
  apply(m, v) { return [0, 1, 2, 3].map(j => m[j] * v[0] + m[4 + j] * v[1] + m[8 + j] * v[2] + m[12 + j] * v[3]); },
};

// ---------- blocks and the texture atlas ----------
export const B = { air: 0, grass: 1, dirt: 2, stone: 3, planks: 4, log: 5, leaves: 6, glass: 7, books: 8, water: 9, sand: 10, brick: 11, lamp: 12, path: 13, wool: 14,
  gold: 15, glow: 16, concrete: 17, ore: 18, bench: 19 };
const T = { grassTop: 0, grassSide: 1, dirt: 2, stone: 3, planks: 4, logSide: 5, logTop: 6, leaves: 7, glass: 8, books: 9, water: 10, sand: 11, brick: 12, lamp: 13, white: 14, path: 15,
  crack: 16, wool: 20, gold: 21, glow: 22, concrete: 23, ore: 24, benchTop: 25, benchSide: 26 };   // crack: 16-19, four stages
const SEE_SET = new Set([B.air, B.leaves, B.glass, B.water]), SEE_THROUGH = { has: id => SEE_SET.has(id >= 32 ? XB[id].t : id) };
function tileOf(id, face) { if (id >= 32) id = XB[id].t;                  // face: 0 +x, 1 -x, 2 +y, 3 -y, 4 +z, 5 -z
  switch (id) {
    case B.grass: return face === 2 ? T.grassTop : face === 3 ? T.dirt : T.grassSide;
    case B.log: return face === 2 || face === 3 ? T.logTop : T.logSide;
    case B.books: return face === 2 || face === 3 ? T.planks : T.books;
    case B.bench: return face === 2 ? T.benchTop : face === 3 ? T.planks : T.benchSide;
    case B.dirt: return T.dirt; case B.stone: return T.stone; case B.planks: return T.planks; case B.leaves: return T.leaves;
    case B.glass: return T.glass; case B.water: return T.water; case B.sand: return T.sand; case B.brick: return T.brick;
    case B.lamp: return T.lamp; case B.path: return T.path; case B.wool: return T.wool; case B.gold: return T.gold;
    case B.glow: return T.glow; case B.concrete: return T.concrete; case B.ore: return T.ore; default: return T.white;
  }
}
// 1 leaves sway, 2 emissive, 3 water, 4 shiny metal, 5 screen (unlit picture at its own colours: monitors, signs that glow)
const flagOf = id => (id >= 32 ? XB[id].f ?? flagOf(XB[id].t) : id === B.leaves ? 1 : id === B.lamp || id === B.glow ? 2 : id === B.water ? 3 : id === B.gold ? 4 : 0);
const FACES = [
  { n: [1, 0, 0], a: 0, s: 1 }, { n: [-1, 0, 0], a: 0, s: 0 }, { n: [0, 1, 0], a: 1, s: 1 },
  { n: [0, -1, 0], a: 1, s: 0 }, { n: [0, 0, 1], a: 2, s: 1 }, { n: [0, 0, -1], a: 2, s: 0 },
];

function paintAtlas(seed) {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d'), img = g.createImageData(256, 256), d = img.data, rnd = mulberry32(seed);
  const put = (tile, x, y, [r, gg, b, a = 255]) => { const i = ((Math.floor(tile / 16) * 16 + y) * 256 + (tile % 16) * 16 + x) * 4; d[i] = r; d[i + 1] = gg; d[i + 2] = b; d[i + 3] = a; };
  const shade = ([r, g2, b], k) => [r * k, g2 * k, b * k].map(v => Math.max(0, Math.min(255, Math.round(v))));
  const books = [[150, 40, 40], [40, 70, 140], [60, 120, 60], [170, 125, 40], [100, 50, 120]];
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    put(T.grassTop, x, y, shade([95, 159, 64], 0.82 + rnd() * 0.3));
    put(T.dirt, x, y, shade([134, 96, 67], 0.8 + rnd() * 0.35));
    put(T.stone, x, y, shade([125, 125, 125], 0.78 + rnd() * 0.35));
    put(T.sand, x, y, shade([219, 207, 163], 0.9 + rnd() * 0.14));
    const jag = 3 + ((x * 7 + 3) % 3);
    put(T.grassSide, x, y, y < jag ? shade([95, 159, 64], 0.85 + rnd() * 0.25) : shade([134, 96, 67], 0.8 + rnd() * 0.35));
    const seam = y % 4 === 3, knot = (x + (y >> 2) * 5) % 11 === 0;
    put(T.planks, x, y, seam ? [120, 92, 55] : shade([184, 148, 95], knot ? 0.75 : 0.9 + rnd() * 0.14));
    put(T.logSide, x, y, shade([102, 81, 51], (x % 4 === 0 ? 0.7 : 0.9) + rnd() * 0.15));
    const ring = Math.hypot(x - 7.5, y - 7.5);
    put(T.logTop, x, y, ring > 7 ? [102, 81, 51] : shade([176, 140, 90], Math.floor(ring) % 2 ? 0.85 : 1));
    put(T.leaves, x, y, rnd() < 0.16 ? [0, 0, 0, 0] : shade([58, 120, 40], 0.72 + rnd() * 0.42));
    const frame = x === 0 || y === 0 || x === 15 || y === 15, streak = (x === y + 3 || x === y + 4) && x > 2 && x < 13;
    put(T.glass, x, y, frame ? [218, 232, 238] : streak ? [236, 248, 255] : [0, 0, 0, 0]);
    const shelf = y < 2 || y > 13 || y === 7 || y === 8;
    put(T.books, x, y, shelf ? shade([184, 148, 95], 0.9) : shade(books[(x + (y > 8 ? 2 : 0)) % 5], x % 3 === 2 ? 0.6 : 0.95));
    put(T.water, x, y, shade([50, 95, 190], 0.85 + 0.12 * Math.sin((x + y * 0.5) * 0.9) + rnd() * 0.06));
    const by = y % 8, bx = (x + (Math.floor(y / 8) % 2) * 4) % 8;
    put(T.brick, x, y, by === 7 || bx === 7 ? [196, 188, 178] : shade([160, 72, 56], 0.85 + rnd() * 0.2));
    put(T.lamp, x, y, Math.abs(x - 7.5) > 6.5 || Math.abs(y - 7.5) > 6.5 ? [90, 60, 30] : shade([255, 214, 120], 0.88 + rnd() * 0.16));
    put(T.white, x, y, [255, 255, 255]);
    put(T.path, x, y, shade([150, 124, 80], 0.8 + rnd() * 0.3));
  }
  // second row: four crack stages (alpha overlays that grow from the centre), knit wool, gold, glow, concrete, ore, workbench
  const cr = mulberry32(seed + 77), paths = [];
  for (let b = 0; b < 7; b++) {
    let x = 7.5, y = 7.5, a = b / 7 * Math.PI * 2 + cr() * 0.5; const pts = [];
    for (let s = 0; s < 12; s++) { a += (cr() - 0.5) * 1.0; x += Math.cos(a); y += Math.sin(a); pts.push([Math.round(x), Math.round(y)]); }
    paths.push(pts);
  }
  for (let st = 0; st < 4; st++) for (const pts of paths) for (let s = 0; s < 3 + st * 3; s++) {
    const [x, y] = pts[s]; if (x >= 0 && y >= 0 && x < 16 && y < 16) put(T.crack + st, x, y, [24, 18, 14, 255]);
  }
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    put(T.wool, x, y, shade([238, 238, 234], 0.9 + ((x + (y >> 1)) % 4 === 0 ? -0.08 : 0.03) + rnd() * 0.05));
    const edge = x === 0 || y === 0 ? 1.16 : x === 15 || y === 15 ? 0.74 : 1, shine = Math.abs(x - y - 2) < 1.5 && x > 3 && x < 13 ? 1.16 : 1;
    put(T.gold, x, y, shade([232, 184, 64], edge * shine * (0.94 + rnd() * 0.08)));
    const r = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5));
    put(T.glow, x, y, r > 6.5 ? [176, 168, 156] : shade([255, 248, 232], 1 - Math.max(0, r - 3) * 0.035));
    put(T.concrete, x, y, shade([228, 228, 224], 0.96 + rnd() * 0.05));
    put(T.ore, x, y, shade([125, 125, 125], 0.78 + rnd() * 0.35));
    put(T.benchTop, x, y, x % 5 === 0 || y % 5 === 0 ? [112, 84, 50] : shade([188, 150, 96], 0.9 + rnd() * 0.12));
    const tool = (x >= 3 && x <= 4 && y >= 3 && y <= 12) || (y >= 3 && y <= 4 && x >= 3 && x <= 7) || (x >= 10 && x <= 11 && y >= 5 && y <= 12);
    put(T.benchSide, x, y, tool ? [70, 74, 82] : y % 4 === 3 ? [120, 92, 55] : shade([184, 148, 95], 0.9 + rnd() * 0.12));
  }
  for (const [ox, oy] of [[3, 4], [10, 3], [6, 10], [11, 11]]) for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1], [2, 1]]) put(T.ore, ox + dx, oy + dy, dx + dy === 0 ? [180, 250, 250] : [70, 205, 215]);
  g.putImageData(img, 0, 0);
  return c;
}

// Flat look: each tile is one colour from the scene palette with a thin ink frame, so blocks read as flat
// MG shapes and a build shows its blocks. Crack overlays keep their pixels; glass keeps only its frame.
const FLAT = { [T.grassTop]: '#8fa070', [T.grassSide]: '#7f8f6a', [T.dirt]: '#8e5a3c', [T.stone]: '#5b6e93', [T.planks]: '#d2a46a', [T.logSide]: '#7a5534',
  [T.logTop]: '#b9875a', [T.leaves]: '#6a9a62', [T.books]: '#e58a4e', [T.water]: '#1d3b6e', [T.sand]: '#e9d3a5', [T.brick]: '#c96f4a', [T.lamp]: '#ffd27a',
  [T.white]: '#ffffff', [T.path]: '#b8945f', [T.wool]: '#F4EFE6', [T.gold]: '#EABF83', [T.glow]: '#7fe3ea', [T.concrete]: '#F4EFE6', [T.ore]: '#5b6e93',
  [T.benchTop]: '#d2a46a', [T.benchSide]: '#a87a45' };
function paintFlatAtlas(src) {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d'); g.drawImage(src, 0, 0);
  for (const [k, hex] of Object.entries(FLAT)) {
    const tile = +k, x = (tile % 16) * 16, y = Math.floor(tile / 16) * 16;
    g.clearRect(x, y, 16, 16);
    if (tile === T.glass) { g.fillStyle = '#bfe6ea'; g.fillRect(x, y, 16, 2); g.fillRect(x, y + 14, 16, 2); g.fillRect(x, y, 2, 16); g.fillRect(x + 14, y, 2, 16); continue; }
    g.fillStyle = hex; g.fillRect(x, y, 16, 16);
    if (tile === T.white) continue;           // characters and props sample the middle of this tile: no frame
    g.fillStyle = 'rgba(11,20,38,0.5)'; g.fillRect(x, y, 16, 1); g.fillRect(x, y + 15, 16, 1); g.fillRect(x, y + 1, 1, 14); g.fillRect(x + 15, y + 1, 1, 14);
  }
  return c;
}

// ---------- the world ----------
// a scene may use any number of coloured blocks: { t: base block id, c: [r, g, b] tint, f?: flag } registered under ids 32..255
export const XB = {}; let nextId = 32; const xbKey = new Map();
export function blk(t, c, f) { const k = [t, c, f].join('|'); if (xbKey.has(k)) return xbKey.get(k); if (nextId > 255) throw new Error('too many block colours'); XB[nextId] = { t, c, f }; xbKey.set(k, nextId); return nextId++; }
const baseOf = id => (id >= 32 ? XB[id].t : id), tintOf = id => (id >= 32 ? XB[id].c : [1, 1, 1]);
export class World {
  constructor(w, h, d) { this.w = w; this.h = h; this.d = d; this.cells = new Uint8Array(w * h * d); }
  get(x, y, z) { return x < 0 || y < 0 || z < 0 || x >= this.w || y >= this.h || z >= this.d ? B.air : this.cells[(y * this.d + z) * this.w + x]; }
  set(x, y, z, id) { if (x >= 0 && y >= 0 && z >= 0 && x < this.w && y < this.h && z < this.d) this.cells[(y * this.d + z) * this.w + x] = id; }
  fill(x0, y0, z0, x1, y1, z1, id) { for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) this.set(x, y, z, id); }
}

// A school by a lake, a lamp-lit footpath, trees, and a lyric poster ("map art") on the front wall.
export function buildSchoolWorld(seed = 7, posterLines = ['PIXEL', 'BLOCK']) {
  const W = 56, H = 34, D = 48, w = new World(W, H, D), SEA = 8;
  const n1 = valueNoise(seed), n2 = valueNoise(seed + 101), rnd = mulberry32(seed), heights = new Int16Array(W * D);
  for (let z = 0; z < D; z++) for (let x = 0; x < W; x++) {
    let h = Math.round(8.6 + 3.4 * n1(x * 0.065, z * 0.065) + 1.4 * n2(x * 0.17, z * 0.17));
    if (((x - 10) / 7) ** 2 + ((z - 37) / 6.5) ** 2 < 1) h = Math.min(h, 6);
    if (x >= 23 && x <= 47 && z >= 6 && z <= 29) h = 10;
    if (z >= 14 && z <= 20 && x <= 26) h = 10;
    heights[z * W + x] = h;
    for (let y = 0; y <= h; y++) w.set(x, y, z, y < h - 3 ? B.stone : y < h ? B.dirt : B.grass);
    if (h <= SEA) { w.set(x, h, z, B.sand); for (let y = h + 1; y <= SEA; y++) w.set(x, y, z, B.water); }
  }
  w.fill(0, 10, 16, 25, 10, 18, B.path);
  const X0 = 26, X1 = 44, Z0 = 8, Z1 = 26;
  for (let y = 11; y <= 16; y++) for (let z = Z0; z <= Z1; z++) for (let x = X0; x <= X1; x++)
    w.set(x, y, z, x === X0 || x === X1 || z === Z0 || z === Z1 ? B.brick : B.air);
  w.fill(X0 + 1, 10, Z0 + 1, X1 - 1, 10, Z1 - 1, B.planks);
  w.fill(X0 - 1, 17, Z0 - 1, X1 + 1, 17, Z1 + 1, B.planks);
  w.fill(X0 + 2, 18, Z0 + 2, X1 - 2, 18, Z1 - 2, B.planks);
  for (let x = X0 + 3; x <= X1 - 2; x += 3) for (const z of [Z0, Z1]) w.fill(x, 12, z, x, 14, z, B.glass);
  for (let z = Z0 + 3; z <= Z1 - 3; z += 3) w.fill(X1, 12, z, X1, 14, z, B.glass);
  w.fill(X0, 11, 16, X0, 13, 18, B.air);
  w.fill(X1 - 1, 11, Z0 + 1, X1 - 1, 13, Z1 - 1, B.books);
  w.set(X0 - 1, 13, 15, B.lamp); w.set(X0 - 1, 13, 19, B.lamp);
  for (const x of [6, 12, 18]) for (const z of [15, 19]) { w.fill(x, 11, z, x, 12, z, B.log); w.set(x, 13, z, B.lamp); }
  const trees = [[16, 11], [16, 24], [9, 12], [10, 23]];
  for (let k = 0; k < 80 && trees.length < 16; k++) {
    const x = 2 + Math.floor(rnd() * (W - 4)), z = 2 + Math.floor(rnd() * (D - 4)), h = heights[z * W + x];
    if (h <= SEA || (x >= 21 && x <= 49 && z >= 4 && z <= 31) || (z >= 13 && z <= 21 && x <= 27)) continue;
    if (trees.some(([a, b]) => Math.abs(a - x) + Math.abs(b - z) < 6)) continue;
    trees.push([x, z]);
  }
  for (const [x, z] of trees) {
    const h = heights[z * W + x], top = h + 4 + Math.floor(rnd() * 2);
    for (let y = h + 1; y <= top; y++) w.set(x, y, z, B.log);
    for (let dy = -2; dy <= 1; dy++) {
      const r = dy >= 0 ? 1 : 2;
      for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) {
        if (Math.abs(dx) === r && Math.abs(dz) === r && rnd() < 0.6) continue;
        if (w.get(x + dx, top + dy, z + dz) === B.air) w.set(x + dx, top + dy, z + dz, B.leaves);
      }
    }
    w.set(x, top + 2, z, B.leaves);
  }
  return { world: w, poster: { x: X0 - 0.02, y0: 12, y1: 15, z0: 20, z1: 23, lines: posterLines }, spots: { path: [4, 11, 17.5], door: [X0, 11, 17.5] } };
}

// ---------- timed block edits ----------
// place(): a block appears at t (optionally falling or rising into place from `from` until t + landIn, after a
// blueprint ghost shown from `ghost`). mine(): an existing block cracks from t0, breaks at t1 into shards and drops an
// item that flies to `to` at `collect`. All of it is a pure function of the song time passed to render().
export class Edits {
  constructor() { this.list = []; }
  place(x, y, z, id, t, o = {}) {
    this.list.push({ x, y, z, id, mined: false, on: t, off: o.off ?? Infinity, crack: o.crack ?? Infinity, land: t + (o.landIn ?? 0),
      from: o.from ?? [0, 0, 0], ghost: o.ghost ?? Infinity, tint: o.tint ?? [1, 1, 1], drop: o.drop ?? false, collect: o.collect, to: o.to });
    return this;
  }
  mine(world, x, y, z, t0, t1, o = {}) {
    this.list.push({ x, y, z, id: world.get(x, y, z), mined: true, on: -Infinity, off: t1, crack: t0, land: -Infinity,
      from: [0, 0, 0], ghost: Infinity, tint: o.tint ?? [1, 1, 1], drop: o.drop ?? true, collect: o.collect, to: o.to });
    return this;
  }
}

// 建筑字: a lyric line rasterised onto a block grid. `rows` blocks tall (a number, or 'auto'); cells come back as
// [column, row], row 0 at the bottom. Gap-keeping (防粘连): coverage alone fills the narrow gaps of ㄹ / ㅂ / ㅎ (a cell
// that is half bar, half gap counts as ink), so ㄹ turns into a solid block. Every cell-centre column and row of the
// sharp glyph is read first: each stroke centre forces its cell on, each gap centre forces its cell off, the rest follow
// coverage, so two strokes never share a run of cells. A stroke and a gap in the same cell is a conflict: the grid is
// too coarse. 'auto' takes the fewest rows from minRows with no conflict where ≥ 97 % of cell lines cross as many
// strokes as the sharp glyph. The result carries { conflicts, score } so a page can refuse a grid that loses strokes.
function gridCells(text, rows, { weight, family, fill, gap, minRun }) {
  const S = 16, c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true });
  g.font = `${weight} 100px ${family}`;
  const m0 = g.measureText(text), h0 = (m0.actualBoundingBoxAscent + m0.actualBoundingBoxDescent) || 100;
  const F = Math.floor(100 * (rows * S - 2) / h0), chars = [...text];
  g.font = `${weight} ${F}px ${family}`;
  const widths = chars.map(ch => g.measureText(ch).width), m = g.measureText(text);
  c.width = Math.ceil(widths.reduce((a, b) => a + b, 0) + gap * S * (chars.length - 1) + 4 * S); c.height = rows * S;
  g.font = `${weight} ${F}px ${family}`; g.fillStyle = '#fff'; g.textBaseline = 'alphabetic';
  let x = 2 * S;
  chars.forEach((ch, i) => { g.fillText(ch, x, 1 + m.actualBoundingBoxAscent); x += widths[i] + gap * S; });
  const W = c.width, H = c.height, d = g.getImageData(0, 0, W, H).data, cols = Math.floor(W / S), N = rows * cols;
  const ink = (px, py) => d[(py * W + px) * 4 + 3] >= 128;
  const cov = new Float32Array(N), on = new Int8Array(N), off = new Int8Array(N);
  for (let r = 0; r < rows; r++) for (let q = 0; q < cols; q++) {
    let a = 0;
    for (let y = 0; y < S; y++) for (let xx = 0; xx < S; xx++) a += d[((r * S + y) * W + q * S + xx) * 4 + 3];
    cov[r * cols + q] = a / (S * S * 255);
  }
  const MIN = minRun * S;
  const scan = (n, at) => {                      // ink runs on one sharp line: slivers dropped, hairline gaps closed
    const raw = []; let s = -1;
    for (let i = 0; i <= n; i++) { const v = i < n && at(i); if (v && s < 0) s = i; if (!v && s >= 0) { raw.push([s, i]); s = -1; } }
    const out = [];
    for (const r of raw) { if (out.length && r[0] - out[out.length - 1][1] < MIN) out[out.length - 1][1] = r[1]; else out.push(r); }
    return out.filter(r => r[1] - r[0] >= MIN);
  };
  const refCol = [], refRow = [];
  for (let q = 0; q < cols; q++) {
    const runs = scan(H, y => ink(q * S + (S >> 1), y)); refCol.push(runs.length);
    runs.forEach((r, k) => {
      on[Math.min(rows - 1, Math.floor((r[0] + r[1]) / 2 / S)) * cols + q] = 1;
      if (k) off[Math.min(rows - 1, Math.floor((runs[k - 1][1] + r[0]) / 2 / S)) * cols + q] = 1;
    });
  }
  for (let r = 0; r < rows; r++) {
    const runs = scan(W, xx => ink(xx, r * S + (S >> 1))); refRow.push(runs.length);
    runs.forEach((u, k) => {
      on[r * cols + Math.min(cols - 1, Math.floor((u[0] + u[1]) / 2 / S))] = 1;
      if (k) off[r * cols + Math.min(cols - 1, Math.floor((runs[k - 1][1] + u[0]) / 2 / S))] = 1;
    });
  }
  let conflicts = 0;
  const cell = new Int8Array(N);
  for (let i = 0; i < N; i++) { if (on[i] && off[i]) conflicts++; cell[i] = off[i] ? 0 : on[i] ? 1 : cov[i] > fill ? 1 : 0; }
  const count = (n, at) => { let k = 0, prev = 0; for (let i = 0; i < n; i++) { const v = at(i); if (v && !prev) k++; prev = v; } return k; };
  let lines = 0, same = 0;
  for (let q = 0; q < cols; q++) if (refCol[q]) { lines++; same += count(rows, r => cell[r * cols + q]) === refCol[q]; }
  for (let r = 0; r < rows; r++) if (refRow[r]) { lines++; same += count(cols, q => cell[r * cols + q]) === refRow[r]; }
  const cells = [];
  for (let r = 0; r < rows; r++) for (let q = 0; q < cols; q++) if (cell[r * cols + q]) cells.push([q, rows - 1 - r]);
  const q0 = Math.min(...cells.map(p => p[0])), q1 = Math.max(...cells.map(p => p[0]));
  return { cols: q1 - q0 + 1, rows, cells: cells.map(([q, r]) => [q - q0, r]), conflicts, score: lines ? same / lines : 1 };
}
export function textCells(text, rows = 'auto', { weight = 650, family = '"Noto Sans KR", "Malgun Gothic", sans-serif', fill = 0.5, gap = 1,
  minRun = 0.3, minRows = 12, maxRows = 26 } = {}) {
  const o = { weight, family, fill, gap, minRun };
  if (rows !== 'auto') return gridCells(text, rows, o);
  let best = null;
  for (let r = minRows; r <= maxRows; r++) {
    const gr = gridCells(text, r, o);
    if (gr.conflicts === 0 && gr.score >= 0.97) return gr;
    if (!best || gr.conflicts < best.conflicts || (gr.conflicts === best.conflicts && gr.score > best.score)) best = gr;
  }
  return best;
}

// Put text cells into the world as timed placements. right/up: unit block axes from origin (e.g. a wall: [1,0,0] and
// [0,1,0]; lying on the ground: [1,0,0] and [0,0,-1]). order: sweep (column by column), rows (floor by floor),
// random, centre (outwards), or beats (one group per time in `beats`). The scheduled times are when each block comes
// to rest, so they can sit on beats: with from + landIn a block shows up landIn earlier at `from` and falls in
// (from[1] > 0) or rises out of the ground (from[1] < 0) once. tint: [r,g,b] or (column, row) => [r,g,b].
export function buildText(edits, grid, { origin, right = [1, 0, 0], up = [0, 1, 0], depth = 1, id = B.concrete, tint = [1, 1, 1], t0 = 0, t1 = t0 + 2,
  order = 'sweep', beats, from, landIn = 0, ghost, seed = 1 } = {}) {
  const rnd = mulberry32(seed), n = grid.cells.length, cx = (grid.cols - 1) / 2, cy = (grid.rows - 1) / 2;
  const key = ([q, r]) => order === 'rows' ? r * 1000 + q : order === 'random' ? rnd() : order === 'centre' ? Math.hypot(q - cx, (r - cy) * 1.4) : q * 1000 + r;
  const ranked = grid.cells.map(cell => ({ cell, k: key(cell) })).sort((a, b) => a.k - b.k);
  const back = cross(right, up), out = [];
  ranked.forEach(({ cell: [q, r] }, i) => {
    const t = order === 'beats' && beats?.length ? beats[Math.min(beats.length - 1, Math.floor(i / n * beats.length))] : t0 + (n > 1 ? i / (n - 1) : 0) * (t1 - t0);
    const col = typeof tint === 'function' ? tint(q, r) : tint;
    for (let k = 0; k < depth; k++) {
      const p = add(add(add(origin, scale(right, q)), scale(up, r)), scale(back, -k));
      edits.place(p[0], p[1], p[2], id, t - (from ? landIn : 0), { from, landIn: from ? landIn : 0, ghost, tint: col });
      out.push(edits.list[edits.list.length - 1]);
    }
  });
  return out;
}

// Short arm swing for hits (mining, placing, downbeats): 0 at rest, 1 at full reach.
export function hitPulse(t, hits, len = 0.24) {
  let last = -Infinity;
  for (const h of hits) if (h <= t && h > last) last = h;
  const u = (t - last) / len;
  return u < 0 || u >= 1 ? 0 : u < 0.25 ? Math.sin(u / 0.25 * Math.PI / 2) : Math.cos((u - 0.25) / 0.75 * Math.PI / 2);
}

// ---------- meshes: 13 floats per vertex (pos 3, normal 3, uv 2, ao 1, flag 1, colour 3); edits add time 4 + extra 4 ----------
function faceCorners(world, x, y, z, id, f) {
  const F = FACES[f], nx = x + F.n[0], ny = y + F.n[1], nz = z + F.n[2];
  const solid = (a, b2, c2) => (SEE_THROUGH.has(world.get(a, b2, c2)) ? 0 : 1);
  const b = (F.a + 1) % 3, c = (F.a + 2) % 3, tile = tileOf(id, f), tu = (tile % 16) / 16, tv = Math.floor(tile / 16) / 16;
  const corners = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([i, j]) => {
    const p = [x, y, z]; p[F.a] += F.s; p[b] += i; p[c] += j;
    if (id === B.water && f === 2) p[1] -= 0.12;
    const o1 = [nx, ny, nz], o2 = [nx, ny, nz], o3 = [nx, ny, nz];
    o1[b] += i ? 1 : -1; o2[c] += j ? 1 : -1; o3[b] += i ? 1 : -1; o3[c] += j ? 1 : -1;
    const s1 = solid(...o1), s2 = solid(...o2), s3 = solid(...o3);
    const ao = s1 && s2 ? 0 : 3 - (s1 + s2 + s3);
    let u, v;
    if (F.a === 1) { u = p[0] - x; v = p[2] - z; } else { const hz = F.a === 0 ? 2 : 0; u = p[hz] - (hz === 0 ? x : z); v = 1 - (p[1] - y); }
    return { p, u: tu + (0.001 + u * 0.998) / 16, v: tv + (0.001 + v * 0.998) / 16, ao };
  });
  const order = corners[0].ao + corners[2].ao > corners[1].ao + corners[3].ao ? [0, 1, 2, 0, 2, 3] : [1, 2, 3, 1, 3, 0];
  return order.map(k => corners[k]);
}
function meshWorld(world) {
  const opaque = [], water = [];
  for (let y = 0; y < world.h; y++) for (let z = 0; z < world.d; z++) for (let x = 0; x < world.w; x++) {
    const id = world.get(x, y, z);
    if (id === B.air) continue;
    for (let f = 0; f < 6; f++) {
      const F = FACES[f], nb = world.get(x + F.n[0], y + F.n[1], z + F.n[2]);
      if (!SEE_THROUGH.has(nb) || nb === id) continue;
      if (id === B.water && nb !== B.air) continue;
      const out = id === B.water ? water : opaque, flag = flagOf(id);
      for (const q of faceCorners(world, x, y, z, id, f)) out.push(q.p[0], q.p[1], q.p[2], ...FACES[f].n, q.u, q.v, q.ao, flag, ...tintOf(id));
    }
  }
  return { opaque: new Float32Array(opaque), water: new Float32Array(water) };
}
const clampT = v => Math.max(-1e7, Math.min(1e7, v));
function meshEdits(world, list) {
  const out = [];
  for (const e of list) {
    const flag = flagOf(e.id), tb = tintOf(e.id), tint = (e.tint ?? [1, 1, 1]).map((v, i) => v * tb[i]);
    const tail = [clampT(e.on), clampT(e.off), clampT(e.crack), clampT(e.land), e.from[0], e.from[1], e.from[2], clampT(e.ghost)];
    for (let f = 0; f < 6; f++) {
      const F = FACES[f];
      if (!SEE_THROUGH.has(world.get(e.x + F.n[0], e.y + F.n[1], e.z + F.n[2]))) continue;   // a static block covers this face
      for (const q of faceCorners(world, e.x, e.y, e.z, e.id, f)) out.push(q.p[0], q.p[1], q.p[2], ...F.n, q.u, q.v, q.ao, flag, tint[0], tint[1], tint[2], ...tail);
    }
  }
  return new Float32Array(out);
}
export function boxes(list) {
  const out = [];
  for (const [lo, hi, col, tile = T.white, flag = 0] of list) {
    const tu = (tile % 16) / 16, tv = Math.floor(tile / 16) / 16, solidColour = tile === T.white;
    for (let f = 0; f < 6; f++) {
      const F = FACES[f], b = (F.a + 1) % 3, c = (F.a + 2) % 3;
      const pts = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([i, j]) => {
        const p = [0, 0, 0]; p[F.a] = F.s ? hi[F.a] : lo[F.a]; p[b] = i ? hi[b] : lo[b]; p[c] = j ? hi[c] : lo[c];
        const u = solidColour ? 0.5 : (i ? 0.999 : 0.001), v = solidColour ? 0.5 : (j ? 0.999 : 0.001);
        return [...p, ...F.n, tu + u / 16, tv + v / 16];
      });
      for (const k of [0, 1, 2, 0, 2, 3]) out.push(...pts[k], 3, flag, ...col);
    }
  }
  return new Float32Array(out);
}
// A flat picture in the world (screen, sign, monitor, billboard): corners bottom-left, bottom-right, top-right, top-left.
function quadData([p0, p1, p2, p3], flag) {
  const n = norm(cross(sub(p1, p0), sub(p3, p0))), uv = [[0, 1], [1, 1], [1, 0], [0, 0]], P = [p0, p1, p2, p3];
  return new Float32Array([0, 1, 2, 0, 2, 3].flatMap(k => [...P[k], ...n, uv[k][0], uv[k][1], 3, flag, 1, 1, 1]));
}
function outlineList([x, y, z]) {             // the thin dark frame around the block being aimed at
  const t = 0.022, e = 0.004, lo = [x - e, y - e, z - e], hi = [x + 1 + e, y + 1 + e, z + 1 + e], out = [];
  for (let a = 0; a < 3; a++) {
    const b = (a + 1) % 3, c = (a + 2) % 3;
    for (const sb of [lo[b], hi[b]]) for (const sc of [lo[c], hi[c]]) {
      const l = [0, 0, 0], h = [0, 0, 0]; l[a] = lo[a]; h[a] = hi[a]; l[b] = sb - t / 2; h[b] = sb + t / 2; l[c] = sc - t / 2; h[c] = sc + t / 2;
      out.push([l, h, [0.04, 0.04, 0.05], T.white, 2]);
    }
  }
  return out;
}

// Original characters (blocky proportions, own colours): the student, and a film crew member for behind-the-scenes shots.
export const STUDENT = { skin: [0.91, 0.76, 0.62], hood: [0.17, 0.24, 0.45], zip: [0.36, 0.78, 0.82], pants: [0.22, 0.22, 0.27], hair: [0.22, 0.15, 0.11], pack: [0.8, 0.47, 0.24], eye: [0.08, 0.08, 0.1] };
export const CREW = { skin: [0.86, 0.68, 0.52], hood: [0.15, 0.15, 0.17], zip: [0.92, 0.72, 0.28], pants: [0.45, 0.4, 0.31], hair: [0.1, 0.08, 0.07], pack: [0.15, 0.15, 0.17], eye: [0.08, 0.08, 0.1] };
function partsOf(p) {
  if (p.parts) return p.parts(p);
  return {
    legL: { pivot: [-0.125, 0.75, 0], list: [[[-0.25, 0, -0.125], [0, 0.75, 0.125], p.pants]] },
    legR: { pivot: [0.125, 0.75, 0], list: [[[0, 0, -0.125], [0.25, 0.75, 0.125], p.pants]] },
    body: { pivot: [0, 0.75, 0], list: [[[-0.25, 0.75, -0.125], [0.25, 1.5, 0.125], p.hood], [[-0.05, 0.9, 0.125], [0.05, 1.45, 0.14], p.zip], [[-0.2, 0.85, -0.3], [0.2, 1.38, -0.125], p.pack]] },
    armL: { pivot: [-0.375, 1.38, 0], list: [[[-0.5, 0.86, -0.125], [-0.25, 1.5, 0.125], p.hood], [[-0.5, 0.75, -0.125], [-0.25, 0.86, 0.125], p.skin]] },
    armR: { pivot: [0.375, 1.38, 0], list: [[[0.25, 0.86, -0.125], [0.5, 1.5, 0.125], p.hood], [[0.25, 0.75, -0.125], [0.5, 0.86, 0.125], p.skin]] },
    head: { pivot: [0, 1.5, 0], list: [[[-0.25, 1.5, -0.25], [0.25, 2, 0.25], p.skin], [[-0.265, 1.86, -0.265], [0.265, 2.03, 0.265], p.hair], [[-0.265, 1.55, -0.265], [0.265, 1.9, -0.12], p.hair], [[-0.17, 1.69, 0.25], [-0.07, 1.79, 0.262], p.eye], [[0.07, 1.69, 0.25], [0.17, 1.79, 0.262], p.eye]] },
  };
}
const FP_ARM = [[[-0.09, -0.09, -0.48], [0.09, 0.09, 0], STUDENT.hood], [[-0.09, -0.09, -0.62], [0.09, 0.09, -0.48], STUDENT.skin]];
const HELD = { books: [[[-0.15, -0.02, -0.82], [0.09, 0.22, -0.58], [1, 1, 1], T.books]], lamp: [[[-0.13, 0, -0.8], [0.07, 0.2, -0.6], [1, 1, 1], T.lamp]],
  pencil: [[[-0.035, 0.02, -0.98], [0.035, 0.09, -0.56], [1, 1, 1], T.gold], [[-0.03, 0.025, -1.04], [0.03, 0.085, -0.98], [0.3, 0.3, 0.32], T.white]],   // the mechanical pencil
  // board lettering: a paint brush and a stick of chalk
  brush: [[[-0.03, 0.02, -0.96], [0.03, 0.08, -0.5], [0.55, 0.38, 0.22], T.white], [[-0.035, 0.015, -1.02], [0.035, 0.085, -0.96], [0.75, 0.75, 0.78], T.white], [[-0.04, 0.01, -1.12], [0.04, 0.09, -1.02], [0.9, 0.42, 0.3], T.white]],
  chalk: [[[-0.03, 0.02, -0.86], [0.03, 0.08, -0.62], [0.97, 0.96, 0.92], T.white]] };

// Film-set props for "shooting the MV inside the block world" (original designs; local +z is the front, y = 0 the floor).
const DARK = [0.12, 0.13, 0.15], BLACK = [0.05, 0.05, 0.06], STEEL = [0.55, 0.57, 0.6], WOOD = [0.45, 0.33, 0.2];
export const PROPS = {
  tripod: () => [[[-0.36, 0, -0.22], [-0.3, 1.4, -0.16], STEEL], [[0.3, 0, -0.22], [0.36, 1.4, -0.16], STEEL], [[-0.03, 0, 0.3], [0.03, 1.4, 0.36], STEEL], [[-0.2, 1.36, -0.2], [0.2, 1.44, 0.34], DARK]],
  camera: () => [                            // origin at the tripod head (y 1.44 above the floor); the lens looks along +z
    [[-0.18, 0, -0.34], [0.18, 0.32, 0.24], DARK], [[-0.11, 0.05, 0.24], [0.11, 0.27, 0.5], BLACK],
    [[-0.09, 0.07, 0.5], [0.09, 0.25, 0.512], [0.3, 0.62, 0.78], T.white, 4],
    [[0.18, 0.04, -0.26], [0.192, 0.24, 0.06], [0.42, 0.9, 0.95], T.white, 2],
    [[-0.05, 0.32, -0.22], [0.05, 0.4, 0.02], BLACK], [[-0.035, 0.32, 0.1], [0.035, 0.38, 0.17], [1, 0.16, 0.1], T.white, 2]],
  light: () => [[[-0.03, 0, -0.03], [0.03, 1.9, 0.03], STEEL], [[-0.35, 0, -0.03], [0.35, 0.05, 0.03], STEEL], [[-0.03, 0, -0.35], [0.03, 0.05, 0.35], STEEL],
    [[-0.42, 1.7, -0.08], [0.42, 2.3, 0.04], DARK], [[-0.38, 1.74, 0.04], [0.38, 2.26, 0.06], [1, 0.95, 0.84], T.white, 2]],
  track: (len = 8) => {
    const l = [[[-0.4, 0, 0], [-0.32, 0.09, len], STEEL], [[0.32, 0, 0], [0.4, 0.09, len], STEEL]];
    for (let z = 0.2; z < len; z += 0.7) l.push([[-0.55, 0, z], [0.55, 0.045, z + 0.16], WOOD]);
    return l;
  },
  dolly: () => [[[-0.5, 0.09, -0.45], [0.5, 0.22, 0.45], DARK], [[-0.46, 0.02, -0.4], [-0.3, 0.14, -0.24], BLACK], [[0.3, 0.02, -0.4], [0.46, 0.14, -0.24], BLACK],
    [[-0.46, 0.02, 0.24], [-0.3, 0.14, 0.4], BLACK], [[0.3, 0.02, 0.24], [0.46, 0.14, 0.4], BLACK]],
  chair: () => [[[-0.3, 0, -0.25], [-0.25, 0.9, -0.2], WOOD], [[0.25, 0, -0.25], [0.3, 0.9, -0.2], WOOD], [[-0.3, 0, 0.2], [-0.25, 0.5, 0.25], WOOD], [[0.25, 0, 0.2], [0.3, 0.5, 0.25], WOOD],
    [[-0.3, 0.46, -0.25], [0.3, 0.52, 0.25], [0.12, 0.12, 0.14]], [[-0.3, 0.62, -0.26], [0.3, 0.88, -0.22], [0.12, 0.12, 0.14]]],
  boom: () => [[[-0.02, 0, -0.02], [0.02, 1.8, 0.02], STEEL], [[-0.02, 1.8, -0.02], [0.02, 1.84, 1.6], STEEL], [[-0.07, 1.72, 1.5], [0.07, 1.86, 1.9], [0.42, 0.42, 0.44]]],
  // painter's easel: the canvas face is the rectangle x ±0.9, y 0.88–2.16 at z 0.165 (EASEL_FACE); a page lays a canvas panel there
  easel: () => [[[-0.62, 0, 0.0], [-0.54, 2.4, 0.08], WOOD], [[0.54, 0, 0.0], [0.62, 2.4, 0.08], WOOD], [[-0.04, 0, -0.62], [0.04, 2.3, -0.54], WOOD],
    [[-0.04, 2.2, -0.6], [0.04, 2.28, 0.04], WOOD], [[-1.0, 0.78, 0.0], [1.0, 0.86, 0.26], WOOD], [[-0.94, 0.86, 0.1], [0.94, 2.2, 0.16], [0.93, 0.9, 0.84]]],
};
export const EASEL_FACE = { x0: -0.9, x1: 0.9, y0: 0.88, y1: 2.16, z: 0.165 };
// World corners (left-bottom, right-bottom, right-top, left-top) of a canvas laid on an easel standing at pos, turned by yaw.
export function easelCorners(pos, yaw) {
  const a = rad(yaw), c = Math.cos(a), s = Math.sin(a), F = EASEL_FACE;
  const p = (x, y) => [pos[0] + x * c + F.z * s, pos[1] + y, pos[2] - x * s + F.z * c];
  return [p(F.x0, F.y0), p(F.x1, F.y0), p(F.x1, F.y1), p(F.x0, F.y1)];
}

// ---------- shaders ----------
const ATTRS = ['aPos', 'aNor', 'aUv', 'aAo', 'aFlag', 'aCol', 'aTime', 'aExtra'];
const EDIT_VS = `
attribute vec4 aTime; attribute vec4 aExtra;    // edits: on, off, crack, land | from.xyz, ghost (constants for static meshes)
uniform float uGhost;
bool editShown() { return uGhost > 0.5 ? (uTime >= aExtra.w && uTime < aTime.x) : (uTime >= aTime.x && uTime < aTime.y); }
vec3 editOffset() {
  if (uGhost > 0.5 || uTime >= aTime.w) return vec3(0.0);
  float u = clamp((uTime - aTime.x) / max(aTime.w - aTime.x, 0.001), 0.0, 1.0);
  return aExtra.xyz * (aExtra.y > 0.0 ? 1.0 - u * u : (1.0 - u) * (1.0 - u) * (1.0 - u));   // falls accelerate, rises ease out; both stop dead
}`;
const MAIN_VS = `
attribute vec3 aPos; attribute vec3 aNor; attribute vec2 aUv; attribute float aAo; attribute float aFlag; attribute vec3 aCol;
uniform mat4 uVP; uniform mat4 uModel; uniform mat4 uLightVP; uniform float uTime; uniform vec3 uWaveO; uniform float uWaveR; uniform float uWaveOn; uniform float uWaveLift;
varying vec2 vUv; varying float vAo; varying float vFlag; varying vec3 vNor; varying vec3 vWorld; varying vec4 vLight; varying vec3 vCol; varying float vCrack;
${EDIT_VS}
void main() {
  if (!editShown()) { vUv = vec2(0.0); vAo = 0.0; vFlag = 0.0; vNor = vec3(0.0, 1.0, 0.0); vWorld = vec3(0.0); vLight = vec4(0.0); vCol = vec3(0.0); vCrack = -1.0; gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
  vec4 w = uModel * vec4(aPos, 1.0);
  w.xyz += editOffset();
  if (aFlag > 0.5 && aFlag < 1.5) { w.x += 0.05 * sin(uTime * 2.2 + w.z * 0.8 + w.y * 0.5); w.z += 0.04 * sin(uTime * 1.8 + w.x * 0.7); }
  float q = (distance(w.xz, uWaveO.xz) - uWaveR) / 0.9;
  w.y += uWaveLift * exp(-q * q) * step(0.01, uWaveR) * uWaveOn;
  vWorld = w.xyz; vNor = (uModel * vec4(aNor, 0.0)).xyz; vUv = aUv; vAo = aAo; vFlag = aFlag; vCol = aCol;
  vCrack = (uTime >= aTime.z && uTime < aTime.y) ? clamp((uTime - aTime.z) / max(aTime.y - aTime.z, 0.001), 0.0, 0.999) : -1.0;
  vLight = uLightVP * w;
  gl_Position = uVP * w;
}`;
const MAIN_FS = `
precision highp float;
uniform sampler2D uTex; uniform sampler2D uShadow;
uniform vec3 uSunDir; uniform vec3 uEye; uniform float uTime;
uniform vec3 uSunA; uniform vec3 uAmbA; uniform vec3 uFogA; uniform float uShA; uniform float uDenA; uniform vec3 uEmisA;
uniform vec3 uSunB; uniform vec3 uAmbB; uniform vec3 uFogB; uniform float uShB; uniform float uDenB; uniform vec3 uEmisB;
uniform vec3 uWaveO; uniform float uWaveR; uniform vec3 uWaveGlow;
uniform float uGhost; uniform vec3 uGhostC;
uniform sampler2D uFlatTex; uniform float uFlatA; uniform float uFlatB;
varying vec2 vUv; varying float vAo; varying float vFlag; varying vec3 vNor; varying vec3 vWorld; varying vec4 vLight; varying vec3 vCol; varying float vCrack;
float unpackDepth(vec4 c) { return dot(c, vec4(1.0, 1.0 / 255.0, 1.0 / 65025.0, 1.0 / 16581375.0)); }
float shadowAt(vec4 lp, float bias) {
  vec3 p = lp.xyz / lp.w * 0.5 + 0.5;
  if (p.x <= 0.0 || p.x >= 1.0 || p.y <= 0.0 || p.y >= 1.0 || p.z >= 1.0) return 1.0;
  float s = 0.0;
  for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++)
    s += (p.z - bias > unpackDepth(texture2D(uShadow, p.xy + vec2(float(i), float(j)) / 2048.0))) ? 0.0 : 1.0;
  return s / 9.0;
}
void main() {
  if (uGhost > 0.5) {                         // blueprint ghost of a block that is planned but not placed yet
    vec2 l = abs(fract(vUv * 16.0) - 0.5) * 2.0;
    gl_FragColor = vec4(uGhostC * 0.6, 0.14 + 0.62 * step(0.84, max(l.x, l.y)));
    return;
  }
  vec3 N = normalize(vNor);
  float d = distance(vWorld.xz, uWaveO.xz);
  float k = step(d, uWaveR);
  if (mix(uFlatA, uFlatB, k) > 0.5) {           // MG flat: palette colour, ink frame, three face tones, no texture or bloom
    vec4 ft = texture2D(uFlatTex, vUv);
    if (ft.a < 0.5) discard;
    vec3 fb = ft.rgb * vCol;
    if (vCrack >= 0.0) { vec4 cr = texture2D(uTex, (vec2(floor(vCrack * 4.0), 1.0) + fract(vUv * 16.0)) / 16.0); fb = mix(fb, vec3(0.043, 0.078, 0.149), cr.a); }
    vec3 fc = fb * (N.y > 0.5 ? 1.0 : (N.y < -0.5 ? 0.62 : (abs(N.x) > 0.5 ? 0.88 : 0.76))) * mix(0.84, 1.0, vAo / 3.0);
    if (vFlag > 1.5 && vFlag < 2.5) fc = fb * 1.06;
    if (vFlag > 4.5) fc = fb;
    float ff = 1.0 - exp(-mix(uDenA, uDenB, k) * distance(uEye, vWorld));
    gl_FragColor = vec4(mix(fc, mix(uFogA, uFogB, k), ff) * 0.6, 1.0);
    return;
  }
  vec4 tex = texture2D(uTex, vUv);
  if (tex.a < 0.5) discard;
  vec3 base = tex.rgb * vCol;
  if (vCrack >= 0.0) { vec4 cr = texture2D(uTex, (vec2(floor(vCrack * 4.0), 1.0) + fract(vUv * 16.0)) / 16.0); base = mix(base, base * 0.22, cr.a); }
  vec3 sunC = mix(uSunA, uSunB, k); vec3 amb = mix(uAmbA, uAmbB, k); vec3 fogC = mix(uFogA, uFogB, k);
  float shaderOn = mix(uShA, uShB, k); float dens = mix(uDenA, uDenB, k);
  float ao = mix(0.45, 1.0, vAo / 3.0);
  float ndl = max(dot(N, uSunDir), 0.0);
  float sh = shaderOn > 0.5 ? shadowAt(vLight, 0.0012 + 0.0025 * (1.0 - ndl)) : 1.0;
  float face = N.y > 0.5 ? 1.0 : (N.y < -0.5 ? 0.5 : (abs(N.x) > 0.5 ? 0.6 : 0.8));
  vec3 classic = base * face * ao * (amb + sunC) * 0.62;
  vec3 lit = base * (amb * ao + sunC * ndl * sh);
  vec3 col = mix(classic, lit, shaderOn);
  if (vFlag > 1.5 && vFlag < 2.5) col = base * (1.3 + 0.1 * shaderOn) * mix(uEmisA, uEmisB, k);
  if (vFlag > 2.5 && vFlag < 3.5) {
    vec3 V = normalize(uEye - vWorld);
    float fres = pow(1.0 - max(V.y, 0.0), 4.0);
    float ripple = 0.5 + 0.5 * sin(vWorld.x * 3.1 + uTime * 2.0) * sin(vWorld.z * 2.7 - uTime * 1.6);
    vec3 R = reflect(-V, vec3(0.0, 1.0, 0.0));
    float glint = pow(max(dot(R, uSunDir), 0.0), 80.0);
    col = mix(col, fogC * (0.9 + 0.1 * ripple), (0.25 + 0.6 * fres) * shaderOn) + sunC * glint * 3.0 * shaderOn;
  }
  if (vFlag > 3.5 && vFlag < 4.5) { vec3 V = normalize(uEye - vWorld); col += sunC * pow(max(dot(reflect(-V, N), uSunDir), 0.0), 24.0) * 0.9 * sh * (0.3 + 0.7 * shaderOn); }
  if (vFlag > 4.5) col = base;
  float fog = 1.0 - exp(-dens * distance(uEye, vWorld));
  float toSun = max(dot(normalize(vWorld - uEye), uSunDir), 0.0);
  col = mix(col, mix(fogC, sunC, pow(toSun, 8.0) * 0.35 * shaderOn), fog);
  col += uWaveGlow * (1.0 - smoothstep(0.0, 0.6, abs(d - uWaveR))) * step(0.01, uWaveR);
  gl_FragColor = vec4(col * 0.6, 1.0);
}`;
const SHADOW_VS = `
attribute vec3 aPos; attribute vec2 aUv; attribute float aFlag;
uniform mat4 uLightVP; uniform mat4 uModel; uniform float uTime; varying vec2 vUv;
${EDIT_VS}
void main() {
  if (!editShown()) { vUv = vec2(0.0); gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
  vec4 w = uModel * vec4(aPos, 1.0);
  w.xyz += editOffset();
  if (aFlag > 0.5 && aFlag < 1.5) { w.x += 0.05 * sin(uTime * 2.2 + w.z * 0.8 + w.y * 0.5); w.z += 0.04 * sin(uTime * 1.8 + w.x * 0.7); }
  vUv = aUv; gl_Position = uLightVP * w;
}`;
const SHADOW_FS = `
precision highp float; uniform sampler2D uTex; varying vec2 vUv;
vec4 packDepth(float d) { vec4 e = fract(d * vec4(1.0, 255.0, 65025.0, 16581375.0)); e -= e.yzww * vec4(1.0 / 255.0, 1.0 / 255.0, 1.0 / 255.0, 0.0); return e; }
void main() { if (texture2D(uTex, vUv).a < 0.5) discard; gl_FragColor = packDepth(gl_FragCoord.z); }`;
const QUAD_VS = `attribute vec2 aQ; varying vec2 vQ; void main() { vQ = aQ; gl_Position = vec4(aQ, 0.0, 1.0); }`;
const SKY_FS = `
precision highp float; varying vec2 vQ;
uniform vec3 uF; uniform vec3 uR; uniform vec3 uU; uniform float uTx; uniform float uTy;
uniform vec3 uSunDir; uniform vec3 uSunR; uniform vec3 uSunU; uniform vec3 uSunC; uniform vec3 uZen; uniform vec3 uHor; uniform float uShader; uniform float uTime; uniform float uClouds;
uniform float uPlain;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void main() {
  vec3 d = normalize(uF + vQ.x * uTx * uR + vQ.y * uTy * uU);
  vec3 col = mix(uHor, uZen, clamp(d.y * 1.8 + 0.08, 0.0, 1.0));
  if (uPlain > 0.5) { gl_FragColor = vec4(col * 0.6, 1.0); return; }   // MG stage: a plain backdrop, the sky is drawn by cards
  float night = clamp(-uSunDir.y * 4.0 + 0.2, 0.0, 1.0);          // square stars and a square moon once the sun is down
  if (night > 0.0 && d.y > 0.0) col += vec3(step(0.9965, hash(floor(d.xz / (d.y + 0.35) * 190.0)))) * night * 0.85;
  if (dot(d, -uSunDir) > 0.0 && max(abs(dot(d, uSunR)), abs(dot(d, uSunU))) < 0.035) col = mix(col, vec3(0.9, 0.93, 1.0), night);
  float s = dot(d, uSunDir);
  if (s > 0.0) {
    if (max(abs(dot(d, uSunR)), abs(dot(d, uSunU))) < 0.045) col = uSunC * 1.6;
    col += uSunC * pow(s, 22.0) * 0.4 * uShader;
  }
  if (d.y > 0.02) {
    vec2 p = d.xz / d.y * 60.0 + vec2(uTime * 1.2, 0.0);
    float c = step(0.62, hash(floor(p / 12.0)));
    col = mix(col, mix(vec3(1.0), uSunC, 0.25 * uShader), c * uClouds * smoothstep(0.02, 0.2, d.y) * (1.0 - 0.7 * night));
  }
  gl_FragColor = vec4(col * 0.6, 1.0);
}`;
const POST_FS = `
precision highp float; varying vec2 vQ;
uniform sampler2D uScene; uniform vec2 uPx; uniform vec2 uSunUv; uniform float uSunVis; uniform float uShader; uniform float uTilt; uniform float uFocus; uniform float uVig;
vec3 sc(vec2 uv) { return texture2D(uScene, uv).rgb / 0.6; }
vec3 bright(vec2 uv) { vec3 c = sc(uv); return c * smoothstep(0.95, 1.5, dot(c, vec3(0.299, 0.587, 0.114))); }
void main() {
  vec2 uv = vQ * 0.5 + 0.5;
  vec3 col = sc(uv);
  if (uTilt > 0.0) {                          // tilt-shift for the diorama look: sharp band at uFocus, soft above and below
    float r = uTilt * smoothstep(0.12, 0.48, abs(uv.y - uFocus)); vec3 acc = col;
    for (int i = 0; i < 8; i++) { float a = float(i) * 0.7854; vec2 o = vec2(cos(a), sin(a)) * uPx; acc += sc(uv + o * r) + sc(uv + o * r * 0.5); }
    col = acc / 17.0;
  }
  vec3 b = vec3(0.0);
  for (int i = 0; i < 12; i++) { float a = float(i) * 0.5236; vec2 o = vec2(cos(a), sin(a)); b += bright(uv + o * uPx * 7.0) + 0.6 * bright(uv + o * uPx * 18.0); }
  col += b / 12.0 * 0.3 * uShader;
  vec2 st = (uSunUv - uv) / 48.0; vec2 p = uv; float decay = 1.0; vec3 rays = vec3(0.0);
  for (int i = 0; i < 48; i++) { p += st; rays += bright(p) * decay; decay *= 0.955; }
  col += rays / 48.0 * 0.5 * uShader * uSunVis;
  vec3 graded = col; graded = graded / (graded + vec3(0.72)) * 1.6;
  graded = mix(vec3(dot(graded, vec3(0.299, 0.587, 0.114))), graded, 1.24);
  col = mix(col, graded, uShader);
  col *= mix(1.0, smoothstep(1.35, 0.4, length(vQ * vec2(1.0, 0.8))), (0.12 + 0.24 * uShader) * uVig);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

// Looks, switchable per section and blendable with a sweeping wave ("material/shader pack" switching).
// emissive tints lamps and glow blocks (neon); every key not given falls back to white light.
export const STYLES = {
  vanilla: { shader: 0, zenith: [0.47, 0.65, 1.0], horizon: [0.74, 0.85, 1.0], sun: [1, 1, 0.95], ambient: [0.6, 0.62, 0.7], fog: 0.01 },
  golden: { shader: 1, zenith: [0.26, 0.42, 0.78], horizon: [1.0, 0.66, 0.4], sun: [1.4, 0.98, 0.6], ambient: [0.25, 0.3, 0.44], fog: 0.02 },
  night: { shader: 1, zenith: [0.02, 0.04, 0.12], horizon: [0.08, 0.12, 0.25], sun: [0.32, 0.42, 0.72], ambient: [0.07, 0.09, 0.16], fog: 0.03 },
  dusk: { shader: 1, zenith: [0.22, 0.2, 0.45], horizon: [1.0, 0.52, 0.5], sun: [1.35, 0.72, 0.62], ambient: [0.28, 0.24, 0.38], fog: 0.022 },
  overcast: { shader: 1, zenith: [0.55, 0.6, 0.66], horizon: [0.78, 0.8, 0.82], sun: [0.55, 0.56, 0.58], ambient: [0.55, 0.57, 0.62], fog: 0.03 },
  neon: { shader: 1, zenith: [0.03, 0.02, 0.1], horizon: [0.16, 0.05, 0.22], sun: [0.25, 0.3, 0.6], ambient: [0.06, 0.06, 0.14], fog: 0.035, emissive: [0.55, 1.2, 1.35] },
  clay: { shader: 1, zenith: [0.78, 0.84, 0.92], horizon: [0.98, 0.9, 0.84], sun: [0.78, 0.74, 0.7], ambient: [0.62, 0.6, 0.62], fog: 0.006 },
  // night sky with the study room's fluorescent light (cool, bright ambient) and the café break (warm, lamp-lit)
  yaja: { shader: 1, zenith: [0.03, 0.05, 0.14], horizon: [0.12, 0.17, 0.32], sun: [0.62, 0.7, 0.95], ambient: [0.4, 0.43, 0.52], fog: 0.02, clouds: 0 },
  snack: { shader: 1, zenith: [0.1, 0.05, 0.18], horizon: [0.62, 0.3, 0.32], sun: [1.15, 0.78, 0.5], ambient: [0.45, 0.36, 0.32], fog: 0.018, emissive: [1.35, 1.0, 0.62], clouds: 0.03 },
  nightNeon: { shader: 1, zenith: [0.03, 0.02, 0.1], horizon: [0.2, 0.06, 0.26], sun: [0.25, 0.3, 0.6], ambient: [0.2, 0.2, 0.34], fog: 0.03, emissive: [0.55, 1.2, 1.35], clouds: 0 },
  duskSet: { shader: 1, zenith: [0.22, 0.2, 0.45], horizon: [1.0, 0.52, 0.5], sun: [1.35, 0.72, 0.62], ambient: [0.34, 0.3, 0.42], fog: 0.016, clouds: 0.35 },
  // MG stages: flat palette blocks with ink frames on a plain backdrop (the sky is made of cards), no bloom or vignette
  mgNight: { shader: 0, flat: 1, plain: 1, vignette: 0, zenith: [0.043, 0.078, 0.149], horizon: [0.114, 0.231, 0.431], sun: [1, 1, 1], ambient: [1, 1, 1], fog: 0 },
  mgNeon: { shader: 0, flat: 1, plain: 1, vignette: 0, zenith: [0.06, 0.03, 0.16], horizon: [0.3, 0.11, 0.38], sun: [1, 1, 1], ambient: [1, 1, 1], fog: 0 },
  mgPaper: { shader: 0, flat: 1, plain: 1, vignette: 0, zenith: [0.937, 0.902, 0.831], horizon: [0.957, 0.937, 0.902], sun: [1, 1, 1], ambient: [1, 1, 1], fog: 0 },
  mgDusk: { shader: 0, flat: 1, plain: 1, vignette: 0, zenith: [0.114, 0.231, 0.431], horizon: [0.914, 0.655, 0.478], sun: [1, 1, 1], ambient: [1, 1, 1], fog: 0 },
};

// the camera matrix without a GL context, so the pixel layer can be pinned to the block world from Node
export function viewProj(o, aspect) {
  let fwd; if (o.target) fwd = norm(sub(o.target, o.eye)); else { const y = rad(o.yaw), p = rad(o.pitch); fwd = [Math.cos(p) * Math.cos(y), Math.sin(p), Math.cos(p) * Math.sin(y)]; }
  const proj = o.ortho ? M.ortho(-o.ortho * aspect, o.ortho * aspect, -o.ortho, o.ortho, -200, 400) : M.persp(rad(o.fov || 70), aspect, 0.08, 400); return M.mul(proj, M.lookAt(o.eye, add(o.eye, fwd), [0, 1, 0]));
}
function compile(gl, vs, fs, attrs) {
  const p = gl.createProgram();
  for (const [src, type] of [[vs, gl.VERTEX_SHADER], [fs, gl.FRAGMENT_SHADER]]) {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  attrs.forEach((name, i) => gl.bindAttribLocation(p, i, name));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const cache = {}; p.u = name => (name in cache ? cache[name] : (cache[name] = gl.getUniformLocation(p, name)));
  return p;
}
function target(gl, w, h, filter) {
  const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  const depth = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, depth); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, w, h);
  const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return { fb, tex, w, h };
}
function pixelTexture(gl, canvas, filter = gl.NEAREST) {
  const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  return tex;
}

// A lyric poster painted as pixel "map art": hard-edged text, limited palette, nearest-neighbour sampling.
function paintPoster(lines) {
  const c = document.createElement('canvas'); c.width = c.height = 384;
  const g = c.getContext('2d');
  g.fillStyle = '#efe2c4'; g.fillRect(0, 0, 384, 384);
  g.fillStyle = '#6b4a2b'; g.fillRect(0, 0, 384, 18); g.fillRect(0, 366, 384, 18); g.fillRect(0, 0, 18, 384); g.fillRect(366, 0, 18, 384);
  g.fillStyle = '#e9a03c'; g.fillRect(250, 46, 60, 60);
  g.fillStyle = '#2b3f73'; g.font = '900 104px "Noto Sans KR", "Malgun Gothic"'; g.textAlign = 'center'; g.textBaseline = 'middle';
  lines.forEach((line, i) => g.fillText(line, 192, 170 + i * 118));
  const img = g.getImageData(0, 0, 384, 384), d = img.data;
  for (let i = 0; i < d.length; i += 4) { const dark = d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11 < 150; if (dark && d[i + 2] > d[i]) { d[i] = 43; d[i + 1] = 63; d[i + 2] = 115; } }
  g.putImageData(img, 0, 0);
  return c;
}

export class VoxelRenderer {
  // width/height (CSS px) default to the page; a small second renderer can draw a live view for an in-world monitor.
  constructor(canvas, scene, { supersample = 1.5, width, height } = {}) {
    const W = width ?? innerWidth, H = height ?? innerHeight, dpr = width != null && height != null ? 1 : (devicePixelRatio || 1);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
    const gl = canvas.getContext('webgl', { preserveDrawingBuffer: true, antialias: false });
    if (!gl) throw new Error('WebGL is unavailable. Enable hardware acceleration or use another WebGL-capable device.');
    this.gl = gl; this.scene = scene; this.W = canvas.width; this.H = canvas.height; this.cssW = W; this.cssH = H; this.cache = new Map();
    this.main = compile(gl, MAIN_VS, MAIN_FS, ATTRS);
    this.shadow = compile(gl, SHADOW_VS, SHADOW_FS, ATTRS);
    this.sky = compile(gl, QUAD_VS, SKY_FS, ['aQ']);
    this.post = compile(gl, QUAD_VS, POST_FS, ['aQ']);
    this.edits = scene.edits ? (scene.edits.list ?? scene.edits) : [];
    this.items = {}; this.scenes = new Map(); this.useScene(scene);
    this.fpArm = this.mesh(boxes(FP_ARM));
    this.held = Object.fromEntries(Object.entries(HELD).map(([k, v]) => [k, this.mesh(boxes(v))]));
    const p = scene.poster;
    if (p) this.posterMesh = this.mesh(new Float32Array([[p.z0, p.y0, 0, 1], [p.z1, p.y0, 1, 1], [p.z1, p.y1, 1, 0], [p.z0, p.y0, 0, 1], [p.z1, p.y1, 1, 0], [p.z0, p.y1, 0, 0]]
      .flatMap(([z, y, u, v]) => [p.x, y, z, -1, 0, 0, u, v, 3, 0, 1, 1, 1])));
    this.quad = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.quad); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const atlasCanvas = paintAtlas(20261102);
    this.atlas = pixelTexture(gl, atlasCanvas);
    this.flatAtlas = pixelTexture(gl, paintFlatAtlas(atlasCanvas));
    this.panels = (scene.panels ?? []).map(q => ({ src: q, mesh: this.mesh(quadData(q.corners, q.emissive ? 5 : 0)), tex: pixelTexture(gl, q.canvas, q.linear ? gl.LINEAR : gl.NEAREST) }));
    this.shadowT = target(gl, 2048, 2048, gl.NEAREST);
    this.sceneT = target(gl, Math.round(this.W * supersample), Math.round(this.H * supersample), gl.LINEAR);
    this.ready = document.fonts.load('900 104px "Noto Sans KR"').then(() => { if (p) this.posterTex = pixelTexture(gl, paintPoster(p.lines)); });
    // Return this WebGL context when the rendering window closes.
    addEventListener('pagehide', () => this.release(), { once: true });
  }
  // Free the GPU context now (a one-shot renderer, e.g. a still for a poster, calls this after its last render).
  release() { this.gl.getExtension('WEBGL_lose_context')?.loseContext(); }
  // many scenes share one context; a scene is meshed the first time it is used
  useScene(sc) {
    let m = this.scenes.get(sc);
    if (!m) {
      const edits = sc.edits ? (sc.edits.list ?? sc.edits) : []; for (const e of edits) if (e.mined) sc.world.set(e.x, e.y, e.z, B.air);
      const wm = meshWorld(sc.world); m = { edits, opaque: this.mesh(wm.opaque), water: this.mesh(wm.water), dyn: edits.length ? this.mesh(meshEdits(sc.world, edits), true) : null }; this.scenes.set(sc, m);
    }
    this.scene = sc; this.edits = m.edits; this.opaque = m.opaque; this.water = m.water; this.dyn = m.dyn;
  }
  pixels(buf) { const gl = this.gl; gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, this.W, this.H, gl.RGBA, gl.UNSIGNED_BYTE, buf); return buf; }   // rows run bottom-up
  mesh(data, dyn = false) {
    const gl = this.gl, buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    return { buf, count: data.length / (dyn ? 21 : 13), dyn };
  }
  cached(key, make) { if (!this.cache.has(key)) this.cache.set(key, make()); return this.cache.get(key); }
  bindMesh(m) {
    const gl = this.gl, sizes = [3, 3, 2, 1, 1, 3, 4, 4], offs = [0, 12, 24, 32, 36, 40, 52, 68], n = m.dyn ? 8 : 6;
    gl.bindBuffer(gl.ARRAY_BUFFER, m.buf);
    for (let i = 0; i < n; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, sizes[i], gl.FLOAT, false, m.dyn ? 84 : 52, offs[i]); }
    if (!m.dyn) { gl.disableVertexAttribArray(6); gl.disableVertexAttribArray(7); gl.vertexAttrib4f(6, -1e7, 1e7, 1e7, -1e7); gl.vertexAttrib4f(7, 0, 0, 0, 1e7); }
  }
  bindQuad() {
    const gl = this.gl;
    for (let i = 1; i < 8; i++) gl.disableVertexAttribArray(i);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 8, 0);
  }
  // Re-upload a panel's canvas after the page drew on it (a monitor's live view, a sign that changes line).
  updatePanel(i) { const gl = this.gl, q = this.panels[i]; gl.bindTexture(gl.TEXTURE_2D, q.tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, q.src.canvas); }
  partsFor(pal) {
    return this.cached(pal, () => Object.fromEntries(Object.entries(partsOf(pal)).map(([k, v]) => [k, { pivot: v.pivot, mesh: this.mesh(boxes(v.list)) }])));
  }
  cube(id) { return this.cached('cube' + id, () => this.mesh(boxes([[[-0.5, -0.5, -0.5], [0.5, 0.5, 0.5], [1, 1, 1], tileOf(id, 0), flagOf(id) === 2 ? 2 : 0]]))); }
  handItem(held) {
    const tile = typeof held === 'number' ? tileOf(held, 0) : held === 'books' ? T.books : held === 'lamp' ? T.lamp : T.white;
    return this.cached('hand' + held, () => this.mesh(boxes([[[0.265, 0.69, 0.09], [0.485, 0.91, 0.31], [1, 1, 1], tile]])));
  }
  prop(name, arg) { return this.cached('prop' + name + (arg ?? ''), () => this.mesh(boxes(PROPS[name](arg)))); }
  characterModels(ch) {
    const parts = this.partsFor(ch.palette ?? STUDENT), fly = ch.fly ?? 0, walk = ch.walk ?? 0;
    const bob = Math.abs(Math.sin(walk * Math.PI)) * 0.04, swing = Math.sin(walk * Math.PI) * 0.65 * (ch.stride ?? 1);
    const hit = -(ch.reach ?? 0) - 1.25 * (ch.swing ?? 0);   // right arm forward: reach holds it out, swing is the hit
    // sit (0–1) folds the legs forward and lowers the hips onto a chair seat; lean (radians, + forward)
    // tips the upper body over the desk (head down on the arms for the sleeping classmate); armsDown reaches both arms forward.
    const sit = ch.sit ?? 0, lean = ch.lean ?? 0, both = ch.armsFwd ?? 0;
    const sz = ch.size ?? 1, root = M.chain(M.translate(ch.pos[0], ch.pos[1] + (bob - 0.27 * sit) * sz + (ch.hop ?? 0), ch.pos[2]), M.rotY(rad(ch.yaw ?? 0)), M.rotX(ch.tip ?? 0), M.size(sz));
    const rot = { legL: M.rotX(swing + 0.22 * fly - 1.5708 * sit), legR: M.rotX(-swing + 0.1 * fly - 1.5708 * sit), armL: M.rotX(-swing * 0.8 + (ch.wave ?? 0) - 0.12 * fly - both),
      armR: M.rotX(swing * 0.8 + hit - 0.12 * fly - both + (ch.waveR ?? 0)), body: M.ident(), head: M.chain(M.rotY(rad(ch.headYaw ?? 0)), M.rotX(rad(ch.headPitch ?? 0))) };
    const upper = lean ? M.chain(M.translate(0, 0.75, 0), M.rotX(lean), M.translate(0, -0.75, 0)) : M.ident();
    const out = Object.entries(parts).map(([k, part]) => {
      const [x, y, z] = part.pivot, top = k !== 'legL' && k !== 'legR';
      return { mesh: part.mesh, model: M.chain(root, top ? upper : M.ident(), M.translate(x, y, z), rot[k], M.translate(-x, -y, -z)) };
    });
    if (ch.item) out.push({ mesh: this.cached('item' + ch.item, () => this.mesh(boxes(this.items[ch.item]))), model: M.chain(root, upper, M.translate(0.375, 1.38, 0), rot.armR, M.translate(0, -0.62, 0.12)) });
    if (ch.held !== undefined) out.push({ mesh: this.handItem(ch.held), model: M.chain(root, upper, M.translate(0.375, 1.38, 0), rot.armR, M.translate(-0.375, -1.38, 0)) });
    return out;
  }
  // Mined blocks burst into shards and drop a small spinning item that flies to the collector (pure functions of time).
  dropsAt(time) {
    const out = [];
    for (const e of this.edits) {
      if (e.quiet || !(e.off < Infinity) || time < e.off || (!e.drop && time > e.off + 0.75)) continue;          // every broken block throws shards; `drop` adds the item
      const dt = time - e.off, rnd = mulberry32((e.x * 73856093) ^ (e.y * 19349663) ^ (e.z * 83492791)), c = [e.x + 0.5, e.y + 0.5, e.z + 0.5], cube = this.cube(e.id);
      for (let k = 0; k < 10; k++) {
        const v = [(rnd() - 0.5) * 3.2, 1.5 + rnd() * 3, (rnd() - 0.5) * 3.2], life = 0.4 + rnd() * 0.3, s = 0.1 + rnd() * 0.06;
        if (dt >= life) continue;
        out.push({ mesh: cube, model: M.chain(M.translate(c[0] + v[0] * dt, Math.max(e.y + s / 2, c[1] + v[1] * dt - 8 * dt * dt), c[2] + v[2] * dt), M.rotY(k * 0.7), M.size(s)) });
      }
      if (!e.drop) continue;
      const vy = 3.2, g = 16, floor = e.y + 0.14, tl = (vy + Math.sqrt(vy * vy + 2 * g * (c[1] - floor))) / g, tt = Math.min(dt, tl);
      const vx = (rnd() - 0.5) * 1.0, vz = (rnd() - 0.5) * 1.0;
      let p = [c[0] + vx * tt, Math.max(floor, c[1] + vy * tt - 0.5 * g * tt * tt), c[2] + vz * tt];
      if (e.collect !== undefined && e.to && time >= e.collect) { const u = (time - e.collect) / 0.3; if (u >= 1) continue; p = mix(p, e.to, u * u); }
      out.push({ mesh: cube, model: M.chain(M.translate(...p), M.rotY(rad(70 * dt)), M.size(0.26)) });
    }
    return out;
  }
  // Third-person camera like the game's: if a block sits between the target and the camera, pull the camera in front of it.
  clearSight(target, eye) {
    const w = this.scene.world, dir = sub(eye, target), len = Math.hypot(dir[0], dir[1], dir[2]);
    for (let s = 0.1; s <= len; s += 0.1) {
      const p = add(target, scale(dir, s / len)), id = w.get(Math.floor(p[0]), Math.floor(p[1]), Math.floor(p[2]));
      if (id !== B.air && id !== B.water) return add(target, scale(dir, Math.max(0.6, s - 0.35) / len));
    }
    return eye;
  }
  // Where a world point lands on the page after the last render, in CSS px (null behind the camera): pins MG to the world.
  project(pt) {
    const c = M.apply(this.vp, [pt[0], pt[1], pt[2], 1]);
    if (c[3] <= 0.001) return null;
    return { x: (c[0] / c[3] * 0.5 + 0.5) * this.cssW, y: (0.5 - c[1] / c[3] * 0.5) * this.cssH, depth: c[3] };
  }
  // o: { time, eye, target | yaw+pitch (deg), fov, styleA, styleB, wave {origin, t0, speed, full, lift}, sunElevation, sunAzimuth,
  //      character {pos, yaw, walk, headYaw, headPitch, wave, swing, reach, fly, held, palette}, characters [...], firstPerson {walk, punch, held},
  //      props [{name, arg, pos, yaw, pitch}], select [x,y,z], ghost (false hides blueprints), ortho (half height in blocks), tilt {strength, focus},
  //      fogScale (1 = the look's own haze, 0 for ortho; lower it for shots where block text must read) }
  render(o) {
    const gl = this.gl, A = (typeof o.styleA === 'object' ? o.styleA : STYLES[o.styleA || 'golden']), Bs = (typeof (o.styleB ?? o.styleA) === 'object' ? (o.styleB ?? o.styleA) : STYLES[o.styleB || o.styleA || 'golden']), time = o.time;
    const eye = o.target && o.collide !== false ? this.clearSight(o.target, o.eye) : o.eye;
    let fwd;
    if (o.target) fwd = norm(sub(o.target, eye));
    else { const y = rad(o.yaw), p = rad(o.pitch); fwd = [Math.cos(p) * Math.cos(y), Math.sin(p), Math.cos(p) * Math.sin(y)]; }
    const right = norm(cross(fwd, [0, 1, 0])), up = cross(right, fwd), fov = rad(o.fov || 70), aspect = this.W / this.H;
    const proj = o.ortho ? M.ortho(-o.ortho * aspect, o.ortho * aspect, -o.ortho, o.ortho, -200, 400) : M.persp(fov, aspect, 0.08, 400);
    const vp = M.mul(proj, M.lookAt(eye, add(eye, fwd), [0, 1, 0]));
    this.vp = vp; this.eye = eye;
    const el = rad(o.sunElevation ?? 13), az = rad(o.sunAzimuth ?? 12);
    const sun = [Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az)];
    const wave = o.wave, waveR = wave ? Math.max(0, (time - wave.t0) * wave.speed) : 0, wavePos = wave ? wave.origin : [0, 0, 0];
    const gk = wave ? Math.min(1, waveR / (wave.full ?? 55)) : 0;
    const w = this.scene.world, tc = o.shadowAt ?? o.target ?? o.eye, centre = [Math.round(tc[0] / 4) * 4, Math.round((o.shadowY ?? 12) / 4) * 4, Math.round(tc[2] / 4) * 4], sr = o.shadowR ?? 34;
    const lightVP = M.mul(M.ortho(-sr, sr, -sr, sr, 1, 160), M.lookAt(add(centre, scale(sun, 70)), centre, [0, 1, 0]));
    const chars = [o.character, ...(o.characters ?? [])].filter(Boolean).flatMap(ch => this.characterModels(ch));
    const extra = (o.things ?? []).map(q => ({ mesh: this.cached('box' + q.key, () => this.mesh(boxes(typeof q.boxes === 'function' ? q.boxes() : q.boxes))), model: q.model ?? M.chain(M.translate(...q.pos), M.rotY(rad(q.yaw ?? 0)), M.rotX(rad(q.pitch ?? 0)), M.rotZ(rad(q.roll ?? 0)), M.size(q.size ?? 1)), noShadow: q.noShadow }));
    const props = (o.props ?? []).map(q => ({ mesh: this.prop(q.name, q.arg), model: M.chain(M.translate(...q.pos), M.rotY(rad(q.yaw ?? 0)), M.rotX(rad(q.pitch ?? 0))) }));
    const things = [...chars, ...props, ...extra, ...(this.edits.length ? this.dropsAt(time) : [])];

    // 1. shadow map from the sun
    if (A.shader > 0 || Bs.shader > 0) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowT.fb); gl.viewport(0, 0, 2048, 2048);
      gl.clearColor(1, 1, 1, 1); gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      const s = this.shadow; gl.useProgram(s);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.atlas); gl.uniform1i(s.u('uTex'), 0);
      gl.uniformMatrix4fv(s.u('uLightVP'), false, lightVP); gl.uniform1f(s.u('uTime'), time); gl.uniform1f(s.u('uGhost'), 0);
      gl.uniformMatrix4fv(s.u('uModel'), false, M.ident()); this.bindMesh(this.opaque); gl.drawArrays(gl.TRIANGLES, 0, this.opaque.count);
      if (this.dyn) { this.bindMesh(this.dyn); gl.drawArrays(gl.TRIANGLES, 0, this.dyn.count); }
      for (const c of things) { if (c.noShadow) continue; gl.uniformMatrix4fv(s.u('uModel'), false, c.model); this.bindMesh(c.mesh); gl.drawArrays(gl.TRIANGLES, 0, c.mesh.count); }
    }

    // 2. sky, world, edits, characters, props and the first-person arm into the supersampled scene target
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.sceneT.fb); gl.viewport(0, 0, this.sceneT.w, this.sceneT.h);
    gl.disable(gl.DEPTH_TEST); gl.depthMask(false);
    const sk = this.sky; gl.useProgram(sk); this.bindQuad();
    const tanY = o.ortho ? 0.3 : Math.tan(fov / 2), sunR = norm(cross(sun, [0, 1, 0])), sunU = cross(sunR, sun);
    gl.uniform3fv(sk.u('uF'), fwd); gl.uniform3fv(sk.u('uR'), right); gl.uniform3fv(sk.u('uU'), up);
    gl.uniform1f(sk.u('uTx'), tanY * aspect); gl.uniform1f(sk.u('uTy'), tanY);
    gl.uniform3fv(sk.u('uSunDir'), sun); gl.uniform3fv(sk.u('uSunR'), sunR); gl.uniform3fv(sk.u('uSunU'), sunU);
    gl.uniform3fv(sk.u('uSunC'), mix(A.sun, Bs.sun, gk)); gl.uniform3fv(sk.u('uZen'), mix(A.zenith, Bs.zenith, gk)); gl.uniform3fv(sk.u('uHor'), mix(A.horizon, Bs.horizon, gk));
    gl.uniform1f(sk.u('uShader'), mix(A.shader, Bs.shader, gk)); gl.uniform1f(sk.u('uTime'), time);
    gl.uniform1f(sk.u('uClouds'), mix(A.clouds ?? 0.75, Bs.clouds ?? 0.75, gk) * (o.clouds ?? 1));   // night looks thin the clouds
    gl.uniform1f(sk.u('uPlain'), mix(A.plain ?? 0, Bs.plain ?? 0, gk));
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.clear(gl.DEPTH_BUFFER_BIT);
    const m = this.main; gl.useProgram(m);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.shadowT.tex); gl.uniform1i(m.u('uShadow'), 1);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.flatAtlas); gl.uniform1i(m.u('uFlatTex'), 2);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.atlas); gl.uniform1i(m.u('uTex'), 0);
    gl.uniform1f(m.u('uFlatA'), A.flat ?? 0); gl.uniform1f(m.u('uFlatB'), Bs.flat ?? 0);
    gl.uniformMatrix4fv(m.u('uVP'), false, vp); gl.uniformMatrix4fv(m.u('uLightVP'), false, lightVP);
    gl.uniform1f(m.u('uTime'), time); gl.uniform3fv(m.u('uSunDir'), sun); gl.uniform3fv(m.u('uEye'), eye);
    for (const [suffix, st] of [['A', A], ['B', Bs]]) {
      gl.uniform3fv(m.u('uSun' + suffix), st.sun); gl.uniform3fv(m.u('uAmb' + suffix), st.ambient); gl.uniform3fv(m.u('uFog' + suffix), st.horizon);
      gl.uniform1f(m.u('uSh' + suffix), st.shader); gl.uniform1f(m.u('uDen' + suffix), st.fog * (o.fogScale ?? (o.ortho ? 0 : 1))); gl.uniform3fv(m.u('uEmis' + suffix), st.emissive ?? [1, 1, 1]);
    }
    gl.uniform3fv(m.u('uWaveO'), wavePos); gl.uniform1f(m.u('uWaveR'), waveR); gl.uniform3fv(m.u('uWaveGlow'), wave ? [0.45, 0.95, 1.05] : [0, 0, 0]);
    gl.uniform1f(m.u('uGhost'), 0); gl.uniform3fv(m.u('uGhostC'), o.ghostColour ?? [0.41, 0.84, 0.86]);
    gl.uniformMatrix4fv(m.u('uModel'), false, M.ident()); gl.uniform1f(m.u('uWaveOn'), 1); gl.uniform1f(m.u('uWaveLift'), wave?.lift ?? 0); // blocks stay put unless wave.lift is set
    this.bindMesh(this.opaque); gl.drawArrays(gl.TRIANGLES, 0, this.opaque.count);
    this.bindMesh(this.water); gl.drawArrays(gl.TRIANGLES, 0, this.water.count);
    if (this.dyn) { this.bindMesh(this.dyn); gl.drawArrays(gl.TRIANGLES, 0, this.dyn.count); }
    gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(-2, -8);   // posters and screens sit on walls: win the depth test at grazing angles
    // a canvas panel is its own picture in the flat look too: bind it on both texture units
    const own = tex => { gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, tex); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex); };
    if (this.posterTex) { own(this.posterTex); this.bindMesh(this.posterMesh); gl.drawArrays(gl.TRIANGLES, 0, 6); }
    for (const q of this.panels) { if (q.src.hidden) continue; own(q.tex); this.bindMesh(q.mesh); gl.drawArrays(gl.TRIANGLES, 0, 6); }
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.flatAtlas); gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.atlas);
    gl.uniform1f(m.u('uWaveOn'), 0);
    const sel = o.select ? [{ mesh: this.cached('sel' + o.select.join(','), () => this.mesh(boxes(outlineList(o.select)))), model: M.ident() }] : [];
    for (const c of [...things, ...sel]) { gl.uniformMatrix4fv(m.u('uModel'), false, c.model); this.bindMesh(c.mesh); gl.drawArrays(gl.TRIANGLES, 0, c.mesh.count); }
    if (this.dyn && o.ghost !== false) {          // blueprints last, see-through, behind whatever is solid
      gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
      gl.uniform1f(m.u('uGhost'), 1); gl.uniformMatrix4fv(m.u('uModel'), false, M.ident());
      this.bindMesh(this.dyn); gl.drawArrays(gl.TRIANGLES, 0, this.dyn.count);
      gl.uniform1f(m.u('uGhost'), 0); gl.depthMask(true); gl.disable(gl.BLEND);
    }
    if (o.firstPerson) {
      const fp = o.firstPerson, punch = fp.punch ?? 0;
      const cam = new Float32Array([right[0], right[1], right[2], 0, up[0], up[1], up[2], 0, -fwd[0], -fwd[1], -fwd[2], 0, eye[0], eye[1], eye[2], 1]);
      // no walk sway on the arm, only the hit swing
      const local = M.chain(M.translate(0.4, -0.38 + 0.06 * punch, -0.32 - 0.22 * punch), M.rotY(rad(14)), M.rotX(rad(16 + 30 * punch)));
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.uniformMatrix4fv(m.u('uModel'), false, M.mul(cam, local));
      this.bindMesh(this.fpArm); gl.drawArrays(gl.TRIANGLES, 0, this.fpArm.count);
      const held = typeof fp.held === 'number' ? this.cached('fpheld' + fp.held, () => this.mesh(boxes([[[-0.14, -0.02, -0.82], [0.08, 0.2, -0.6], [1, 1, 1], tileOf(fp.held, 0)]]))) : this.held[fp.held];
      if (held) { this.bindMesh(held); gl.drawArrays(gl.TRIANGLES, 0, held.count); }
    }

    // 3. post: tilt-shift (optional), bloom, god rays toward the sun, gentle grade and vignette (the "shader pack" look)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, this.W, this.H); gl.disable(gl.DEPTH_TEST);
    const pp = this.post; gl.useProgram(pp); this.bindQuad();
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.sceneT.tex); gl.uniform1i(pp.u('uScene'), 0);
    const sc = M.apply(vp, [...add(eye, scale(sun, 1000)), 1]);
    let sunUv = [0.5, 0.5], vis = 0;
    if (!o.ortho && sc[3] > 0) { const nx = sc[0] / sc[3], ny = sc[1] / sc[3]; sunUv = [nx * 0.5 + 0.5, ny * 0.5 + 0.5]; vis = Math.max(0, Math.min(1, (1.6 - Math.max(Math.abs(nx), Math.abs(ny))) / 1.0)); }
    gl.uniform2f(pp.u('uPx'), 1 / this.W, 1 / this.H); gl.uniform2fv(pp.u('uSunUv'), sunUv); gl.uniform1f(pp.u('uSunVis'), vis);
    gl.uniform1f(pp.u('uShader'), mix(A.shader, Bs.shader, gk));
    gl.uniform1f(pp.u('uTilt'), (o.tilt?.strength ?? 0) * this.W / this.cssW); gl.uniform1f(pp.u('uFocus'), o.tilt?.focus ?? 0.5);
    gl.uniform1f(pp.u('uVig'), mix(A.vignette ?? 1, Bs.vignette ?? 1, gk));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
