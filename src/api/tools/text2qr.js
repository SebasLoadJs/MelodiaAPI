const QRCode = require('qrcode');
const MAX_QR_TEXT = 2048;

module.exports = function app(app) {
  app.get('/tools/txt2qr', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (req.abortSignal?.aborted) return;
    try {
      const text = String(req.query.text || '').trim();
      if (!text) {
        return res.status(400).json({
          status: false,
          error: 'Parametro "text" es requerido.'
        });
      }
      if (text.length > MAX_QR_TEXT) {
        return res.status(400).json({
          status: false,
          error: `El texto excede el máximo de ${MAX_QR_TEXT} caracteres.`
        });
      }

      const buf = await QRCode.toBuffer(text, {
        type: 'png',
        errorCorrectionLevel: 'M',
        margin: 2,
        scale: 8
      });
      if (req.abortSignal?.aborted) return;

      res.writeHead(200, {
        'Content-Type': 'image/png',
        'Content-Length': buf.length
      });
      res.end(buf);
    } catch {
      if (req.abortSignal?.aborted) return;
      res.status(500).json({
        status: false,
        error: 'Error al generar código QR.'
      });
    }
  });
};
