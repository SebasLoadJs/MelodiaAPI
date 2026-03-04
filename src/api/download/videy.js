async function videy(url) {
  try {
    let id = url.split("id=")[1]
    let typ = '.mp4'
    if (id.length === 9 && id[8] === '2') {
      typ = '.mov';
    }
    return `https://cdn.videy.co/${id + typ}`
  } catch (error) {
    console.error(`Error fetching the URL: ${error.message}`);
  }
}

module.exports = function (app) {
app.get('/download/videy', async (req, res) => {
       const { url } = req.query
        try {
            if (!url) {
              return res.status(400).json({ status: false, error: 'Parametro "url" es requerido.' });
            }

            const results = await videy(url);
            if (!results) {
              return res.status(500).json({ status: false, error: 'No se pudo extraer el ID de videy.' });
            }
            res.status(200).json({
              status: true,
              result: results
            });
        } catch (error) {
            res.status(500).json({ status: false, error: error.message });
        }
});
}
