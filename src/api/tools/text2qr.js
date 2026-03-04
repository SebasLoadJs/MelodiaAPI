const QRCode = require('qrcode');

module.exports = function app(app) {
  app.get('/tools/txt2qr', async (req, res) => {
    try {
      const text = String(req.query.text || '').trim();
      if (!text) {
        return res.status(400).json({
          status: false,
          error: 'Parametro "text" es requerido.'
        });
      }

      const buf = await QRCode.toBuffer(text, {
        type: 'png',
        errorCorrectionLevel: 'M',
        margin: 2,
        scale: 8
      });

      res.writeHead(200, {
        'Content-Type': 'image/png',
        'Content-Length': buf.length
      });
      res.end(buf);
    } catch (error) {
      res.status(500).json({
        status: false,
        error: error.message
      });
    }
  });
};
