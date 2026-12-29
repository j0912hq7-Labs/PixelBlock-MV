import fs from 'node:fs/promises';
import path from 'node:path';
import { checkFfmpeg, frameRange, loadProject, localAudio, number, parseArgs, runCli } from './cli.mjs';
import { frameRenderer } from './gpu.mjs';
import { renderVideo } from './video.mjs';

const USAGE = 'Usage: node scripts/shorts.mjs <project> <out dir> [--audio file] [--only 1,4]';

await runCli(async (args, signal) => {
  const parsed = parseArgs(args, 2, ['audio', 'only'], USAGE);
  if (!parsed) return;
  const { positional: [projectPath, output], flags } = parsed;
  const project = await loadProject(projectPath, 'shorts.js');
  const { clips } = project.showModule;
  if (!Array.isArray(clips) || !clips.length) throw new Error('shared/shorts.js must export a nonempty clips array');
  const only = flags.only?.split(',').map(value => number(value, '--only', { min: 1, integer: true }));
  const ids = new Set();
  const ranges = [];
  for (const clip of clips) {
    if (!Number.isSafeInteger(clip?.n) || clip.n < 1 || ids.has(clip.n)) {
      throw new Error('Each clip must have a distinct positive integer ID in its n field');
    }
    ids.add(clip.n);
    if (only && !only.includes(clip.n)) continue;
    if (!Number.isFinite(clip.from) || !Number.isFinite(clip.to)) throw new Error(`Clip ${clip.n} needs from and to times in seconds`);
    const [start, end] = frameRange(project.data.duration, clip);
    ranges.push({ start, end, n: clip.n });
  }
  if (only?.some(id => !ids.has(id))) throw new Error('Unknown clip ID in --only');

  const audio = await localAudio(project, flags.audio);
  await checkFfmpeg(signal);
  const out = path.resolve(output);
  await fs.mkdir(out, { recursive: true });
  const renderer = frameRenderer(project, 'portrait', { signal, profileDirectory: out });
  let failure;
  try {
    for (const { start, end, n } of ranges) {
      const file = path.join(out, `short_${String(n).padStart(2, '0')}.mp4`);
      await renderVideo(project, 'portrait', file, { start, end, crf: 15, fade: 0.35, audio, renderer, signal });
    }
  } catch (error) {
    failure = error;
    throw error;
  } finally {
    await renderer.close(failure);
  }
});
