const Jimp = require('jimp');

module.exports = function app(app) {
  app.get('/imagecreator/sertifkat-tolol', async (req, res) => {
    try {
      const text = String(req.query.text || '').trim();
      if (!text) {
        return res.status(400).json({
          status: false,
          error: 'Parametro "text" es requerido.'
        });
      }

      const W = 1000;
      const H = 650;

      const border = new Jimp(W, H, 0x111111ff);
      const inner = new Jimp(W - 60, H - 60, 0xffffffff);
      border.composite(inner, 30, 30);

      const titleFont = await Jimp.loadFont(Jimp.FONT_SANS_64_BLACK);
      const bodyFont = await Jimp.loadFont(Jimp.FONT_SANS_32_BLACK);
      const smallFont = await Jimp.loadFont(Jimp.FONT_SANS_16_BLACK);

      border.print(
        titleFont,
        0,
        70,
        {
          text: 'CERTIFICADO TOLOL',
          alignmentX: Jimp.HORIZONTAL_ALIGN_CENTER
        },
        W,
        80
      );

      border.print(
        bodyFont,
        80,
        200,
        {
          text,
          alignmentX: Jimp.HORIZONTAL_ALIGN_CENTER,
          alignmentY: Jimp.VERTICAL_ALIGN_MIDDLE
        },
        W - 160,
        260
      );

      border.print(
        smallFont,
        0,
        H - 90,
        {
          text: 'Emitido por MelodyApi',
          alignmentX: Jimp.HORIZONTAL_ALIGN_CENTER
        },
        W,
        30
      );

      const out = await border.getBufferAsync(Jimp.MIME_PNG);
      res.writeHead(200, {
        'Content-Type': 'image/png',
        'Content-Length': out.length
      });
      res.end(out);
    } catch (error) {
      res.status(500).json({
        status: false,
        error: error.message
      });
    }
  });
};
