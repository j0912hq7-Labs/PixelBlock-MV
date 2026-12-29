import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FPS, ffmpeg, runProcess, startProcess } from './cli.mjs';
import { frameRenderer, headless } from './gpu.mjs';

const BASE = ['-nostdin', '-y', '-loglevel', 'error'];
const VIDEO_FILTER = 'scale=in_range=pc:out_range=tv:out_color_matrix=bt709:flags=accurate_rnd+full_chroma_int,format=yuv420p';

async function writeInput(stream, buffer) {
  await new Promise((resolve, reject) => {
    stream.write(buffer, error => error ? reject(error) : resolve());
  });
}

export async function encode(renderer, start, end, file, { crf, signal, progress } = {}) {
  const { width, height } = renderer;
  const ff = startProcess(ffmpeg, [
    ...BASE, '-f', 'rawvideo', '-pixel_format', 'rgb24', '-video_size', `${width}x${height}`,
    '-framerate', String(FPS), '-i', 'pipe:0', '-vf', VIDEO_FILTER,
    '-c:v', 'libx264', '-preset', 'medium', '-crf', String(crf), '-tune', 'animation',
    '-g', String(FPS * 2), '-threads', '4', '-colorspace', 'bt709', '-color_primaries', 'bt709',
    '-color_trc', 'bt709', '-color_range', 'tv', file,
  ], { signal, label: 'FFmpeg encoder', stdio: ['pipe', 'inherit', 'inherit'] });

  const encoder = new AbortController();
  const renderSignal = signal ? AbortSignal.any([encoder.signal, signal]) : encoder.signal;
  const check = ff.result.then(error => {
    if (error) encoder.abort(error);
    return error;
  });

  try {
    for (let i = start; i < end; i++) {
      const frame = await renderer.render(i / FPS, renderSignal);
      await writeInput(ff.child.stdin, frame);
      progress?.(i - start + 1);
    }
    ff.child.stdin.end();
    const error = await check;
    if (error) throw error;
    signal?.throwIfAborted();
  } catch (error) {
    const inputClosed = ['EPIPE', 'ERR_STREAM_DESTROYED', 'ERR_STREAM_WRITE_AFTER_END'].includes(error.code);
    let encoderError;
    if (inputClosed) {
      ff.child.stdin.end();
      encoderError = await check;
    }
    throw signal?.reason ?? encoderError ?? error;
  } finally {
    ff.stop();
    await check;
  }
}

async function encodeParts(project, orient, temp, start, end, workers, crf, signal) {
  const count = Math.min(workers, Math.ceil((end - start) / FPS));
  const failure = new AbortController();
  const combined = AbortSignal.any([signal, failure.signal]);
  const files = Array.from({ length: count }, (_, i) => `part-${i}.mp4`);
  const script = fileURLToPath(new URL('./render.mjs', import.meta.url));
  const jobs = await Promise.allSettled(files.map(async (file, index) => {
    const from = start + Math.floor((end - start) * index / count);
    const to = start + Math.floor((end - start) * (index + 1) / count);
    try {
      await runProcess(process.execPath, [
        script, project.root, orient, path.join(temp, file), '--show', project.showFile,
        '--crf', String(crf), '--child', `${from},${to}`,
      ], {
        signal: combined, label: `Render worker ${index + 1}`, cooperative: true,
        stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
      });
    } catch (error) {
      failure.abort(error);
      throw error;
    }
  }));
  if (jobs.some(job => job.status === 'rejected')) throw signal.reason ?? failure.signal.reason;
  return files;
}

export async function renderVideo(project, orient, out, {
  start, end, crf, workers = 6, audio = null, fade = 0, renderer, signal,
}) {
  signal.throwIfAborted();
  out = path.resolve(out);
  if (path.extname(out).toLowerCase() !== '.mp4') throw new Error('Choose an .mp4 output file');
  if (audio) {
    const target = await fs.realpath(out).catch(() => out);
    const source = await fs.realpath(audio);
    const normalize = p => process.platform === 'win32' ? p.toLowerCase() : p;
    if (normalize(target) === normalize(source)) throw new Error('The output would overwrite the input audio');
  }

  const begin = Date.now();
  const duration = (end - start) / FPS;
  const outputDirectory = path.dirname(out);
  await fs.mkdir(outputDirectory, { recursive: true });
  const temp = await fs.mkdtemp(path.join(outputDirectory, '.pixelblock-'));
  let ownRenderer;
  let failure;
  try {
    let files;
    if (!renderer && headless && workers > 1 && end - start > FPS) {
      files = await encodeParts(project, orient, temp, start, end, workers, crf, signal);
    } else {
      files = ['part-0.mp4'];
      if (!renderer) ownRenderer = frameRenderer(project, orient, { signal, profileDirectory: temp });
      await encode(renderer ?? ownRenderer, start, end, path.join(temp, files[0]), {
        crf, signal,
        progress(count) {
          if (count % (FPS * 2) === 0) console.log(`${orient} ${count}/${end - start} frames`);
        },
      });
    }

    let video = ['-i', path.join(temp, files[0])];
    if (files.length > 1) {
      const list = path.join(temp, 'segments.ffconcat');
      await fs.writeFile(list, 'ffconcat version 1.0\n' + files.map(file => `file ${file}\n`).join(''));
      video = ['-f', 'concat', '-safe', '1', '-protocol_whitelist', 'file', '-i', list];
    }

    const staged = path.join(temp, 'output.mp4');
    const fadeLength = Math.min(duration, fade);
    const audioArgs = audio ? [
      '-ss', String(start / FPS), '-protocol_whitelist', 'file', '-i', audio,
      '-map', '0:v:0', '-map', '1:a:0',
      ...(fadeLength ? ['-af', `afade=t=in:d=${Math.min(0.04, duration)},afade=t=out:st=${duration - fadeLength}:d=${fadeLength}`] : []),
      '-c:a', 'aac', '-b:a', '320k', '-t', String(duration),
    ] : ['-map', '0:v:0'];
    await runProcess(ffmpeg, [...BASE, ...video, ...audioArgs, '-c:v', 'copy', '-movflags', '+faststart', staged],
      { signal, label: 'FFmpeg MP4 export', stdio: 'inherit' });
    signal.throwIfAborted();
    await fs.rename(staged, out);
    console.log(`DONE ${out} (${end - start} frames, ${((Date.now() - begin) / 1000).toFixed(1)} s)`);
  } catch (error) {
    failure = error;
    throw error;
  } finally {
    try {
      await ownRenderer?.close(failure);
    } finally {
      await fs.rm(temp, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 });
    }
  }
}

export async function writeImage(width, height, buffer, file, signal) {
  const temp = await fs.mkdtemp(path.join(path.dirname(file), '.pixelblock-'));
  const staged = path.join(temp, 'image.png');
  try {
    const ff = startProcess(ffmpeg, [
      ...BASE, '-f', 'rawvideo', '-pixel_format', 'rgb24', '-video_size', `${width}x${height}`,
      '-i', 'pipe:0', '-frames:v', '1', '-update', '1', staged,
    ], { signal, label: 'FFmpeg PNG encoder', stdio: ['pipe', 'inherit', 'inherit'] });
    ff.child.stdin.end(buffer);
    const error = await ff.result;
    signal.throwIfAborted();
    if (error) throw error;
    await fs.rename(staged, file);
  } finally {
    await fs.rm(temp, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 });
  }
}
