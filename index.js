const express = require('express');
const chalk = require('chalk');
const fs = require('fs');
const cors = require('cors');
const path = require('path');
require("./function.js")

const app = express();
const PORT = process.env.PORT || 4000;

app.enable("trust proxy");
app.set("json spaces", 2);

app.use(express.json());
app.use(express.urlencoded({ extended: false }));
app.use(cors());
app.use('/', express.static(path.join(__dirname, 'api-page')));

// Expose only public assets under /src; block source folders.
app.use(
  '/src',
  (req, res, next) => {
    try {
      const p = decodeURIComponent(req.path || '')
      if (p.startsWith('/api') || p.startsWith('/lib')) {
        return res.status(404).end()
      }
      return next()
    } catch {
      return res.status(400).end()
    }
  },
  express.static(path.join(__dirname, 'src'), { index: false, dotfiles: 'deny' })
);

const settingsPath = path.join(__dirname, './src/settings.json');
const settings = JSON.parse(fs.readFileSync(settingsPath, 'utf-8'));
global.apikey = settings.apiSettings.apikey

const apiPrefixes = [
  '/api/',
  '/ai/',
  '/anime/',
  '/nontonanime/',
  '/download/',
  '/imagecreator/',
  '/orderkuota/',
  '/search/',
  '/stalk/',
  '/tools/',
  '/random/'
];

function isApiPath(reqPath) {
  return apiPrefixes.some((prefix) => reqPath.startsWith(prefix));
}

function missingParam(res, name) {
    return res.status(400).json({
        status: false,
        code: 400,
        error: `Parametro "${name}" es requerido.`
    })
}

app.use((req, res, next) => {
console.log(chalk.bgHex('#FFFF99').hex('#333').bold(` Request Route: ${req.path} `));

    if (isApiPath(req.path)) global.totalreq += 1

    const originalJson = res.json;
    const originalSend = res.send;

    res.json = function (data) {
        if (data && typeof data === 'object') {
            let normalized = { ...data };

            if (typeof normalized.result === 'undefined' && typeof normalized.results !== 'undefined') {
                normalized.result = normalized.results;
                delete normalized.results;
            }
            if (typeof normalized.status === 'undefined') normalized.status = true;
            if (normalized.status === false && typeof normalized.code === 'undefined') {
                normalized.code = typeof res.statusCode === 'number' ? res.statusCode : 500;
            }

            const responseData = {
                creator: settings.apiSettings.creator || 'Melodia',
                ...normalized
            };

            return originalJson.call(this, responseData);
        }
        return originalJson.call(this, data);
    };

    res.send = function (body) {
        const ct = this.getHeader('content-type') || this.getHeader('Content-Type') || '';
        const isJson = String(ct).toLowerCase().includes('application/json');

        // If response is already JSON (res.json uses res.send internally), do not wrap again.
        if (isJson) return originalSend.call(this, body);

        if (isApiPath(req.path) && typeof res.statusCode === 'number' && res.statusCode >= 400) {
            const msg = Buffer.isBuffer(body)
                ? body.toString('utf8')
                : (typeof body === 'string' ? body : (body && body.message ? String(body.message) : 'Request failed'));
            const clean = String(msg || '').replace(/^Error:\s*/i, '').trim();

            const payload = {
                status: false,
                code: res.statusCode,
                error: clean || 'Request failed',
                path: req.path,
                creator: settings.apiSettings.creator || 'Melodia'
            };

            const json = JSON.stringify(payload, null, app.get('json spaces'));
            this.setHeader('Content-Type', 'application/json; charset=utf-8');
            return originalSend.call(this, json);
        }

        return originalSend.call(this, body);
    };

    next();
});

// Basic request validation for query-based endpoints.
// Goal: make endpoints fail fast with 400 instead of crashing/returning null.
app.use((req, res, next) => {
    if (!isApiPath(req.path)) return next()

    // Most endpoints are GET + query params.
    if (req.method !== 'GET') return next()

    const p = req.path

    // Downloaders
    if (p.startsWith('/download/')) {
        if (p === '/download/playspotify') {
            if (!req.query.q) return missingParam(res, 'q')
            return next()
        }
        if (!req.query.url) return missingParam(res, 'url')
        return next()
    }

    // AI
    if (p.startsWith('/ai/')) {
        if (p === '/ai/deepseek') {
            if (!req.query.prompt) return missingParam(res, 'prompt')
            return next()
        }
        if (p === '/ai/qwen-image' || p === '/ai/qwen-video') {
            if (!req.query.prompt) return missingParam(res, 'prompt')
            return next()
        }
        if (!req.query.text) return missingParam(res, 'text')
        if (p === '/ai/hydromind' && !req.query.model) return missingParam(res, 'model')
        return next()
    }

    // Anime
    if (p === '/anime/animedao/search') {
        if (!req.query.query) return missingParam(res, 'query')
        return next()
    }
    if (p.startsWith('/nontonanime/')) {
        if (p === '/nontonanime/search' && !req.query.q) return missingParam(res, 'q')
        if (p === '/nontonanime/download' && !req.query.url) return missingParam(res, 'url')
        return next()
    }

    // Search
    if (p.startsWith('/search/')) {
        if (!req.query.q) return missingParam(res, 'q')
        return next()
    }

    // Stalk
    if (p.startsWith('/stalk/')) {
        if (p === '/stalk/ffstalk' && !req.query.playerId) return missingParam(res, 'playerId')
        if (p === '/stalk/npm' && !req.query.q) return missingParam(res, 'q')
        if (!req.query.user) return missingParam(res, 'user')
        return next()
    }

    // Tools
    if (p === '/tools/ocr' && !req.query.url) return missingParam(res, 'url')
    if (p === '/tools/ssweb' && !req.query.url) return missingParam(res, 'url')
    if (p === '/tools/text-to-speech' && !req.query.text) return missingParam(res, 'text')
    if (p === '/tools/txt2qr' && !req.query.text) return missingParam(res, 'text')
    if (p === '/tools/saveweb2zip' && !req.query.url) return missingParam(res, 'url')
    if (p === '/tools/stockgag' && !req.query.text) return missingParam(res, 'text')

    return next()
})

// Api Route
let totalRoutes = 0;
const apiFolder = path.join(__dirname, './src/api');
fs.readdirSync(apiFolder).forEach((subfolder) => {
    const subfolderPath = path.join(apiFolder, subfolder);
    if (fs.statSync(subfolderPath).isDirectory()) {
        fs.readdirSync(subfolderPath).forEach((file) => {
            const filePath = path.join(subfolderPath, file);
            if (path.extname(file) === '.js') {
                require(filePath)(app);
                totalRoutes++;
                console.log(chalk.bgHex('#FFFF99').hex('#333').bold(` Loaded Route: ${path.basename(file)} `));
            }
        });
    }
});
console.log(chalk.bgHex('#90EE90').hex('#333').bold(' Load Complete! ✓ '));
console.log(chalk.bgHex('#90EE90').hex('#333').bold(` Total Routes Loaded: ${totalRoutes} `));

app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'api-page', 'index.html'));
});

app.use((req, res, next) => {
    if (isApiPath(req.path)) {
        return res.status(404).json({
            status: false,
            code: 404,
            error: 'Not Found',
            path: req.path
        });
    }
    res.status(404).sendFile(process.cwd() + "/api-page/404.html");
});

app.use((err, req, res, next) => {
    console.error(err.stack);
    if (isApiPath(req.path)) {
        return res.status(500).json({
            status: false,
            code: 500,
            error: err && err.message ? err.message : 'Internal Error',
            path: req.path
        });
    }
    res.status(500).sendFile(process.cwd() + "/api-page/500.html");
});

process.on('uncaughtException', (err) => {
    console.error('uncaughtException:', err);
});

process.on('unhandledRejection', (reason) => {
    console.error('unhandledRejection:', reason);
});

if (require.main === module) {
    app.listen(PORT, () => {
        console.log(chalk.bgHex('#90EE90').hex('#333').bold(` Server is running on port ${PORT} `));
    });
}

module.exports = app;
