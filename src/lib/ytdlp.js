const { execFile } = require('child_process');

function ytdlpBin() {
  // Prefer explicit path, otherwise rely on PATH.
  return String(process.env.YTDLP_BIN || 'yt-dlp');
}

const DEFAULT_TIMEOUT_MS = Number(process.env.YTDLP_TIMEOUT_MS || 30000);
const CACHE_TTL_MS = Number(process.env.YTDLP_CACHE_TTL_MS || 120000);

// In-memory cache + in-flight dedupe to reduce repeated yt-dlp calls.
// Key -> { expiresAt, value } where value may be a Promise while in-flight.
const _cache = new Map();

function _cacheGet(key) {
  const v = _cache.get(key);
  if (!v) return null;
  if (typeof v.expiresAt === 'number' && v.expiresAt <= Date.now()) {
    _cache.delete(key);
    return null;
  }
  return v.value;
}

function _cacheSet(key, value, ttlMs = CACHE_TTL_MS) {
  _cache.set(key, { value, expiresAt: Date.now() + Math.max(1, Number(ttlMs) || 1) });
}

async function _cached(key, fn, ttlMs = CACHE_TTL_MS) {
  const hit = _cacheGet(key);
  if (hit) return await hit;

  const p = (async () => {
    try {
      const val = await fn();
      _cacheSet(key, val, ttlMs);
      return val;
    } catch (e) {
      _cache.delete(key);
      throw e;
    }
  })();

  // Store in-flight promise with short TTL to dedupe concurrent calls.
  _cacheSet(key, p, Math.min(15000, Math.max(1000, ttlMs)));
  return await p;
}

function execYtDlp(args, timeoutMs = DEFAULT_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    execFile(ytdlpBin(), args, { timeout: timeoutMs, maxBuffer: 1024 * 1024 * 16 }, (err, stdout, stderr) => {
      if (err) {
        return reject(new Error(String(stderr || err.message || 'yt-dlp failed').trim()));
      }
      resolve(String(stdout || '').trim());
    });
  });
}

function youtubeExtractorArgs() {
  // Speed/stability: try android+web clients; reduces breakage when one blocks.
  return ['--extractor-args', 'youtube:player_client=android,web'];
}

async function getDirectAudioUrl(youtubeUrl) {
  const key = `a|${youtubeUrl}`;
  const out = await _cached(key, () => execYtDlp([
    '-g',
    ...youtubeExtractorArgs(),
    '-f',
    // Prefer smaller m4a first to speed up buffer downloads.
    'bestaudio[ext=m4a][abr<=64]/bestaudio[ext=m4a]/bestaudio/best',
    '--js-runtimes',
    'node',
    '--no-playlist',
    '--no-warnings',
    '--ignore-errors',
    youtubeUrl
  ]));
  const first = out.split(/\r?\n/).find(Boolean);
  if (!first || !/^https?:\/\//.test(first)) throw new Error('yt-dlp no devolvio URL de audio.');
  return first;
}

async function getDirectVideoUrl(youtubeUrl) {
  const key = `v|${youtubeUrl}`;
  const out = await _cached(key, () => execYtDlp([
    '-g',
    ...youtubeExtractorArgs(),
    '-f',
    'best[ext=mp4][vcodec!=none][acodec!=none]/best[ext=mp4]/best',
    '--js-runtimes',
    'node',
    '--no-playlist',
    '--no-warnings',
    '--ignore-errors',
    youtubeUrl
  ]));
  const first = out.split(/\r?\n/).find(Boolean);
  if (!first || !/^https?:\/\//.test(first)) throw new Error('yt-dlp no devolvio URL de video.');
  return first;
}

async function getDirectUrl(url, formatSelector = 'best') {
  const key = `g|${formatSelector}|${url}`;
  const out = await _cached(key, () => execYtDlp([
    '-g',
    ...youtubeExtractorArgs(),
    '-f',
    String(formatSelector || 'best'),
    '--js-runtimes',
    'node',
    '--no-playlist',
    '--no-warnings',
    '--ignore-errors',
    url
  ]));
  const first = out.split(/\r?\n/).find(Boolean);
  if (!first || !/^https?:\/\//.test(first)) throw new Error('yt-dlp no devolvio un URL directo.');
  return first;
}

async function getInfo(youtubeUrl) {
  const key = `i|${youtubeUrl}`;
  const raw = await _cached(key, () => execYtDlp([
    '--dump-single-json',
    ...youtubeExtractorArgs(),
    '--no-playlist',
    '--js-runtimes',
    'node',
    '--no-warnings',
    '--ignore-errors',
    youtubeUrl
  ]), 300000);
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
  getInfo
};
