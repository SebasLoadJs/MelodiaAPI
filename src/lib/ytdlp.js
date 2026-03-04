const { execFile } = require('child_process');

function ytdlpBin() {
  return '/usr/local/bin/yt-dlp';
}

function execYtDlp(args, timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    execFile(ytdlpBin(), args, { timeout: timeoutMs, maxBuffer: 1024 * 1024 * 16 }, (err, stdout, stderr) => {
      if (err) {
        return reject(new Error(String(stderr || err.message || 'yt-dlp failed').trim()));
      }
      resolve(String(stdout || '').trim());
    });
  });
}

async function getDirectAudioUrl(youtubeUrl) {
  const out = await execYtDlp([
    '-g',
    '-f',
    // Prefer smaller m4a first to speed up buffer downloads.
    'bestaudio[ext=m4a][abr<=64]/bestaudio[ext=m4a]/bestaudio/best',
    '--js-runtimes',
    'node',
    '--no-playlist',
    '--no-warnings',
    '--ignore-errors',
    youtubeUrl
  ]);
  const first = out.split(/\r?\n/).find(Boolean);
  if (!first || !/^https?:\/\//.test(first)) throw new Error('yt-dlp no devolvio URL de audio.');
  return first;
}

async function getDirectVideoUrl(youtubeUrl) {
  const out = await execYtDlp([
    '-g',
    '-f',
    'best[ext=mp4][vcodec!=none][acodec!=none]/best[ext=mp4]/best',
    '--js-runtimes',
    'node',
    '--no-playlist',
    '--no-warnings',
    '--ignore-errors',
    youtubeUrl
  ]);
  const first = out.split(/\r?\n/).find(Boolean);
  if (!first || !/^https?:\/\//.test(first)) throw new Error('yt-dlp no devolvio URL de video.');
  return first;
}

async function getDirectUrl(url, formatSelector = 'best') {
  const out = await execYtDlp([
    '-g',
    '-f',
    String(formatSelector || 'best'),
    '--js-runtimes',
    'node',
    '--no-playlist',
    '--no-warnings',
    '--ignore-errors',
    url
  ]);
  const first = out.split(/\r?\n/).find(Boolean);
  if (!first || !/^https?:\/\//.test(first)) throw new Error('yt-dlp no devolvio un URL directo.');
  return first;
}

async function getInfo(youtubeUrl) {
  const raw = await execYtDlp([
    '--dump-single-json',
    '--no-playlist',
    '--js-runtimes',
    'node',
    '--no-warnings',
    '--ignore-errors',
    youtubeUrl
  ]);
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
