const fs = require('fs');
const path = require('path');

const BASE = process.env.BASE_URL || 'http://127.0.0.1:4100';
const TIMEOUT_MS = Number(process.env.TIMEOUT_MS || 25000);

const settings = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'src/settings.json'), 'utf8'));
const routes = [];
for (const category of settings.categories || []) {
  for (const item of category.items || []) {
    if (item.path) routes.push(item.path);
  }
}

const defaults = {
  url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
  q: 'naruto',
  query: 'naruto',
  text: 'hola',
  prompt: 'hola',
  user: 'github',
  emoji: '😀',
  emoji1: '😀',
  emoji2: '🔥',
  model: 'deepseek-r1',
  ratio: '1:1',
  amount: '1000',
  codeqr: 'sample',
  merchant: 'demo',
  keyorkut: 'demo',
  playerId: '12345678',
  mode: 'encode',
  algo: 'sha256'
};

function build(route) {
  if (!route.includes('?')) return route;
  const [pathname, rawQuery] = route.split('?');
  const sp = new URLSearchParams();
  for (const seg of rawQuery.split('&')) {
    if (!seg) continue;
    const [k, v = ''] = seg.split('=');
    if (k === 'apikey' || k === 'apiKey') continue;
    sp.set(k, v || defaults[k] || 'test');
  }
  const qs = sp.toString();
  return qs ? `${pathname}?${qs}` : pathname;
}

function isNonEmptyResult(val) {
  if (typeof val === 'string') return val.trim().length > 0;
  if (Array.isArray(val)) return val.length > 0;
  if (val && typeof val === 'object') return Object.keys(val).length > 0;
  if (typeof val === 'number') return Number.isFinite(val);
  if (typeof val === 'boolean') return true;
  return false;
}

async function fetchWithTimeout(url) {
  const ctrl = new AbortController();
  const timeout = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    const ct = res.headers.get('content-type') || '';
    const ab = await res.arrayBuffer();
    return { res, ct, buf: Buffer.from(ab) };
  } finally {
    clearTimeout(timeout);
  }
}

async function testRoute(route) {
  const url = `${BASE}${build(route)}`;

  try {
    const { res, ct, buf } = await fetchWithTimeout(url);

    // Binary endpoints
    if (/^image\//i.test(ct) || /^audio\//i.test(ct) || /^video\//i.test(ct) || /application\/zip/i.test(ct)) {
      const size = buf.length;
      return { route, url, http: res.status, ct, size, ok: res.status === 200 && size > 200 };
    }

    const text = buf.toString('utf8');
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }

    const status = json && typeof json.status !== 'undefined' ? json.status : null;
    const hasResult = !!(json && Object.prototype.hasOwnProperty.call(json, 'result') && isNonEmptyResult(json.result));
    const resultType = json && json.result !== undefined && json.result !== null ? (Array.isArray(json.result) ? 'array' : typeof json.result) : null;
    const ok = res.status === 200 && status === true && hasResult;

    return { route, url, http: res.status, ct, status, ok, hasResult, resultType };
  } catch (error) {
    return {
      route,
      url,
      http: null,
      ct: null,
      status: null,
      ok: false,
      error: error && error.name === 'AbortError' ? 'timeout' : String(error && error.message ? error.message : error)
    };
  }
}

(async () => {
  const CONCURRENCY = Number(process.env.CONCURRENCY || 8);
  const out = new Array(routes.length);
  let idx = 0;

  async function worker() {
    while (true) {
      const i = idx++;
      if (i >= routes.length) return;
      out[i] = await testRoute(routes[i]);
    }
  }

  const workers = [];
  for (let i = 0; i < Math.max(1, CONCURRENCY); i++) workers.push(worker());
  await Promise.all(workers);

  const sum = {
    total: out.length,
    ok: out.filter((x) => x.ok).length,
    httpErr: out.filter((x) => x.http === null || x.http >= 400).length
  };

  fs.writeFileSync('/tmp/melodiaapi-validity.json', JSON.stringify({ sum, out }, null, 2));
  console.log(JSON.stringify(sum));

  const bad = out.filter((x) => !x.ok);
  console.log(`BAD=${bad.length}`);
  for (const item of bad.slice(0, 60)) {
    console.log(`${item.http === null ? 'ERR' : item.http} ${item.ct || '-'} ${item.route}`);
  }
})();
