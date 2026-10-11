const { Jimp, loadFont, HorizontalAlign, VerticalAlign } = require('jimp');
const { SANS_64_BLACK, SANS_32_BLACK, SANS_16_BLACK } = require('jimp/fonts');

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

      const border = new Jimp({ width: W, height: H, color: 0x111111ff });
      const inner = new Jimp({ width: W - 60, height: H - 60, color: 0xffffffff });
      border.composite(inner, 30, 30);

      const titleFont = await loadFont(SANS_64_BLACK);
      const bodyFont = await loadFont(SANS_32_BLACK);
      const smallFont = await loadFont(SANS_16_BLACK);

      border.print({ font: titleFont, x: 0, y: 70, text: { text: 'CERTIFICADO TOLOL', alignmentX: HorizontalAlign.CENTER }, maxWidth: W, maxHeight: 80 });
      border.print({ font: bodyFont, x: 80, y: 200, text: { text, alignmentX: HorizontalAlign.CENTER, alignmentY: VerticalAlign.MIDDLE }, maxWidth: W - 160, maxHeight: 260 });
      border.print({ font: smallFont, x: 0, y: H - 90, text: { text: 'Emitido por MelodyApi', alignmentX: HorizontalAlign.CENTER }, maxWidth: W, maxHeight: 30 });

      const out = await border.getBuffer('image/png');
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
