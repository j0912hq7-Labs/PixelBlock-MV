import fs from 'node:fs/promises';
import path from 'node:path';
import { checkFfmpeg, loadProject, number, orientation, parseArgs, runCli } from './cli.mjs';
import { frameRenderer } from './gpu.mjs';
import { writeImage } from './video.mjs';

const USAGE = 'Usage: node scripts/stills.mjs <project> <landscape|portrait> <out dir> ' +
  '[--t 1.2,3.4 | --shots s01,s02] [--per 2] [--from seconds] [--to seconds] ' +
  '[--cols 4] [--rows 5] [--scale 3] [--one 1] [--show cover.js]';

function times(film, flags) {
  if (flags.t) {
    if (flags.shots || flags.from || flags.to || flags.per) throw new Error('Use --t by itself to select exact times');
    return flags.t.split(',').map(t => number(t, '--t', { max: film.duration }));
  }

  const selected = flags.shots?.split(',').map(id => id.trim());
  const start = number(flags.from ?? 0, '--from');
  const end = Math.min(film.duration, number(flags.to ?? film.duration, '--to'));
  const per = number(flags.per ?? 1, '--per', { min: 1, max: 1000, integer: true });
  if (end <= start) throw new Error('The selected interval contains no stills');
  if (selected?.some(id => !film.shots.some(shot => shot.id === id))) throw new Error('Unknown shot ID in --shots');

  const chosen = [];
  for (const shot of film.shots) {
    if (selected && !selected.includes(shot.id)) continue;
    const from = Math.max(start, shot.start);
    const to = Math.min(end, shot.end);
    if (to <= from) continue;
    for (let i = 0; i < per; i++) {
      const offset = per === 1 ? 0.72 : (i + 0.6) / per;
      chosen.push(from + (to - from) * offset);
    }
  }
  if (!chosen.length) throw new Error('No stills matched the selected shots and interval');
  return chosen;
}

function putTile(sheet, image, { width, scale, cols, tileWidth, tileHeight, index }) {
  const stride = cols * tileWidth;
  const left = (index % cols) * tileWidth;
  const top = Math.floor(index / cols) * tileHeight;
  const half = Math.floor(scale / 2);
  for (let y = 0; y < tileHeight; y++) {
    for (let x = 0; x < tileWidth; x++) {
      const a = (y * scale * width + x * scale) * 3;
      const b = a + half * (width + 1) * 3;
      const offset = ((top + y) * stride + left + x) * 3;
      const edge = x === 0 || y === 0;
      sheet[offset] = edge ? 255 : (image[a] + image[b]) >> 1;
      sheet[offset + 1] = edge ? 60 : (image[a + 1] + image[b + 1]) >> 1;
      sheet[offset + 2] = edge ? 60 : (image[a + 2] + image[b + 2]) >> 1;
    }
  }
}

await runCli(async (args, signal) => {
  const parsed = parseArgs(args, 3, ['t', 'shots', 'per', 'from', 'to', 'cols', 'rows', 'scale', 'one', 'show'], USAGE);
  if (!parsed) return;
  const { positional: [projectPath, format, output], flags } = parsed;
  const orient = orientation(format);
  const out = path.resolve(output);
  const project = await loadProject(projectPath, flags.show);
  const renderer = frameRenderer(project, orient, { signal, profileDirectory: out });
  const { film, width, height } = renderer;
  const selected = times(film, flags);
  const cols = number(flags.cols ?? (orient === 'portrait' ? 8 : 4), '--cols', { min: 1, max: 64, integer: true });
  const maxRows = number(flags.rows ?? (orient === 'portrait' ? 2 : 5), '--rows', { min: 1, max: 64, integer: true });
  const scale = number(flags.scale ?? 3, '--scale', { min: 1, integer: true });
  const separate = number(flags.one ?? 0, '--one', { max: 1, integer: true }) === 1;
  if (width % scale || height % scale) throw new Error('--scale must divide both frame dimensions evenly');
  await checkFfmpeg(signal);
  await fs.mkdir(out, { recursive: true });

  const tileWidth = width / scale;
  const tileHeight = height / scale;
  const sheetWidth = cols * tileWidth;
  const framesPerSheet = cols * maxRows;
  let failure;
  try {
    for (let offset = 0; offset < selected.length; offset += framesPerSheet) {
      const part = selected.slice(offset, offset + framesPerSheet);
      const sheetHeight = Math.ceil(part.length / cols) * tileHeight;
      const bytes = sheetWidth * sheetHeight * 3;
      if (bytes > 128 * 1024 * 1024) throw new Error('Contact sheet is too large. Reduce --cols or --rows, or increase --scale.');
      const sheet = Buffer.alloc(bytes, 40);
      const names = [];
      for (let index = 0; index < part.length; index++) {
        const t = part[index];
        const image = await renderer.render(t);
        names.push(`${film.info.shot}@${t.toFixed(2)}`);
        if (separate) await writeImage(width, height, image, path.join(out, `${orient}_${t.toFixed(2)}.png`), signal);
        putTile(sheet, image, { width, scale, cols, tileWidth, tileHeight, index });
      }
      const page = String(offset / framesPerSheet + 1).padStart(2, '0');
      const file = path.join(out, `sheet_${orient}_${page}.png`);
      await writeImage(sheetWidth, sheetHeight, sheet, file, signal);
      console.log(file, names.join(' '));
    }
  } catch (error) {
    failure = error;
    throw error;
  } finally {
    await renderer.close(failure);
  }
});
