import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export const FPS = 30;

export function parseArgs(args, required, options, usage, max = required) {
  if (args.length === 1 && ['--help', '-h'].includes(args[0])) {
    console.log(usage);
    return null;
  }

  const positional = [];
  const flags = {};
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!arg.startsWith('--')) {
      positional.push(arg);
      continue;
    }
    const name = arg.slice(2);
    if (!options.includes(name)) throw new Error(`Unknown option ${arg}\n${usage}`);
    if (Object.hasOwn(flags, name)) throw new Error(`Duplicate option ${arg}`);
    const value = args[++i];
    if (value === undefined || value.startsWith('--') || !value.trim()) {
      throw new Error(`${arg} requires a value`);
    }
    flags[name] = value;
  }
  if (positional.length < required || positional.length > max) throw new Error(usage);
  return { positional, flags };
}

export function number(value, name, { min = 0, max = Number.MAX_SAFE_INTEGER, integer = false } = {}) {
  if (typeof value === 'string' && !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value.trim())) {
    throw new Error(`${name} needs a number`);
  }
  const n = Number(value);
  if (!Number.isFinite(n) || n < min || n > max || (integer && !Number.isInteger(n))) {
    throw new Error(`${name} must be ${integer ? 'an integer' : 'a number'} from ${min} to ${max}`);
  }
  return n;
}

export function orientation(value) {
  if (value !== 'landscape' && value !== 'portrait') {
    throw new Error('Choose landscape or portrait');
  }
  return value;
}

export function sharedParts(value) {
  const parts = value.split('/');
  if (parts.some(part => !part || part === '.' || part === '..' ||
      /[<>:"\\|?*\u0000-\u001f]/.test(part) || /[. ]$/.test(part))) {
    throw new Error('Expected a file path within shared/');
  }
  if (!['.js', '.json'].includes(path.extname(parts.at(-1)))) {
    throw new Error('Only .js and .json files within shared/ are supported');
  }
  return parts;
}

export async function sharedFile(projectRoot, relative) {
  let current = projectRoot;
  const parts = sharedParts(relative);
  for (const part of ['shared', ...parts]) {
    current = path.join(current, part);
    const info = await fs.lstat(current);
    if (info.isSymbolicLink()) throw new Error('Links within shared/ are not supported');
  }
  const real = await fs.realpath(current);
  const inside = path.relative(path.join(projectRoot, 'shared'), real);
  if (!inside || inside === '..' || inside.startsWith(`..${path.sep}`) || path.isAbsolute(inside) ||
      !(await fs.stat(real)).isFile()) {
    throw new Error('Expected a regular file within shared/');
  }
  return real;
}

export async function loadProject(project, showFile = 'show.js') {
  if (path.extname(showFile) !== '.js') throw new Error('--show requires a .js module in shared/');
  const root = await fs.realpath(path.resolve(project));
  const load = async relative => import(pathToFileURL(await sharedFile(root, relative)).href);
  const dataPath = await sharedFile(root, 'data.json');
  const data = JSON.parse(await fs.readFile(dataPath, 'utf8'));
  if (!Number.isFinite(data.duration) || data.duration <= 0 ||
      !Number.isSafeInteger(Math.ceil(data.duration * FPS))) {
    throw new Error('shared/data.json must specify a positive duration in seconds');
  }
  const [showModule, { makeFilm }] = await Promise.all([load(showFile), load('lib/film.js')]);
  return { root, showFile, showModule, data, load, film: orient => makeFilm(showModule.default, data, orient) };
}

export function frameRange(duration, { from = 0, to } = {}) {
  from = number(from, '--from');
  if (to !== undefined) to = number(to, '--to');
  const start = Math.round(from * FPS);
  const end = Math.min(Math.ceil(duration * FPS), to === undefined ? Infinity : Math.round(to * FPS));
  if ((to !== undefined && to <= from) || from >= duration || end <= start) {
    throw new Error('The selected interval contains no frames at 30 fps');
  }
  return [start, end];
}

export const ffmpeg = process.env.PIXELBLOCK_FFMPEG
  ? path.resolve(process.env.PIXELBLOCK_FFMPEG)
  : 'ffmpeg';

export function startProcess(command, args, { signal, label = command, cooperative = false, ...options } = {}) {
  signal?.throwIfAborted();
  const child = spawn(command, args, { windowsHide: true, ...options });
  let spawnError;
  let finished = false;
  let killTimer;
  child.stdin?.on('error', () => {});
  child.once('error', error => { spawnError = error; });
  const result = new Promise(resolve => child.once('close', (status, reason) => {
    finished = true;
    clearTimeout(killTimer);
    signal?.removeEventListener('abort', stop);
    const error = spawnError
      ? new Error(`Could not start ${label}: ${spawnError.message}`, { cause: spawnError })
      : status === 0 ? null : new Error(`${label} failed (${reason ?? `exit ${status}`})`);
    resolve(error);
  }));

  function stop() {
    if (finished || killTimer || !child.pid) return;
    if (cooperative && child.connected) {
      child.send({ type: 'pixelblock-cancel' }, error => { if (error) child.kill(); });
    } else {
      child.kill();
    }
    killTimer = setTimeout(() => child.kill('SIGKILL'), cooperative ? 12_000 : 2500);
    killTimer.unref();
  }

  signal?.addEventListener('abort', stop, { once: true });
  return { child, result, stop };
}

export async function runProcess(command, args, options) {
  const error = await startProcess(command, args, options).result;
  options?.signal?.throwIfAborted();
  if (error) throw error;
}

export async function checkFfmpeg(signal) {
  try {
    await runProcess(ffmpeg, ['-version'], { label: 'FFmpeg', signal, stdio: 'ignore' });
  } catch (error) {
    signal?.throwIfAborted();
    throw new Error(`FFmpeg is unavailable. Install it on PATH or set PIXELBLOCK_FFMPEG to its executable.\n${error.message}`);
  }
}

export async function localAudio(project, supplied) {
  const filename = supplied
    ? path.resolve(supplied)
    : project.data.audioFile ? path.resolve(project.root, project.data.audioFile) : null;
  if (filename && !(await fs.stat(filename)).isFile()) throw new Error(`Audio is not a file: ${filename}`);
  return filename;
}

export async function runCli(main) {
  const controller = new AbortController();
  const interrupt = () => controller.abort(new Error('Interrupted'));
  const message = value => { if (value?.type === 'pixelblock-cancel') interrupt(); };
  process.on('SIGINT', interrupt);
  process.on('SIGTERM', interrupt);
  if (process.connected) {
    process.on('message', message);
    process.on('disconnect', interrupt);
  }
  try {
    await main(process.argv.slice(2), controller.signal);
  } catch (error) {
    console.error(error.message || error);
    process.exitCode = controller.signal.aborted ? 130 : 1;
  } finally {
    process.off('SIGINT', interrupt);
    process.off('SIGTERM', interrupt);
    process.off('message', message);
    process.off('disconnect', interrupt);
    if (process.connected) process.disconnect();
  }
}
