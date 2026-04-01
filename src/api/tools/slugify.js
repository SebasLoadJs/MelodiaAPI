function slugify(value) {
  return String(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-');
}

module.exports = function (app) {
  app.get('/tools/slugify', async (req, res) => {
    const { text } = req.query;

    if (!text) {
      return res.status(400).json({
        status: false,
        code: 400,
        error: 'Parametro "text" es requerido.'
      })
    }
    return res.status(200).json({
      status: true,
      result: {
        input: String(text),
        slug: slugify(text)
      }
    });
  });
};
