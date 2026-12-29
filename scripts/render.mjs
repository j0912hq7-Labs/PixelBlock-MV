import path from 'node:path';
import { FPS, checkFfmpeg, frameRange, loadProject, localAudio, number, orientation, parseArgs, runCli } from './cli.mjs';
import { frameRenderer } from './gpu.mjs';
import { encode, renderVideo } from './video.mjs';

const USAGE = 'Usage: node scripts/render.mjs <project> <landscape|portrait> <out.mp4> ' +
  '[--from seconds] [--to seconds] [--audio file] [--show file.js] [--crf 14] [--workers 6] [--fps 30] [--fade seconds]';

await runCli(async (args, signal) => {
  const parsed = parseArgs(args, 3, ['from', 'to', 'audio', 'show', 'crf', 'workers', 'fps', 'fade', 'child'], USAGE);
  if (!parsed) return;
  const { positional: [projectPath, format, output], flags } = parsed;
  const orient = orientation(format);
  if (Number(flags.fps ?? FPS) !== FPS) throw new Error('The show timeline supports only 30 fps');
  const crf = number(flags.crf ?? 14, '--crf', { max: 51 });
  const workers = number(flags.workers ?? 6, '--workers', { min: 1, max: 64, integer: true });
  const fade = number(flags.fade ?? 0, '--fade');
  const project = await loadProject(projectPath, flags.show);

  if (flags.child !== undefined) {
    const [start, end] = flags.child.split(',').map(Number);
    if (!/^\d+,\d+$/.test(flags.child) || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) ||
        end <= start || end > Math.ceil(project.data.duration * FPS)) {
      throw new Error('Invalid worker frame range');
    }
    const file = path.resolve(output);
    const renderer = frameRenderer(project, orient, { signal, profileDirectory: path.dirname(file), quiet: true });
    let failure;
    try {
      await encode(renderer, start, end, file, { crf, signal });
    } catch (error) {
      failure = error;
      throw error;
    } finally {
      await renderer.close(failure);
    }
    return;
  }

  const [start, end] = frameRange(project.data.duration, flags);
  const audio = await localAudio(project, flags.audio);
  await checkFfmpeg(signal);
  await renderVideo(project, orient, output, { start, end, crf, workers, audio, fade, signal });
});
