const axios = require('axios');

async function searchAnime(query) {
  const { data } = await axios.get('https://api.jikan.moe/v4/anime', {
    timeout: 15000,
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
      Accept: 'application/json'
    },
    params: {
      q: query,
      limit: 12
    }
  });

  return Array.isArray(data && data.data)
    ? data.data.map((item) => ({
        title: item && item.title ? item.title : null,
        link: item && item.url ? item.url : null,
        image: item && item.images && item.images.jpg ? (item.images.jpg.large_image_url || item.images.jpg.image_url || null) : null,
        status: item && item.status ? item.status : null,
        type: item && item.type ? item.type : null,
        synopsis: item && item.synopsis ? item.synopsis : null,
        score: item && typeof item.score === 'number' ? item.score : null
      }))
    : [];
}

module.exports = function(app) {
  app.get('/anime/animedao/search', async (req, res) => {
    try {
      const { query } = req.query;
      if (!query) {
        return res.status(400).json({ status: false, error: 'Query is required' });
      }

      const result = await searchAnime(query);
      res.status(200).json({ status: true, result });
    } catch (error) {
      console.error(error);
      res.status(502).json({ status: false, code: 502, error: 'Failed to search anime' });
    }
  });
};
