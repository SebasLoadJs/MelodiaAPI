const fs = require('fs');
const path = require('path');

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

async function testRoute(route) {
  const url = `http://127.0.0.1:4100${build(route)}`;
  const ctrl = new AbortController();
  const timeout = setTimeout(() => ctrl.abort(), 20000);

  try {
    const response = await fetch(url, { signal: ctrl.signal });
    const text = await response.text();
    clearTimeout(timeout);

    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }

    return {
      route,
      http: response.status,
      status: json && typeof json.status !== 'undefined' ? json.status : null
    };
  } catch (error) {
    clearTimeout(timeout);
    return {
      route,
      http: null,
      status: null,
      error: error.name === 'AbortError' ? 'timeout' : error.message
    };
  }
}

(async () => {
  const out = [];
  for (const route of routes) out.push(await testRoute(route));

  const sum = {
    total: out.length,
    http200: out.filter((x) => x.http === 200).length,
    httpErr: out.filter((x) => x.http === null || x.http >= 400).length,
    statusTrue: out.filter((x) => x.status === true).length
  };

  fs.writeFileSync('/tmp/melodiaapi-finalsweep.json', JSON.stringify({ sum, out }, null, 2));
  console.log(JSON.stringify(sum));

  const bad = out.filter((x) => x.http !== 200);
  console.log(`NOT200=${bad.length}`);
  for (const item of bad.slice(0, 40)) {
    console.log(`${item.http === null ? 'ERR' : item.http} ${item.route}`);
  }
})();
