// gallery.mjs — PixelBlock MV contact sheets of everything the engine can draw (no song needed beyond a data.json for fonts).
//   node scripts/gallery.mjs <data.json> <out dir> [sets|media|trans|actors|weather|captions] [landscape|portrait]
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath, pathToFileURL } from 'node:url'; import { writePng } from './px_png.mjs';
const [, , dataFile, out, what = 'sets', orient = 'landscape'] = process.argv, here = path.dirname(fileURLToPath(import.meta.url)), lib = path.join(here, '../engine'), L = n => import(pathToFileURL(path.join(lib, n)).href);
const { makeFilm, SIZE } = await L('film.js'), { SETS } = await L('sets.js'), { MEDIA } = await L('media.js'), { TRANS } = await L('trans.js'), { WEATHER } = await L('stagefx.js'), { SKINS } = await L('caption.js'), { Pix } = await L('pix.js'), { POSES } = await L('actor.js'), { DEMO } = await L('demo.js');
const data = JSON.parse(fs.readFileSync(dataFile, 'utf8')); fs.mkdirSync(out, { recursive: true }); const [W, H] = SIZE[orient], D = DEMO(orient);
const lines = data.lines, cell = [], add = (name, shot, t, extra = {}) => cell.push({ name, shot, t, extra });
if (what === 'sets') for (const n in SETS) for (const tod of D.tods[n] ?? ['night']) add(n + ' ' + tod, { ...D.set(n, tod) }, 1.2);
if (what === 'media') for (const n in MEDIA) for (const [t, p, sh] of D.media[n] ?? []) add(n + ' ' + t, { set: 'void', ...sh, media: [n, p] }, t);
if (what === 'weather') for (const n in WEATHER) add(n, { set: 'park_tree', tod: 'dusk', weather: [n, 1], act: D.pair }, 1.4);
if (what === 'captions') for (const n in SKINS) add(n, { set: 'rooftop', tod: 'dusk', act: D.pair, cap: { skin: n } }, 0, { cap: 1 });
if (what === 'actors') { const ps = Object.keys(POSES); for (let i = 0; i < ps.length; i += 4) add(ps.slice(i, i + 4).join(' '), { set: 'void', act: ps.slice(i, i + 4).map((p, k) => ({ who: ['A', 'B', 'D', 'E'][k], x: 0.14 + k * 0.24, pose: p })) }, 0.6); }
const cols = orient === 'landscape' ? 4 : 7, sc = 2, gap = 4;
let sheets = []; if (what === 'trans') { for (const n in TRANS) for (const u of [0.2, 0.42, 0.58, 0.8]) sheets.push([n, u]); }
const tiles = []; const L0 = lines[4] ?? lines[0];
if (what === 'trans') for (const [n, u] of sheets) { const d = TRANS[n].dur, f = makeFilm({ title: data.title, cast: D.cast, shots: [{ ...D.set('rooftop', 'dusk') }, { from: 5, snap: false, in: n, ...D.set('kiosk', 'night') }] }, { ...data, lines: [], duration: 10 }, orient); tiles.push(f.render(5 - d / 2 + d * u).clone()); }
else for (const c of cell) { const f = makeFilm({ title: data.title, cast: D.cast, shots: [c.shot], captions: { skin: 'bar' } }, { ...data, lines: c.extra.cap ? [L0] : [], duration: c.extra.cap ? L0.end + 1 : 30 }, orient); if (f.errors.length) console.log(c.name, f.errors.join('; ')); tiles.push(f.render(c.extra.cap ? L0.start + (L0.end - L0.start) * 0.55 : c.t).clone()); }
const rows = Math.ceil(tiles.length / cols), S = new Pix(cols * (W + gap) + gap, rows * (H + gap) + gap); S.fill('#404050'); tiles.forEach((p, i) => S.spr({ w: W, h: H, u: new Uint32Array(p.data.buffer) }, gap + (i % cols) * (W + gap), gap + ((i / cols) | 0) * (H + gap))); const file = path.join(out, `gallery_${what}_${orient}.png`); writePng(file, S, { scale: sc }); console.log(file, tiles.length, (what === 'trans' ? Object.keys(TRANS) : cell.map(c => c.name)).join(' | '));
