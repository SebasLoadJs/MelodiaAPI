module.exports = function (app) {
  app.get('/tools/urlcodec', async (req, res) => {
    const { text = '', mode = 'encode' } = req.query;
    const value = String(text);
    const normalized = String(mode).toLowerCase();

    try {
      const result = normalized === 'decode' ? decodeURIComponent(value) : encodeURIComponent(value);
      return res.status(200).json({
        status: true,
        result: { mode: normalized, input: value, output: result }
      });
    } catch (error) {
      return res.status(400).json({
        status: false,
        error: 'Texto invalido para decodeURIComponent.'
      });
    }
  });
};
