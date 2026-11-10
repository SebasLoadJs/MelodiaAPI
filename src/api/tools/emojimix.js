const { Jimp } = require('jimp');

function emojiToTwemojiCode(emoji) {
  return [...emoji]
    .map((ch) => ch.codePointAt(0).toString(16))
    .join('-');
}

module.exports = function (app) {
  app.get('/tools/emojimix', async (req, res) => {
    try {
      const emoji1 = String(req.query.emoji1 || '').trim();
      const emoji2 = String(req.query.emoji2 || '').trim();
      if (!emoji1 || !emoji2) {
        return res.status(400).json({
          status: false,
          error: 'Parametros "emoji1" y "emoji2" son requeridos.'
        });
      }

      // No apikey: compose 2 Twemoji PNGs locally.
      const code1 = emojiToTwemojiCode(emoji1);
      const code2 = emojiToTwemojiCode(emoji2);
      const url1 = `https://raw.githubusercontent.com/twitter/twemoji/master/assets/72x72/${code1}.png`;
      const url2 = `https://raw.githubusercontent.com/twitter/twemoji/master/assets/72x72/${code2}.png`;

      const [buf1, buf2] = await Promise.all([getBuffer(url1), getBuffer(url2)]);
      const [img1, img2] = await Promise.all([Jimp.read(buf1), Jimp.read(buf2)]);

      const size = 256;
      img1.resize({ w: size, h: size });
      img2.resize({ w: size, h: size });

      const canvas = new Jimp({ width: size * 2, height: size, color: 0x00000000 });
      canvas.composite(img1, 0, 0);
      canvas.composite(img2, size, 0);

      const out = await canvas.getBuffer('image/png');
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
