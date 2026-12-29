import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import os from 'node:os';
import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { sharedFile } from './cli.mjs';

export const headless = Boolean(process.env.PIXELBLOCK_CHROMIUM);
const TYPES = { '.js': 'text/javascript; charset=utf-8', '.json': 'application/json' };
const token = () => randomBytes(24).toString('hex');

function send(response, status, body = '', type = 'text/plain; charset=utf-8') {
  response.writeHead(status, {
    'content-type': type,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    'cross-origin-resource-policy': 'same-origin',
  });
  response.end(body);
}

function json(response, body) {
  send(response, 200, JSON.stringify(body), TYPES['.json']);
}

async function readBody(request, capacity) {
  const body = Buffer.allocUnsafe(capacity);
  let length = 0;
  for await (const chunk of request) {
    if (length + chunk.length > capacity) throw new Error('Request exceeded its byte limit');
    chunk.copy(body, length);
    length += chunk.length;
  }
  return body.subarray(0, length);
}

async function launchBrowser(url, profileDirectory, fail) {
  const executable = path.resolve(process.env.PIXELBLOCK_CHROMIUM);
  const stat = await fs.stat(executable).catch(() => null);
  if (!stat?.isFile()) throw new Error('PIXELBLOCK_CHROMIUM must point to a local Chromium headless shell executable');

  const profile = await fs.mkdtemp(path.join(profileDirectory ?? os.tmpdir(), 'pixelblock-browser-'));
  const windows = process.platform === 'win32';
  const browser = spawn(executable, [
    '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
    '--disable-component-update', '--disable-sync', '--disable-breakpad', '--no-proxy-server',
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost',
    '--enable-gpu', '--ignore-gpu-blocklist', '--hide-scrollbars', '--force-device-scale-factor=1',
    ...(windows ? ['--use-angle=d3d11'] : []),
    `--user-data-dir=${profile}`, url,
  ], { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true, detached: !windows });
  let stderr = '';
  let stopping = false;
  browser.stderr.setEncoding('utf8');
  browser.stderr.on('data', text => { stderr = (stderr + text).slice(-1600); });
  const exited = new Promise(resolve => {
    browser.once('error', error => {
      fail(new Error(`Could not start Chromium headless shell: ${error.message}`));
      resolve();
    });
    browser.once('exit', (code, signal) => {
      if (!stopping) fail(new Error(`Chromium headless shell exited (${signal ?? code})${stderr ? ': ' + stderr.trim() : ''}`));
      resolve();
    });
  });

  return async () => {
    stopping = true;
    if (browser.pid && browser.exitCode === null && browser.signalCode === null) {
      if (windows) {
        const kill = spawn('taskkill.exe', ['/pid', String(browser.pid), '/t', '/f'], {
          stdio: 'ignore', windowsHide: true,
        });
        kill.once('error', () => browser.kill());
        kill.once('exit', code => { if (code !== 0) browser.kill(); });
      } else {
        try { process.kill(-browser.pid, 'SIGTERM'); } catch { browser.kill(); }
      }
    }

    const timer = setTimeout(() => {
      if (!windows && browser.pid) {
        try { process.kill(-browser.pid, 'SIGKILL'); } catch {}
      }
      browser.kill('SIGKILL');
    }, 2500);
    timer.unref();
    await exited;
    clearTimeout(timer);
    if (!windows && browser.pid) {
      try { process.kill(-browser.pid, 'SIGKILL'); } catch {}
    }
    await fs.rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 });
  };
}

export async function openGpu(projectRoot, orient, {
  width, height, show = 'show.js', ss = 1.5, signal, profileDirectory, quiet = false,
  startupMs = 180_000, frameMs = 90_000,
} = {}) {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) ||
      width <= 0 || height <= 0 || width * height * 4 > 128 * 1024 * 1024) {
    throw new Error('Invalid WebGL frame dimensions');
  }
  signal?.throwIfAborted();
  const bytes = width * height * 4;
  const launch = token();
  const session = token();
  const nonce = token();
  const page = (await fs.readFile(new URL('./gpu.html', import.meta.url), 'utf8'))
    .replace('__GPU_SESSION__', session)
    .replace('__GPU_NONCE__', nonce);
  let origin;
  let claimed = false;
  let ready = false;
  let clientFailed = false;
  let sequence = 0;
  let pending = null;
  let waiter = null;
  let failure = null;
  let closing = null;
  let end = null;
  let endAcknowledged = false;
  let acknowledgeEnd;
  let stopBrowser;

  const cancel = () => fail(signal.reason);

  function settle(error, frame) {
    if (!pending) return;
    const job = pending;
    pending = null;
    clearTimeout(job.timer);
    job.signal?.removeEventListener('abort', job.abort);
    if (error) job.reject(error);
    else job.resolve(frame);
  }

  function deliver() {
    if (!waiter) return;
    if (end || failure) {
      json(waiter, end ?? { end: true, error: failure.message });
      waiter = null;
    } else if (pending && !pending.sent) {
      pending.sent = true;
      json(waiter, pending.payload);
      waiter = null;
    }
  }

  function fail(error) {
    failure ??= error instanceof Error ? error : new Error(String(error));
    settle(failure);
    deliver();
  }

  async function respond(request, response) {
    const expectedHost = new URL(origin).host;
    const route = request.url.split('?')[0];
    const method = request.method;
    if (request.headers.host !== expectedHost || !route.startsWith('/') ||
        (request.headers.origin && ![origin, 'null'].includes(request.headers.origin)) ||
        (request.headers['sec-fetch-site'] && !['none', 'same-origin'].includes(request.headers['sec-fetch-site']))) {
      send(response, 403);
      return;
    }

    if (route === `/${launch}/` && method === 'GET') {
      if (claimed || end || failure) {
        return send(response, 410, 'This rendering page has already been used. Run the command again for a new URL.');
      }
      claimed = true;
      response.setHeader('content-security-policy',
        `default-src 'none'; script-src 'self' 'nonce-${nonce}'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`);
      return send(response, 200, page, 'text/html; charset=utf-8');
    }

    const prefix = `/${session}/`;
    if (!claimed || !route.startsWith(prefix)) return send(response, 404);
    const endpoint = route.slice(prefix.length);
    if (method === 'POST' && request.headers['x-pixelblock-session'] !== session) return send(response, 403);

    if (method === 'GET' && endpoint === 'config') {
      return json(response, { orient, show, ss, width, height });
    }
    if (method === 'GET' && endpoint === 'next') {
      if (waiter) return send(response, 409, 'A renderer is already polling');
      ready = true;
      if (pending && !pending.sent) pending.rearm(frameMs);
      waiter = response;
      const hold = setTimeout(() => {
        if (waiter === response) {
          waiter = null;
          send(response, 204);
        }
      }, 15_000);
      response.once('close', () => {
        clearTimeout(hold);
        if (waiter === response) waiter = null;
      });
      deliver();
      return;
    }
    if (method === 'POST' && endpoint.startsWith('done/')) {
      const job = pending;
      if (!job?.sent || job.receiving || endpoint !== `done/${job.payload.id}`) return send(response, 409);
      job.receiving = true;

      if (request.headers['content-length'] !== String(bytes)) {
        send(response, 400, `Expected ${bytes} RGBA bytes`);
        fail(new Error(`WebGL frame length must be ${bytes} bytes`));
        return;
      }
      try {
        const frame = await readBody(request, bytes);
        if (frame.length !== bytes) throw new Error(`Expected ${bytes} bytes, received ${frame.length}`);
        if (pending !== job) return send(response, 409);
        send(response, 204);
        settle(null, frame);
      } catch (error) {
        if (!response.destroyed) send(response, 400, 'Invalid RGBA frame');
        if (pending === job) fail(new Error(`Invalid WebGL frame: ${error.message}`));
      }
      return;
    }
    if (method === 'POST' && endpoint === 'error') {
      try {
        const body = (await readBody(request, 8192)).toString('utf8');
        clientFailed = true;
        send(response, 204);
        fail(new Error(`WebGL renderer: ${body}`));
      } catch {
        if (!response.destroyed) send(response, 400, 'Invalid renderer error');
        fail(new Error('WebGL renderer reported an invalid error'));
      }
      return;
    }
    if (method === 'POST' && endpoint === 'closed' && (end || failure)) {
      send(response, 204);
      endAcknowledged = true;
      acknowledgeEnd?.();
      return;
    }
    if (method === 'GET' && endpoint.startsWith('shared/')) {
      let content;
      let type;
      try {
        const relative = endpoint.slice('shared/'.length).split('/').map(segment => {
          segment = decodeURIComponent(segment);
          if (segment.includes('/')) throw new Error('Encoded slash');
          return segment;
        }).join('/');
        const filename = await sharedFile(projectRoot, relative);
        type = TYPES[path.extname(filename)];
        content = await fs.readFile(filename);
      } catch {
        return send(response, 404);
      }
      return send(response, 200, content, type);
    }
    send(response, 404);
  }

  const server = http.createServer({ requestTimeout: 60_000, headersTimeout: 15_000 }, (req, res) => {
    respond(req, res).catch(() => {
      if (!res.headersSent && !res.destroyed) send(res, 500, 'Local renderer request failed');
      else res.destroy();
    });
  });
  server.maxConnections = 32;
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  origin = `http://127.0.0.1:${server.address().port}`;
  const url = `${origin}/${launch}/`;

  function close(error = failure) {
    closing ??= (async () => {
      end = { end: true, ...(error ? { error: error.message } : {}) };
      settle(error ?? new Error('Renderer closed'));
      let timeout;
      const ack = claimed && !clientFailed && !endAcknowledged && new Promise(resolve => {
        acknowledgeEnd = resolve;
        timeout = setTimeout(resolve, 1800);
      });
      deliver();
      if (ack) await ack;
      clearTimeout(timeout);
      signal?.removeEventListener('abort', cancel);
      await new Promise(resolve => {
        server.close(resolve);
        server.closeAllConnections();
      });
      if (stopBrowser) await stopBrowser();
    })();
    return closing;
  }

  try {
    signal?.throwIfAborted();
    signal?.addEventListener('abort', cancel, { once: true });
    if (headless) stopBrowser = await launchBrowser(url, profileDirectory, fail);
    else {
      console.log('Open this one-time URL in a local browser with WebGL enabled:');
      console.log(url);
      if (!quiet) console.log('Leave the rendering page open while this command runs.');
    }
  } catch (error) {
    await close(error);
    throw error;
  }

  return {
    frame(k, t, frameSignal) {
      if (failure || end) return Promise.reject(failure ?? new Error('Renderer closed'));
      if (pending) return Promise.reject(new Error('Only one WebGL frame request may be active'));
      if (frameSignal?.aborted) return Promise.reject(frameSignal.reason);
      return new Promise((resolve, reject) => {
        const payload = { id: ++sequence, k, t };
        const job = { payload, resolve, reject, signal: frameSignal, abort: () => fail(frameSignal.reason) };
        job.rearm = ms => {
          clearTimeout(job.timer);
          job.timer = setTimeout(() => fail(new Error(ready
            ? 'Timed out waiting for a WebGL frame. Keep the rendering page open and check its status.'
            : 'Timed out waiting for the rendering page. Run the command again and open the printed URL.')), ms);
        };
        pending = job;
        frameSignal?.addEventListener('abort', job.abort, { once: true });
        job.rearm(ready || headless ? frameMs : startupMs);
        deliver();
      });
    },
    close,
  };
}


// Convert bottom-up RGBA to the top-down ABGR logical grid.
export function toGrid(raw, width, height, unit, columns, rows) {
  const output = new Uint32Array(columns * rows);
  const quantize = value => Math.min(255, Math.round(value / (unit * unit * 12)) * 12);
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < columns; x++) {
      let r = 0, g = 0, b = 0;
      for (let j = 0; j < unit; j++) {
        let offset = ((height - 1 - (y * unit + j)) * width + x * unit) * 4;
        for (let i = 0; i < unit; i++, offset += 4) {
          r += raw[offset];
          g += raw[offset + 1];
          b += raw[offset + 2];
        }
      }
      output[y * columns + x] = (255 << 24 | quantize(b) << 16 | quantize(g) << 8 | quantize(r)) >>> 0;
    }
  }
  return output;
}

// Composite the pixel layer over its WebGL background and write top-down RGB24.
export function compose(out, width, height, unit, pixels, raw = null, step = 1) {
  const sample = (coordinate, size) => step > 1
    ? Math.min(size - 1, Math.floor(coordinate / step) * step + (step >> 1))
    : coordinate;
  for (let y = 0; y < height; y++) {
    const logicalRow = Math.floor(y / unit) * pixels.w;
    const rawRow = (height - 1 - sample(y, height)) * width;
    let offset = y * width * 3;
    for (let lx = 0; lx < pixels.w; lx++) {
      const value = pixels.u[logicalRow + lx];
      for (let i = 0; i < unit; i++) {
        if (value >>> 24) {
          out[offset++] = value & 255;
          out[offset++] = (value >> 8) & 255;
          out[offset++] = (value >> 16) & 255;
        } else if (raw) {
          const p = (rawRow + sample(lx * unit + i, width)) * 4;
          out[offset++] = raw[p];
          out[offset++] = raw[p + 1];
          out[offset++] = raw[p + 2];
        } else {
          out[offset++] = 0;
          out[offset++] = 0;
          out[offset++] = 0;
        }
      }
    }
  }
  return out;
}

export function frameRenderer(project, orient, { signal, profileDirectory, quiet } = {}) {
  const film = project.film(orient);
  if (!film.shots.length) throw new Error('The show contains no shots');
  if (film.errors.length) throw new Error('Show validation failed\n' + film.errors.join('\n'));
  const { W, H, U } = film;
  const width = W * U;
  const height = H * U;
  let gpu;
  return {
    film, width, height,
    async render(t, frameSignal = signal) {
      frameSignal?.throwIfAborted();
      const frames = new Map();
      for (const k of film.needs(t)) {
        gpu ??= await openGpu(project.root, orient, {
          width, height, show: project.showFile, signal, profileDirectory, quiet,
        });
        frames.set(k, await gpu.frame(k, t, frameSignal));
      }
      const pixels = film.render(t, { vox: k => toGrid(frames.get(k), width, height, U, W, H) });
      const voxel = film.info.vox;
      return compose(Buffer.allocUnsafe(width * height * 3), width, height, U, pixels,
        voxel ? frames.get(voxel.k) : null, voxel?.step);
    },
    async close(error) {
      await gpu?.close(error);
    },
  };
}
