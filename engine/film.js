// film.js — PixelBlock MV show runtime. show.js (one declarative script per song) + data (lyrics, beats, fonts) -> render(t) paints one logical picture. Browser AND Node.
// The picture depends on t only. Layers of a shot: set -> props -> actors -> set front -> palette swap with light pools -> weather -> bubbles -> (integer zoom) -> formats -> sound words -> captions.
import { Pix, C, U, Lights, applyGrade, zoomInto, LIT, LIT_COOL } from './pix.js';
import { textWidth } from './px.js';
import { SETS, PROPS } from './sets.js';
import { actor, mini, person, POSES } from './actor.js';
import { WEATHER, LOOKS, emo, speech, thought, sfx, burst, icon } from './stagefx.js';
import { MEDIA } from './media.js';
import { TRANS, mixFrames } from './trans.js';
import { drawCaption } from './caption.js';
import { clamp01, ease, prog, lerp } from './motion.js';
import { M as VM, viewProj } from './voxel.js';
import { weather as voxWeather } from './voxkit.js';
import './sets_trad.js';
export { U };
export const SIZE = { landscape: [320, 180], portrait: [180, 320] };
export const LAYOUT = {                                                        // picture area, ground line, caption anchors (logical px). Portrait keeps clear of the phone UI: y 37..262
  landscape: { gy: 148, view: { x0: 8, y0: 6, x1: 312, y1: 150 }, capTopY: 6, capBottomY: 177 },
  portrait: { gy: 222, view: { x0: 6, y0: 38, x1: 174, y1: 222 }, capTopY: 38, capBottomY: 260 },
};
const deep = (a, b) => { if (b === undefined) return a; if (Array.isArray(b) || typeof b !== 'object' || b === null || typeof a !== 'object' || a === null || Array.isArray(a)) return b; const o = { ...a }; for (const k in b) o[k] = deep(a[k], b[k]); return o; };

// ---------------------------------------------------------------- compile: resolve every time reference once, report what cannot be resolved
export function compile(show, data, orient) {
  const lines = data.lines.map((l, i) => ({ ...l, words: fillWords(l), next: data.lines[i + 1]?.start ?? null })), byI = new Map(lines.map(l => [l.i, l])), dur = data.duration, B = data.beat, errs = [], snap = (t, tol = 0.15) => { const h = B.period / 2, k = Math.round((t - B.phase) / h) * h + B.phase; return Math.abs(k - t) <= tol ? k : t; };
  const wordAt = (ls, w, nth = 1) => { for (const l of ls) for (const x of l.words) if (x.w.includes(w) && --nth <= 0) return x.start; return null; };
  const abs = (r, ctx, what) => {                                              // song seconds from: 12.5 | 'L3' | 'L3@word' | 'L3$' (end) | 'bar7' | 'beat40' ; +/- offset: 'L3-0.3'
    if (typeof r === 'number') return r; const m = /^(L(\d+)(?:@([^+\-]+)|(\$))?|bar(\d+)|beat(\d+)|end)\s*([+-]\s*[\d.]+)?$/.exec(String(r).trim()); if (!m) { errs.push(`${what}: bad time "${r}"`); return 0; } const off = m[7] ? parseFloat(m[7].replace(/\s/g, '')) : 0;
    if (m[2]) { const l = byI.get(+m[2]); if (!l) { errs.push(`${what}: no line ${m[2]}`); return 0; } if (m[3]) { const nt = /#(\d)$/.exec(m[3]), w = wordAt([l], m[3].replace(/#\d$/, ''), nt ? +nt[1] : 1); if (w == null) { errs.push(`${what}: "${m[3]}" is not in line ${m[2]} "${l.text}"`); return l.start + off; } return w + off; } return (m[4] ? l.end : l.start) + off; } if (m[5]) { const bar = data.downs?.[+m[5] - 1]; if (bar == null) { errs.push(what + ": no bar " + m[5]); return 0; } return bar + off; } if (m[6]) return B.phase + (+m[6]) * B.period + off; return dur + off;
  };
  const source = typeof show.shots === 'function' ? show.shots(data, orient) : show.shots;
  if (!Array.isArray(source) || !source.length) throw new Error('A show needs at least one shot.');
  const shots = source.map((s0, i) => { let s = s0[orient] ? deep(s0, s0[orient]) : { ...s0 }; s.id = s.id ?? 's' + String(i + 1).padStart(2, '0'); s.start = i === 0 ? 0 : abs(s.from, null, s.id + '.from'); if (i && s.snap !== false && typeof s.from === 'string') s.start = snap(s.start, s.snapTol ?? 0.15); s.start = Math.round(s.start * 30) / 30; return s; });
  shots.forEach((s, i) => { s.end = shots[i + 1]?.start ?? dur; s.dur = s.end - s.start; if (s.dur <= 0.2) errs.push(`${s.id}: ${s.dur.toFixed(2)} s long`); s.lines = lines.filter(l => l.start < s.end - 0.15 && l.end > s.start + 0.15);
    const loc = (r, what) => { if (r == null) return null; if (typeof r === 'number') return r; const str = String(r); if (/^(L\d|bar\d|beat\d|end)/.test(str)) return abs(str, null, `${s.id}.${what}`) - s.start; const m = /^(.*?)\s*([+-]\s*[\d.]+)?$/.exec(str), off = m[2] ? parseFloat(m[2].replace(/\s/g, '')) : 0; const nth = /#(\d)$/.exec(m[1]), w = wordAt(s.lines, m[1].replace(/#\d$/, ''), nth ? +nth[1] : 1); if (w == null) { errs.push(`${s.id}.${what}: word "${m[1]}" is not sung in this shot (${s.lines.map(l => l.text).join(' / ')})`); return 0; } return w - s.start + off; };
    const fixT = (o, what) => { if (Array.isArray(o)) return o.map((v, k) => fixT(v, what)); if (o && typeof o === 'object') { const r = {}; for (const k in o) r[k] = k === 'at' || k === 'typing' ? (Array.isArray(o[k]) ? o[k].map(v => loc(v, what + '.' + k)) : loc(o[k], what + '.' + k)) : (k === 'hits' ? o[k].map(v => loc(v, what + '.hits')) : ['log', 'foeHp', 'heroHp', 'pick', 'keys'].includes(k) && Array.isArray(o[k]) && Array.isArray(o[k][0]) ? o[k].map(([a, ...z]) => [loc(a, what + '.' + k), ...z]) : typeof o[k] === 'function' ? o[k] : fixT(o[k], what)); return r; } return o; };
    s.act = (s.act ?? []).map((a, j) => { const r = fixT(a, 'act' + j); r.keys = (r.keys ?? []).sort((x, y) => x.at - y.at); return r; }); s.media = s.media ? (Array.isArray(s.media[0]) ? s.media : [s.media]).map(([n, p = {}]) => { if (!MEDIA[n]) errs.push(`${s.id}: unknown format "${n}"`); return [n, fixT(p, n)]; }) : []; s.fx = fixT(s.fx ?? [], 'fx'); s.sfx = fixT(s.sfx ?? [], 'sfx'); s.props = fixT(s.props ?? [], 'props'); s.cues = fixT(s.cues ?? {}, 'cues'); for (const k in s.cues) if (typeof s.cues[k] === 'string') s.cues[k] = loc(s.cues[k], 'cues.' + k);
    for (const a of s.act) if (!show.cast[a.who]) errs.push(`${s.id}: unknown cast "${a.who}"`); if (s.vox && typeof s.vox.scene === 'string' && !show.worlds?.[s.vox.scene]) errs.push(`${s.id}: unknown block scene "${s.vox.scene}"`); if (s.set && !SETS[s.set]) errs.push(`${s.id}: unknown set "${s.set}"`); if (s.in && s.in !== 'cut' && !TRANS[s.in]) errs.push(`${s.id}: unknown transition "${s.in}"`);
  }); return { shots, lines, errs, dur };
}
function fillWords(l) {                                                        // words without a time are spread between their neighbours
  const w = l.words?.length ? l.words.map(x => ({ ...x })) : [{ w: l.text, start: l.start, end: l.end }]; if (w[0].start == null) w[0].start = l.start; for (let i = 0; i < w.length; i++) if (w[i].start == null) { let j = i; while (j < w.length && w[j].start == null) j++; const a = w[i - 1].start, b = j < w.length ? w[j].start : l.end, n = j - i + 1; for (let k = i; k < j; k++) w[k].start = a + (b - a) * (k - i + 1) / n; }
  w.forEach((x, i) => { const nx = w[i + 1]?.start ?? l.end; x.end = Math.max(x.start + 0.08, x.end != null && x.end > x.start ? Math.min(x.end, nx) : nx); }); return w;
}

const inView = (S, [x, y], f) => { const w = S.textW(f.text, { k: f.k ?? 2 }) / 2 + 4, v = S.view; return [Math.max(v.x0 + w, Math.min(v.x1 - w, x)), Math.max(v.y0 + 4, Math.min(S.capBottomY - 44 - 16 * (f.k ?? 2), y))]; };
export function makeFilm(show, data, orient = 'landscape') {
    data.lines?.forEach((l, i, L) => { l.prevEnd = L[i - 1]?.end; l.next = L[i + 1]?.start; });
  const [W, H] = SIZE[orient], LY = LAYOUT[orient], K = compile(show, data, orient), cast = Object.fromEntries(Object.entries((show.cast ?? {})).map(([k, v]) => [k, person({ id: k, ...v })])), B = data.beat, secs = data.sections ?? [{ start: 0, end: data.duration }];
  const fonts = data.fonts, fnt = o => fonts[o.font ?? 'main'] ?? fonts.main;
  function stage(w, h, gy) {
    const P = new Pix(w, h), S = { P, G: new Lights(w, h), W: w, H: h, U, gy, kept: new Uint32Array(w * h), mask: new Uint8Array(w * h), snap: new Uint32Array(w * h), cast, beat: B, orient, title: show.title ?? data.title, fonts, view: w === W && h === H ? LY.view : { x0: 3, y0: 3, x1: w - 3, y1: h - 3 }, capTopY: LY.capTopY, capBottomY: LY.capBottomY, C, t: 0, cam: 0 };
    S.text = (s, x, y, o = {}) => P.text(String(s), Math.round(x), Math.round(y), fnt(o), { spacing: 0, ...o, color: C[o.color] ?? o.color ?? '#ffffff' }); S.textW = (s, o = {}) => textWidth(String(s), fnt(o), { spacing: 0, ...o }); S.icon = (n, x, y, c, o) => icon(P, n, x, y, c, o);
    const lit = f => { S.snap.set(P.u); const r = f(); for (let i = 0; i < P.u.length; i++) if (P.u[i] !== S.snap[i]) S.mask[i] = 1; return r; }; S.people = lit; S.solid = f => { S.snap.set(P.u); f(); for (let i = 0; i < P.u.length; i++) if (P.u[i] !== S.snap[i]) S.mask[i] = 0; };
    S.actor = (id, x, y, o = {}) => lit(() => actor(P, cast[id], x, y, { t: S.t, beatU: S.beatU, ...o })); S.mini = (id, x, y, o = {}) => lit(() => mini(P, cast[id], x, y, { t: S.t, ...o })); S.set = (n, o) => SETS[n].draw(S, o); S.prop = (n, x, y, o) => PROPS[n](S, x, y ?? S.gy, o); S.grade = (g, lit) => applyGrade(P, g, S.G, lit ?? LIT, S.kept, S.mask); S.emo = (x, y, k, u, d, o) => emo(S, x, y, k, u, d, o); S.say = (x, y, s, u, d, o) => speech(S, x, y, s, u, d, o); S.burst = (x, y, u, o) => burst(P, x, y, u, o); S.weather = (n, k) => WEATHER[n](S, k); S.sfx = (x, y, s, u, d, o) => sfx(S, x, y, s, u, d, o); S.thought = (hx, hy, box, u, d, f) => thought(S, hx, hy, box, u, d, f); S.media = (n, q, o) => MEDIA[n].draw(S, q, o);
    S.sub = (w2, h2, gy2) => { const key = w2 + 'x' + h2; subs[key] ??= []; const pool = subs[key]; let T = pool.find(z => !z.busy); if (!T) { T = stage(w2, h2, gy2 ?? h2 - 6); pool.push(T); } T.busy = true; live.push(T); T.gy = gy2 ?? h2 - 6; T.P.clear(); T.G.clear(); T.kept.fill(0); T.mask.fill(0); for (const k of ['t', 'lt', 'u', 'dur', 'beatU', 'bi', 'progress', 'sec', 'secU', 'kick', 'cues']) T[k] = S[k]; T.cam = 0; return T; };
    return S;
  }
  const subs = {}, live = [], MA = stage(W, H, LY.gy), MB = stage(W, H, LY.gy), OUT = new Pix(W, H), TMP = new Pix(W, H), FA = new Pix(W, H), FB = new Pix(W, H), info = { shot: null, trans: null, cap: null, actors: [] };
  const clockOf = (S, t) => { S.t = t; const k = (t - B.phase) / B.period; S.bi = Math.floor(k); S.beatU = k - S.bi; S.kick = S.beatU < 0.22 ? 1 : 0; S.progress = clamp01(t / data.duration); let i = secs.findIndex(s => t < s.end); if (i < 0) i = secs.length - 1; S.sec = i; S.secU = clamp01((t - secs[i].start) / Math.max(0.1, secs[i].end - secs[i].start)); };
  const singing = t => { for (const l of K.lines) { if (t < l.start - 0.02) return 0; if (t < l.end) { for (const w of l.words) if (t >= w.start && t < w.end) { const n = Math.max(1, [...w.w].length), u = (t - w.start) / Math.max(0.12, (w.end - w.start) * 0.85) * n; return u < n && u % 1 < 0.62 ? 1 : 0; } return 0; } } return 0; };
  const px = (S, v) => (Math.abs(v) <= 1.6 ? v * S.W : v);

  // ---- block-world shots: s.vox = { scene, cam(S) -> {eye, target, fov}, style, styleB, wave, sun: [elevation, azimuth], chars(S), things(S), weather: ['rain', k?], fog, tilt }. The page draws them, the pixel layer goes on top.
  const fvS = (v, S, d) => (typeof v === 'function' ? v(S) : v) ?? d, VS = {}, aspect = W / H;
  function voxOpts(k, t) {
    const s = K.shots[k], v = s.vox, S = VS; clockOf(S, t); const lt = Math.max(0, t - s.start); Object.assign(S, { lt, u: clamp01(lt / s.dur), dur: s.dur, shot: s, cues: s.cues, orient, cast, W, H }); const c = (orient === 'portrait' && v.camP ? v.camP : v.cam)(S); if (orient === 'portrait' && !v.camP) c.fov = Math.min(92, (c.fov ?? 50) * (v.pk ?? 1.32)); const sun = fvS(v.sun, S, [38, 60]), w = fvS(v.weather, S, null);
    const chars = (fvS(v.chars, S, []) ?? []).filter(Boolean).map(({ who, at, ...z }) => ({ ...z, pos: at, palette: show.voxCast[who] })), things = (fvS(v.things, S, []) ?? []).flat(3).filter(Boolean); if (w) for (const q of Array.isArray(w[0]) ? w : [w]) things.push(...voxWeather(q[0], q[1]?.at ?? [c.target[0], Math.min(c.target[1], c.eye[1]) - 4, c.target[2]], t, q[1] ?? {}));
    return { time: t, collide: false, ...c, styleA: fvS(v.style, S, 'noon'), styleB: fvS(v.styleB, S, undefined), wave: fvS(v.wave, S, undefined), sunElevation: sun[0], sunAzimuth: sun[1], characters: chars, things, fogScale: v.fog, tilt: v.tilt, shadowAt: v.shadowAt, shadowR: v.shadowR, clouds: v.clouds, scene: fvS(v.scene, S), select: fvS(v.select, S, undefined) };
  }
  function paintVox(S, s, k, t, dst, under) {
    clockOf(S, t); const lt = Math.max(0, t - s.start), P = S.P; Object.assign(S, { lt, u: clamp01(lt / s.dur), dur: s.dur, shot: s, cues: s.cues, cam: 0 }); P.clear(); if (under) P.u.set(under); for (const T of live) T.busy = false; live.length = 0; info.actors.length = 0; const o = voxOpts(k, t), vp = viewProj(o, aspect); S.vo = o;
    S.proj = p => { const c = VM.apply(vp, [p[0], p[1], p[2], 1]); return c[3] <= 0.05 ? null : [Math.round((c[0] / c[3] * 0.5 + 0.5) * W), Math.round((0.5 - c[1] / c[3] * 0.5) * H), c[3]]; }; const at = f => { if (!f.p) return [px(S, f.x ?? 0.5), f.y <= 1.2 ? f.y * H : f.y ?? 60]; const q = S.proj(typeof f.p === 'function' ? f.p(S) : f.p); return q ? [q[0] + (f.dx ?? 0), q[1] + (f.dy ?? 0)] : [-99, -99]; };
    if (s.under) s.under(S); for (const f of s.fx) if (f.type === 'burst') burst(P, ...at(f), prog(lt, f.at, f.dur ?? 0.5), f); for (const f of s.fx) if (f.type === 'emo') emo(S, ...at(f), f.kind, lt - f.at, f.dur ?? 1.2, f); for (const f of s.fx) if (f.type === 'say') speech(S, ...at(f), f.text, lt - f.at, f.dur ?? 1.6, f); if (s.draw) s.draw(S);
    for (const [n, p] of s.media) { const q = lt - (p.at != null && !Array.isArray(p.at) ? p.at : p.start ?? 0); if (q >= 0 && (p.dur == null || q < p.dur)) MEDIA[n].draw(S, q, p); } for (const f of s.sfx) sfx(S, ...inView(S, at(f), f), f.text, lt - f.at, f.dur ?? 0.8, f); if (s.over) s.over(S); dst.copy(P);
  }
  function paint(S, s, t, dst) {                                               // one shot at song time t -> dst
    clockOf(S, t); const lt = Math.max(0, t - s.start), P = S.P; Object.assign(S, { lt, u: clamp01(lt / s.dur), dur: s.dur, shot: s, cues: s.cues }); P.clear(); S.G.clear(); S.kept.fill(0); S.mask.fill(0); for (const T of live) T.busy = false; live.length = 0; info.actors.length = 0;
    const cam = s.cam ?? {}, pan = cam.pan ?? [0, 0]; S.cam = Math.round(lerp(pan[0], pan[1], (ease[cam.ease ?? 'inOut'] ?? ease.inOut)(prog(lt, cam.at ?? 0, cam.dur ?? s.dur)))); const fv = (v, d) => (typeof v === 'function' ? v(S) : v) ?? d, say = [], tod = fv(s.tod, 'day'), so = fv(s.so, {}), wx = fv(s.weather, null);
    if (s.set) S.solid(() => SETS[s.set].draw(S, { tod, ...so })); else P.fill(s.bg ?? 'n1'); if (s.under) s.under(S);
    const drawProps = z => S.solid(() => { for (const [n, x, o = {}] of s.props) if ((o.z ?? -1) === z || (z === 1 && (o.z ?? -1) > 0)) PROPS[n](S, Math.round(px(S, x) - (o.fix ? 0 : S.cam)), S.gy + (o.dy ?? 0), o); }); drawProps(-1);
    const acts = s.act.map((a, j) => ({ a, j })).sort((p, q) => (p.a.z ?? 0) - (q.a.z ?? 0) || (p.a.dy ?? 0) - (q.a.dy ?? 0)); let mid = false;
    for (const { a, j } of acts) {
      if (!mid && (a.z ?? 0) >= 1) { drawProps(1); mid = true; } const st = { pose: 'stand', dir: 1, ...a }; let x = px(S, a.x ?? 0.5), dy = a.dy ?? 0, t0 = 0, shown = a.hidden !== true;
      for (const k of a.keys) { if (lt < k.at) break; const { at, x: kx, dy: kdy, dur = 0, show: sh, ...rest } = k; if (sh !== undefined) shown = sh; if (rest.pose || rest.reset) t0 = at; Object.assign(st, rest); if (kx !== undefined) { const u = dur > 0 ? prog(lt, at, dur) : 1, e = st.pose === 'walk' || st.pose === 'run' || st.pose === 'backwalk' || st.pose === 'carry' ? u : ease.inOut(u); const tx = px(S, kx); if (dur > 0 && u < 1) st.dir = rest.dir ?? (tx < x ? -1 : 1); else if (dur > 0 && k.then) { Object.assign(st, k.then); t0 = at + dur; } x = lerp(x, tx, e); } if (kdy !== undefined) dy = lerp(dy, kdy, dur > 0 ? ease.inOut(prog(lt, at, dur)) : 1); }
      if (!shown) continue; const X = Math.round(x - (a.fix ? 0 : S.cam)), Y = S.gy + Math.round(dy), sing = st.sing && singing(t), o = { ...st, t: lt - t0 + (a.phase ?? 0), beatU: S.beatU, k: st.pose === 'dance' ? S.bi + (a.phase ?? 0) * 4 : undefined, u: st.oneShot ? prog(lt, t0, st.oneShot) : undefined, mouth: sing ? 'sing' : st.mouth }; o.t = Math.max(0, o.t); const A = cast[a.who]; const m = S.people(() => (a.mini ? mini(P, A, X, Y, o) : actor(P, A, X, Y, o))); info.actors.push({ who: a.who, mini: !!a.mini, x: X, top: m.top, y: Y }); if (a.ref) S[a.ref] = m; say.push([a, m]);
    } if (!mid) drawProps(1);
    if (s.mid) s.mid(S); if (SETS[s.set]?.front) S.solid(() => SETS[s.set].front(S, so)); S.grade(fv(s.grade, tod), s.lit === 'cool' ? LIT_COOL : undefined);
    for (const w of wx ? (Array.isArray(wx[0]) ? wx : [wx]) : []) WEATHER[w[0]](S, w[1] ?? 1); for (const f of s.fx) if (f.type === 'burst') burst(P, px(S, f.x), f.y <= 1.2 ? f.y * S.H : f.y, prog(lt, f.at, f.dur ?? 0.5), f);
    for (const [a, m] of say) { for (const e of a.emo ?? []) emo(S, m.x + 2, m.top + 1, e.kind, lt - e.at, e.dur ?? 1.2, e); for (const e of a.say ?? []) speech(S, m.x, m.top + 1, e.text, lt - e.at, e.dur ?? 1.6, e); } if (s.draw) s.draw(S);
    const z = cam.zoom ?? 1; if (z > 1) { const at = cam.follow && S[cam.follow] ? [S[cam.follow].head[0], S[cam.follow].head[1] + (cam.dy ?? 14)] : [px(S, cam.fx ?? 0.5), cam.fy != null ? (cam.fy <= 1 ? cam.fy * S.H : cam.fy) : S.gy - 40]; TMP.copy(P); zoomInto(P, TMP, z, at[0], at[1]); }
    for (const [n, p] of s.media) { const q = lt - (p.at != null && !Array.isArray(p.at) ? p.at : p.start ?? 0); if (q >= 0 && (p.dur == null || q < p.dur)) MEDIA[n].draw(S, q, p); } for (const f of s.sfx) sfx(S, px(S, f.x ?? 0.5), f.y <= 1 ? f.y * S.H : f.y ?? 60, f.text, lt - f.at, f.dur ?? 0.8, f); if (s.over) s.over(S); if (s.look) for (const l of [].concat(s.look)) if (l !== 'crt') LOOKS[l](P, t, s.lookO ?? {});
    dst.copy(P);
  }
  const find = t => { let a = 0, b = K.shots.length - 1; while (a < b) { const m = (a + b + 1) >> 1; if (K.shots[m].start <= t + 1e-6) a = m; else b = m - 1; } return a; };
  // which shots are on screen at t: [i] or [a, b] with the mix position u
  function plan(t) {
    const i = find(t); let j = -1, u = 0;
    const span = k => { const q = K.shots[k]; if (!q || !k || !q.in || q.in === 'cut') return null; const d = Math.min(q.inDur ?? TRANS[q.in].dur, q.dur * 0.8, K.shots[k - 1].dur * 0.8); return [q.start - d * (q.inAt ?? 0.5), d]; }; let step = 1; for (const k of [i, i + 1]) { const r = span(k); if (!r) continue; if (t >= r[0] && t < r[0] + r[1]) { j = k; u = (t - r[0]) / r[1]; } else if (K.shots[k] && !!K.shots[k].vox !== !!K.shots[k - 1].vox) { const d = t < r[0] ? r[0] - t : t - r[0] - r[1]; if (K.shots[i].vox && d < 0.2) step = d < 0.1 ? 3 : 2; } }   // resolution stairs: the block picture steps 1 -> 2 -> 3 -> 6 px on its way into the pixel world (and back)
    return { i, j, u, step };
  }
  const needs = t => { const { i, j } = plan(Math.max(0, Math.min(data.duration - 1e-3, t))); return (j >= 0 ? [j - 1, j] : [i]).filter(k => K.shots[k].vox); };
  function render(t, o = {}) {                                                 // o.vox(k) -> the block frame of shot k averaged onto the pixel grid (Uint32Array W*H)
    t = Math.max(0, Math.min(data.duration - 1e-3, t)); const { i, j, u, step } = plan(t), s = K.shots[i]; info.vox = null; const one = (S, k, dst, full) => (K.shots[k].vox ? paintVox(S, K.shots[k], k, t, dst, full ? null : o.vox?.(k)) : paint(S, K.shots[k], t, dst));
    info.trans = null; let act = s; if (j >= 0) { one(MA, j - 1, FA); one(MB, j, FB); mixFrames(OUT, FA, FB, K.shots[j].in, u, K.shots[j].inO ?? {}); info.trans = [K.shots[j].in, u]; act = u < 0.5 ? K.shots[j - 1] : K.shots[j]; } else { one(MA, i, OUT, true); if (s.vox) info.vox = { k: i, step }; } info.shot = act.id; info.style = act.vox ? 'block' : 'pixel'; info.cap = null;
    const S = CAP; clockOf(S, t); S.P.u = OUT.u; if (show.hud && !act.noHud) show.hud(S, act); if (!o.noCaption && act.cap !== false) { const c = { ...(show.captions ?? {}), ...(act.cap ?? {}) }; for (const l of K.lines) if (t >= l.start - 0.3 && t < l.end + 0.5) { const r = drawCaption(S, l, c); if (r) info.cap = r; } } const L = [].concat(show.look ?? [], act.look ?? []); if (L.includes('crt')) LOOKS.crt(OUT, t); return OUT;
  }
  const CAP = stage(W, H, LY.gy); CAP.P = OUT; { const P = OUT; CAP.text = (s, x, y, o = {}) => P.text(String(s), Math.round(x), Math.round(y), fnt(o), { spacing: 0, ...o, color: C[o.color] ?? o.color ?? '#ffffff' }); CAP.icon = (n, x, y, c, o) => icon(P, n, x, y, c, o); CAP.media = (n, q, o) => MEDIA[n].draw(CAP, q, o); }
  return { W, H, U, duration: data.duration, render, needs, voxOpts, show, shots: K.shots, lines: K.lines, errors: K.errs, info, layout: LY };
}
