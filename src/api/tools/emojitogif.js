function emojiToTwemojiCode(emoji) {
  return [...emoji]
    .map((ch) => ch.codePointAt(0).toString(16))
    .join('-');
}

module.exports = function (app) {
  app.get('/tools/emojitogif', async (req, res) => {
    try {
      const emoji = String(req.query.emoji || '').trim();
      if (!emoji) {
        return res.status(400).json({
          status: false,
          error: 'Parametro "emoji" es requerido.'
        });
      }

      // No apikey: use Twemoji PNG assets.
      const code = emojiToTwemojiCode(emoji);
      const url = `https://raw.githubusercontent.com/twitter/twemoji/master/assets/72x72/${code}.png`;
      const image = await getBuffer(url);

      res.writeHead(200, {
        'Content-Type': 'image/png',
        'Content-Length': image.length
      });
      res.end(image);
    } catch (error) {
      res.status(500).json({
        status: false,
        error: error.message
      });
    }
  });
};
