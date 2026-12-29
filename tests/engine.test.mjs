import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { wrapWords } from '../engine/caption.js';
import { makeFilm } from '../engine/film.js';
import { textWidth } from '../engine/px.js';
import { frameRange, loadProject } from '../scripts/cli.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const formats = ['landscape', 'portrait'];
let scratch;
let projectDir;
let sample;

function cli(script, args, cwd = root) {
  const run = spawnSync(process.execPath, [path.join(root, 'scripts', script), ...args], {
    cwd, encoding: 'utf8', windowsHide: true, timeout: 20_000,
  });
  assert.ifError(run.error);
  assert.equal(run.signal, null);
  return run;
}

function succeeds(run) {
  assert.equal(run.status, 0, run.stdout + run.stderr);
}

function rejects(run, reason) {
  assert.equal(run.status, 1, run.stdout + run.stderr);
  assert.match(run.stdout + run.stderr, reason);
}

before(async () => {
  const work = path.join(root, 'work');
  await fs.mkdir(work, { recursive: true });
  const realRoot = await fs.realpath(root);
  const realWork = await fs.realpath(work);
  assert.equal(realWork, path.join(realRoot, 'work'));
  scratch = await fs.mkdtemp(path.join(realWork, 'engine-test-'));
  projectDir = path.join(scratch, 'project with spaces');
  succeeds(cli('init.mjs', [path.relative(root, projectDir)]));
  sample = await loadProject(projectDir);
});

after(async () => {
  if (scratch) await fs.rm(scratch, { recursive: true, force: true });
});

test('init builds a standalone project and rejects an existing directory', async () => {
  assert.deepEqual((await fs.readdir(projectDir)).sort(), ['exports', 'qa', 'shared', 'sources']);
  assert.deepEqual(await fs.readdir(path.join(projectDir, 'sources')), []);
  const dataPath = path.join(projectDir, 'shared', 'data.json');
  const dataBefore = await fs.readFile(dataPath);
  const occupied = path.join(scratch, 'existing directory');
  await fs.mkdir(occupied);
  const marker = path.join(occupied, 'keep.txt');
  await fs.writeFile(marker, 'keep this file');
  rejects(cli('init.mjs', [projectDir]), /already exists/i);
  rejects(cli('init.mjs', [occupied]), /already exists/i);
  assert.deepEqual(await fs.readFile(dataPath), dataBefore);
  assert.deepEqual(await fs.readdir(occupied), ['keep.txt']);
  assert.equal(await fs.readFile(marker, 'utf8'), 'keep this file');
});

test('init writes valid PNG headers at each cover size', async () => {
  const cover = await loadProject(projectDir, 'cover.js');
  for (const orient of formats) {
    const film = cover.film(orient);
    const png = await fs.readFile(path.join(projectDir, 'exports', `${orient}.png`));
    assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
    assert.equal(png.readUInt32BE(8), 13);
    assert.equal(png.toString('ascii', 12, 16), 'IHDR');
    assert.equal(png.readUInt32BE(16), film.W * film.U);
    assert.equal(png.readUInt32BE(20), film.H * film.U);
    assert.equal(png.toString('ascii', png.length - 8, png.length - 4), 'IEND');
  }
});

test('a standalone project still resolves its modules and renders after a move', async () => {
  const copy = path.join(scratch, 'original location');
  const moved = path.join(scratch, 'different parent', 'moved project');
  await fs.cp(projectDir, copy, { recursive: true });
  const oldProject = await loadProject(copy);
  const originalData = structuredClone(oldProject.data);
  const previous = oldProject.film('portrait').render(3).u.slice();
  await fs.mkdir(path.dirname(moved));
  await fs.rename(copy, moved);
  await assert.rejects(fs.stat(copy), { code: 'ENOENT' });
  const loaded = await loadProject(moved);
  assert.deepEqual(loaded.data, originalData);
  assert.deepEqual(loaded.film('portrait').render(3).u, previous);
  succeeds(cli('audit_cam.mjs', [path.relative(scratch, moved)], scratch));
  await assert.rejects(loadProject(moved, '../outside.js'), /within shared/);
});

test('the 12-second demo has contiguous shots and equal pixel and block time in both formats', () => {
  for (const orient of formats) {
    const film = sample.film(orient);
    const { shots, duration, W, H } = film;
    assert.deepEqual(film.errors, []);
    assert.equal(duration, 12);
    assert.equal(shots.length, 6);
    assert.equal(shots.map(shot => shot.vox ? 'B' : 'P').join(''), 'BPPBBP');
    const [wide, narrow] = orient === 'landscape' ? [W, H] : [H, W];
    assert.equal(wide * 9, narrow * 16);

    const time = { block: 0, pixel: 0 };
    let end = 0;
    for (const [index, shot] of shots.entries()) {
      assert.equal(shot.start, end);
      assert.equal(shot.dur, shot.end - shot.start);
      assert.equal(shot.dur, duration / shots.length);
      end = shot.end;
      const style = shot.vox ? 'block' : 'pixel';
      time[style] += shot.dur;
      const t = shot.start + shot.dur / 2;
      assert.deepEqual(film.needs(t), shot.vox ? [index] : []);
      assert.equal(film.render(t).u.length, W * H);
      assert.equal(film.info.style, style);
      assert.equal(film.info.shot, shot.id);
      assert.equal(film.info.trans, null);
    }
    assert.equal(end, duration);
    assert.deepEqual(time, { block: duration / 2, pixel: duration / 2 });
  }
});

test('a transition uses the expected shots and is deterministic when frames are sought out of order', () => {
  for (const orient of formats) {
    const film = sample.film(orient);
    const [outgoing, incoming] = film.shots;
    const beforeCut = incoming.start - incoming.inDur / 4;
    const afterCut = incoming.start + incoming.inDur / 4;
    const upstream = new Uint32Array(film.W * film.H).fill(0xff825c3a);
    const requests = [];
    const options = { vox: index => { requests.push(index); return upstream; } };

    const expected = film.render(beforeCut, options).u.slice();
    assert.deepEqual(film.needs(beforeCut), [0]);
    assert.deepEqual(requests, [0]);
    assert.equal(film.info.shot, outgoing.id);
    assert.equal(film.info.style, 'block');
    assert.equal(film.info.trans[0], incoming.in);
    assert.ok(film.info.trans[1] > 0 && film.info.trans[1] < 0.5);
    assert.notDeepEqual(film.render(beforeCut).u, expected);

    film.render(afterCut, options);
    assert.equal(film.info.shot, incoming.id);
    assert.equal(film.info.style, 'pixel');
    assert.ok(film.info.trans[1] > 0.5 && film.info.trans[1] < 1);
    film.render(film.duration - 0.4);
    assert.equal(film.info.trans, null);
    assert.deepEqual(film.render(beforeCut, options).u, expected);
  }
});

test('a temporary silent timeline compiles word anchors and reports invalid anchors', async () => {
  const shared = path.join(scratch, 'silent fixture', 'shared');
  await fs.cp(path.join(projectDir, 'shared'), shared, { recursive: true });
  const data = {
    ...sample.data, duration: 5, beat: { period: 0.5, phase: 0 }, downs: [0, 2, 4],
    sections: [{ kind: 'fixture', start: 0, end: 5 }],
    lines: [{ i: 1, start: 2, end: 4, text: 'START MARK', words: [
      { w: 'START', start: 2, end: 3 }, { w: 'MARK', start: 3, end: 4 },
    ] }],
  };
  await fs.writeFile(path.join(shared, 'data.json'), JSON.stringify(data));
  const show = anchor => `export default { shots: [
    { bg: 'n0' }, { from: ${JSON.stringify(anchor)}, snap: false, bg: 'n5', cues: { mark: 'MARK' } },
  ] };`;
  await fs.writeFile(path.join(shared, 'valid.js'), show('L1@MARK'));
  await fs.writeFile(path.join(shared, 'invalid.js'), show('L1@MISSING'));
  const fixture = path.dirname(shared);
  const valid = (await loadProject(fixture, 'valid.js')).film('landscape');
  assert.deepEqual(valid.errors, []);
  assert.equal(valid.duration, 5);
  assert.equal(valid.shots[1].start, 3);
  assert.equal(valid.shots[1].cues.mark, 0);
  assert.notDeepEqual(valid.render(2.9, { noCaption: true }).u.slice(), valid.render(3, { noCaption: true }).u);
  const invalid = (await loadProject(fixture, 'invalid.js')).film('landscape');
  assert.ok(invalid.errors.some(error => /MISSING.*not in line 1/.test(error)), invalid.errors.join('\n'));
  rejects(cli('audit_cam.mjs', [fixture, '--show', 'invalid.js']), /MISSING.*not in line 1/);
});

test('an unspaced CJK caption wraps within the portrait frame and preserves timing', () => {
  const txt = '山間淡薄霧漸散遠方晨光落在河面上，沿岸樹影在清波之間輕輕晃動。';
  const glyph = { w: 9, rows: ['######', '#....#', '######'] };
  const main = { native: 7, asc: 7, desc: 0, space: 4, glyphs: Object.fromEntries([...txt].map(c => [c, glyph])) };
  const [s, e] = [0.4, 2.7];
  const data = { duration: 3, beat: { period: 0.5, phase: 0 }, fonts: { main },
    lines: [{ i: 1, start: s, end: e, text: txt, words: [{ w: txt, start: s, end: e }] }],
  };
  const film = makeFilm({ shots: [{ bg: 'n1' }] }, data, 'portrait');
  const limit = film.W - 30;
  const { rows, widths } = wrapWords({ textW: text => textWidth(text, main, { spacing: 0 }) }, [{ txt, s, e }], limit);
  assert.ok(rows.length > 1);
  assert.ok(widths.every(width => width > 0 && width <= limit));
  const runs = rows.flat();
  assert.equal(runs.map(run => run.txt).join(''), txt);
  assert.equal(runs[0].s, s);
  assert.equal(runs.at(-1).e, e);
  for (const [i, run] of runs.entries()) {
    assert.ok(run.s < run.e);
    if (i > 0) {
      assert.equal(runs[i - 1].e, run.s);
      assert.doesNotMatch(run.txt, /^[，。]/u);
    }
  }

  const shown = film.render(1).u.slice();
  assert.ok(film.info.cap);
  const [x, y, w, h] = film.info.cap;
  assert.ok(x >= 0 && x + w <= film.W && y >= film.layout.capTopY && y + h <= film.layout.capBottomY);
  assert.notDeepEqual(film.render(1, { noCaption: true }).u, shown);
});

test('camera audit exits with failure for a blocked camera and passes the clear view', async () => {
  await fs.writeFile(path.join(projectDir, 'shared', 'camera-fixture.js'), `
    const clear = () => ({ eye: [1.5, 2.5, 5.5], target: [1.5, 2.5, 2.5], fov: 50 });
    export default {
      worlds: { fixture: () => ({ world: { get: (x, y, z) => x === 2 && y === 2 && z === 5 ? 3 : 0 } }) },
      shots: [{ vox: { scene: 'fixture', cam: clear, camP: () => ({ ...clear(), eye: [2.5, 2.5, 5.5] }) } }],
    };
  `);
  succeeds(cli('audit_cam.mjs', [projectDir, 'landscape', '--show', 'camera-fixture.js']));
  rejects(cli('audit_cam.mjs', [projectDir, 'portrait', '--show', 'camera-fixture.js']), /camera inside a block/);
});

test('frame intervals and still image options reject bad values before rendering', async () => {
  assert.deepEqual(frameRange(12, { from: 1, to: 2 }), [30, 60]);
  assert.deepEqual(frameRange(12, { from: 11, to: 13 }), [330, 360]);
  assert.throws(() => frameRange(12, { from: 2, to: 2.001 }), /contains no frames/);
  assert.throws(() => frameRange(12, { from: 12 }), /contains no frames/);

  const out = path.join(scratch, 'unwritten stills');
  rejects(cli('stills.mjs', [projectDir, 'landscape', out, '--t', '13']), /--t must be.*0 to 12/);
  rejects(cli('stills.mjs', [projectDir, 'landscape', out, '--from', '2', '--to', '2']), /contains no stills/);
  rejects(cli('stills.mjs', [projectDir, 'landscape', out, '--t', '1', '--scale', '7']), /must divide both frame dimensions/);
  await assert.rejects(fs.stat(out), { code: 'ENOENT' });
});
