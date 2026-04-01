const crypto = require('crypto');

const allowed = new Set(['md5', 'sha1', 'sha224', 'sha256', 'sha384', 'sha512']);

module.exports = function (app) {
  app.get('/tools/hash', async (req, res) => {
    const { text, algo = 'sha256' } = req.query;
    const normalized = String(algo).toLowerCase();

    if (!text) {
      return res.status(400).json({
        status: false,
        code: 400,
        error: 'Parametro "text" es requerido.'
      })
    }

    if (!allowed.has(normalized)) {
      return res.status(400).json({
        status: false,
        error: `Algoritmo no soportado. Usa: ${Array.from(allowed).join(', ')}`
      });
    }

    try {
      const hash = crypto.createHash(normalized).update(String(text)).digest('hex');
      return res.status(200).json({
        status: true,
        result: { algorithm: normalized, hash }
      });
    } catch (error) {
      return res.status(500).json({ status: false, error: error.message });
    }
  });
};
