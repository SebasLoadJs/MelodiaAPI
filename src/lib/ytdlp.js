const { execFile } = require('child_process');
const net = require('net');
const { Bulkhead, abortError, intOption } = require('./bulkhead');

function ytdlpBin() {
  return String(process.env.YTDLP_BIN || 'yt-dlp');
}

function getExtraArgs() {
  const args = String(process.env.YTDLP_EXTRA_ARGS || '').trim().split(/\s+/).filter(Boolean);
  if (args.includes('--no-check-certificates')) throw new Error('YTDLP_EXTRA_ARGS no puede desactivar TLS');
  return args.filter(value => value !== '--force-ipv4' && value !== '--force-ipv6');
}

async function normalizePublicUrl(input) {
  if (typeof global.assertSafeUrl === 'function') return await global.assertSafeUrl(input);
  let parsed;
  try {
    parsed = new URL(String(input || ''));
  } catch {
    throw new Error('URL invalida.');
  }
  const host = parsed.hostname.toLowerCase();
  if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || parsed.username || parsed.password) {
    throw new Error('URL no permitida.');
  }
  if (host === 'localhost' || host.endsWith('.localhost') || net.isIP(host)) {
    throw new Error('Host no permitido.');
  }
  return parsed.toString();
}

const DEFAULT_TIMEOUT_MS = intOption(process.env.YTDLP_TIMEOUT_MS, 60_000, 1000, 10 * 60_000);
const CACHE_TTL_MS = intOption(process.env.YTDLP_CACHE_TTL_MS, 7_200_000, 1000, 24 * 60 * 60_000);
const CACHE_MAX = intOption(process.env.YTDLP_CACHE_MAX, 500, 10, 100_000);
const MAX_BUFFER_BYTES = intOption(process.env.YTDLP_MAX_BUFFER_MB, 16, 1, 1024) * 1024 * 1024;

// Completed results and in-flight work are separate. In-flight promises remain
// registered until completion, so slow yt-dlp calls cannot be duplicated.
const _cache = new Map();
const _inflight = new Map();
const _activeProcesses = new Set();
const SUPPORTS_PROCESS_GROUPS = process.platform !== 'win32';

function killProcessTree(child) {
  if (!child) return;
  if (SUPPORTS_PROCESS_GROUPS && Number.isInteger(child.pid)) {
    try { process.kill(-child.pid, 'SIGKILL'); } catch {}
  }
  try { child.kill('SIGKILL'); } catch {}
}

const ytdlpBulkhead = new Bulkhead({
  name: 'yt-dlp',
  concurrency: Number(process.env.YTDLP_MAX_CONCURRENT || 4),
  maxQueue: Number(process.env.YTDLP_MAX_QUEUE || 20),
  queueTimeoutMs: Number(process.env.YTDLP_QUEUE_TIMEOUT_MS || 10_000),
  retryAfterMs: Number(process.env.YTDLP_RETRY_AFTER_MS || 2000)
});

function clearCache() {
  _cache.clear();
  _inflight.clear();
}

function _cacheGet(key) {
  const v = _cache.get(key);
  if (!v) return null;
  if (typeof v.expiresAt === 'number' && v.expiresAt <= Date.now()) {
    _cache.delete(key);
    return null;
  }
  _cache.delete(key);
  _cache.set(key, v);
  return v.value;
}

function _cacheSet(key, value, ttlMs = CACHE_TTL_MS) {
  if (_cache.size >= CACHE_MAX && !_cache.has(key)) {
    const oldest = _cache.keys().next().value;
    if (typeof oldest !== 'undefined') _cache.delete(oldest);
  }
  _cache.delete(key);
  _cache.set(key, { value, expiresAt: Date.now() + Math.max(1, Number(ttlMs) || 1) });
}

function _waitForInflight(entry, signal) {
  if (signal && signal.aborted) return Promise.reject(abortError(signal.reason));

  entry.waiters += 1;
  return new Promise((resolve, reject) => {
    let done = false;
    const finish = (callback, value) => {
      if (done) return;
      done = true;
      if (signal) signal.removeEventListener('abort', onAbort);
      entry.waiters = Math.max(0, entry.waiters - 1);
      if (entry.waiters === 0 && !entry.settled && !entry.controller.signal.aborted) {
        const error = new Error('yt-dlp operation has no active waiters');
        error.code = 'YTDLP_NO_WAITERS';
        entry.controller.abort(error);
      }
      callback(value);
    };
    const onAbort = () => finish(reject, abortError(signal && signal.reason));
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    entry.promise.then(
      (value) => finish(resolve, value),
      (error) => finish(reject, error)
    );
  });
}

async function _cached(key, fn, ttlMs = CACHE_TTL_MS, options = {}) {
  const signal = options && options.signal ? options.signal : null;
  if (signal && signal.aborted) throw abortError(signal.reason);

  // Signed media URLs can be revoked before their nominal cache TTL. A caller
  // that observed an upstream 403 may explicitly discard only that entry.
  if (options && options.refresh === true) _cache.delete(key);

  const hit = _cacheGet(key);
  if (hit !== null) return hit;

  const pending = _inflight.get(key);
  if (pending && !pending.settled && !pending.controller.signal.aborted) {
    return await _waitForInflight(pending, signal);
  }
  if (pending && _inflight.get(key) === pending) _inflight.delete(key);

  const entry = {
    controller: new AbortController(),
    promise: null,
    settled: false,
    waiters: 0
  };
  entry.promise = Promise.resolve()
    .then(() => fn(entry.controller.signal))
    .then((val) => {
      _cacheSet(key, val, ttlMs);
      return val;
    })
    .finally(() => {
      entry.settled = true;
      if (_inflight.get(key) === entry) _inflight.delete(key);
    });

  _inflight.set(key, entry);
  return await _waitForInflight(entry, signal);
}

async function execYtDlp(args, timeoutMs = DEFAULT_TIMEOUT_MS, options = {}) {
  const extraArgs = getExtraArgs();
  const allArgs = [...extraArgs, ...args];
  const signal = options && options.signal ? options.signal : undefined;

  return await ytdlpBulkhead.run(() => new Promise((resolve, reject) => {
    const child = execFile(ytdlpBin(), allArgs, {
      timeout: Math.max(1000, Number(timeoutMs) || DEFAULT_TIMEOUT_MS),
      maxBuffer: MAX_BUFFER_BYTES,
      killSignal: 'SIGKILL',
      windowsHide: true,
      detached: SUPPORTS_PROCESS_GROUPS,
      signal
    }, (err, stdout, stderr) => {
      _activeProcesses.delete(child);
      if (err) {
        const error = new Error(String(stderr || err.message || 'yt-dlp failed').trim());
        error.code = err.code || 'YTDLP_FAILED';
        return reject(error);
      }
      resolve(String(stdout || '').trim());
    });
    _activeProcesses.add(child);
    child.once('exit', (code, exitSignal) => {
      if (exitSignal || (code !== null && code !== 0)) killProcessTree(child);
    });
    child.once('close', () => _activeProcesses.delete(child));
  }), { signal });
}

function closeYtDlp(options = {}) {
  ytdlpBulkhead.close();
  if (options.killActive === false) return;
  for (const entry of _inflight.values()) {
    if (entry && entry.controller && !entry.controller.signal.aborted) {
      entry.controller.abort(new Error('yt-dlp is shutting down'));
    }
  }
  for (const child of _activeProcesses) {
    killProcessTree(child);
  }
  _activeProcesses.clear();
}

function youtubeExtractorArgs() {
  const family = String(process.env.YTDLP_IP_FAMILY || '4');
  if (family !== '4' && family !== '6') throw new Error('YTDLP_IP_FAMILY debe ser 4 o 6');
  return [
    '--extractor-args', 'youtube:player_client=web,default',
    '--no-cache-dir',
    '--socket-timeout', '30',
    '--retries', '2',
    family === '6' ? '--force-ipv6' : '--force-ipv4',
    '--source-address', family === '6' ? '::' : '0.0.0.0'
  ];
}

async function getDirectAudioUrl(youtubeUrl, options = {}) {
  const safeUrl = await normalizePublicUrl(youtubeUrl);
  const key = `a|${safeUrl}`;
  const out = await _cached(key, (signal) => execYtDlp([
    '-g',
    ...youtubeExtractorArgs(),
    '-f',
    // Prefer smaller m4a first to speed up buffer downloads.
    'bestaudio[ext=m4a][abr<=64]/bestaudio[ext=m4a]/bestaudio/best',
    '--no-playlist',
    '--no-warnings',
    '--ignore-errors',
    safeUrl
  ], DEFAULT_TIMEOUT_MS, { signal }), CACHE_TTL_MS, options);
  const first = out.split(/\r?\n/).find(Boolean);
  if (!first || !/^https?:\/\//.test(first)) throw new Error('yt-dlp no devolvio URL de audio.');
  return first;
}

async function getDirectVideoUrl(youtubeUrl, options = {}) {
  const safeUrl = await normalizePublicUrl(youtubeUrl);
  const key = `v|${safeUrl}`;
  const out = await _cached(key, (signal) => execYtDlp([
    '-g',
    ...youtubeExtractorArgs(),
    '-f',
    'best[ext=mp4][vcodec!=none][acodec!=none]/best[ext=mp4]/best',
    '--no-playlist',
    '--no-warnings',
    '--ignore-errors',
    safeUrl
  ], DEFAULT_TIMEOUT_MS, { signal }), CACHE_TTL_MS, options);
  const first = out.split(/\r?\n/).find(Boolean);
  if (!first || !/^https?:\/\//.test(first)) throw new Error('yt-dlp no devolvio URL de video.');
  return first;
}

async function getDirectUrl(url, formatSelector = 'best', options = {}) {
  if (formatSelector && typeof formatSelector === 'object') {
    options = formatSelector;
    formatSelector = 'best';
  }
  const safeUrl = await normalizePublicUrl(url);
  const key = `g|${formatSelector}|${safeUrl}`;
  const out = await _cached(key, (signal) => execYtDlp([
    '-g',
    ...youtubeExtractorArgs(),
    '-f',
    String(formatSelector || 'best'),
    '--js-runtimes',
    'node',
    '--no-playlist',
    '--no-warnings',
    '--ignore-errors',
    safeUrl
  ], DEFAULT_TIMEOUT_MS, { signal }), CACHE_TTL_MS, options);
  const first = out.split(/\r?\n/).find(Boolean);
  if (!first || !/^https?:\/\//.test(first)) throw new Error('yt-dlp no devolvio un URL directo.');
  return first;
}

async function getInfo(youtubeUrl, options = {}) {
  const safeUrl = await normalizePublicUrl(youtubeUrl);
  const key = `i|${safeUrl}`;
  const raw = await _cached(key, (signal) => execYtDlp([
    '--dump-single-json',
    ...youtubeExtractorArgs(),
    '--no-playlist',
    '--js-runtimes',
    'node',
    '--no-warnings',
    '--ignore-errors',
    safeUrl
  ], DEFAULT_TIMEOUT_MS, { signal }), 300000, options);
  try {
    return JSON.parse(raw || '{}');
  } catch {
    return {};
  }
}

module.exports = {
  execYtDlp,
  getDirectAudioUrl,
  getDirectVideoUrl,
  getDirectUrl,
  getInfo,
  clearCache,
  getYtDlpStats: () => ({
    ...ytdlpBulkhead.stats(),
    cached: _cache.size,
    inflight: _inflight.size,
    processes: _activeProcesses.size
  }),
  closeYtDlp
};
