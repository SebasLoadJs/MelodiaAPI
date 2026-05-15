const axios = require('axios');

async function hotSeries() {
  const { data } = await axios.get('https://api.jikan.moe/v4/top/anime', {
    timeout: 15000,
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
      Accept: 'application/json'
    },
    params: {
      filter: 'airing',
      limit: 12
    }
  });

  return Array.isArray(data && data.data)
    ? data.data.map((item) => ({
        title: item && item.title ? item.title : null,
        animeName: item && (item.title_english || item.title_japanese || item.title) ? (item.title_english || item.title_japanese || item.title) : null,
        episode: item && typeof item.episodes === 'number' ? `Episodes ${item.episodes}` : null,
        subtitle: item && item.status ? item.status : null,
        image: item && item.images && item.images.jpg ? (item.images.jpg.large_image_url || item.images.jpg.image_url || null) : null,
        link: item && item.url ? item.url : null,
        upload: item && item.aired ? item.aired.from : null,
        score: item && typeof item.score === 'number' ? item.score : null,
        type: item && item.type ? item.type : null
      }))
    : [];
}

module.exports = function(app) {
  app.get('/anime/animedao/hot', async (req, res) => {
    try {
      const result = await hotSeries();
      res.status(200).json({ status: true, result });
    } catch (error) {
      console.error(error);
      res.status(502).json({ status: false, code: 502, error: 'Failed to fetch hot anime series' });
    }
  });
};
