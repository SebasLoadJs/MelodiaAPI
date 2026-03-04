const api = require("@fongsidev/scraper")

function withTimeout(promise, ms = 10000) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), ms))
  ]);
}

module.exports = function (app) {
app.get('/download/facebook', async (req, res) => {
       const { url } = req.query
        if (!url) {
          return res.status(400).json({
            status: false,
            code: 400,
            error: 'Parametro "url" es requerido.'
          });
        }
        try {
            const results = await withTimeout(api.Facebook(url), 10000);
            res.status(200).json({
                status: true,
                result: results.data
            });
        } catch (error) {
            res.status(502).json({
                status: false,
                code: 502,
                error: error.message
            });
        }
});
}
