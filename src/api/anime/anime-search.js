const { searchAnime } = require('../../lib/animeSearchProvider')

module.exports = function(app) {
  app.get('/anime/animedao/search', async (req, res) => {
    try {
      const { query } = req.query;
      if (!query) {
        return res.status(400).json({ status: false, error: 'Query is required' });
      }

      const result = await searchAnime(query, { signal: req.abortSignal });
      res.status(200).json({ status: true, result });
    } catch (error) {
      console.error(error);
      res.status(502).json({ status: false, code: 502, error: 'Failed to search anime' });
    }
  });
};
