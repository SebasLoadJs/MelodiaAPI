const axios = require('axios');

async function getLatestAnime() {
  const { data } = await axios.get('https://api.jikan.moe/v4/watch/episodes', {
    timeout: 15000,
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
      Accept: 'application/json'
    },
    params: {
      page: 1
    }
  });

  return Array.isArray(data && data.data)
    ? data.data.map((item) => ({
        title: item && item.entry ? item.entry.title : null,
        link: item && Array.isArray(item.episodes) && item.episodes[0] && item.episodes[0].url
          ? item.episodes[0].url
          : (item && item.entry ? item.entry.url : null),
        image: item && item.entry && item.entry.images && item.entry.images.jpg
          ? (item.entry.images.jpg.large_image_url || item.entry.images.jpg.image_url || null)
          : null,
        status: item && Array.isArray(item.episodes) && item.episodes[0] && item.episodes[0].title
          ? item.episodes[0].title
          : null,
        sub: item && item.entry ? item.entry.url : null,
        episode: item && Array.isArray(item.episodes) && item.episodes[0] && typeof item.episodes[0].mal_id === 'number'
          ? item.episodes[0].mal_id
          : null,
        regionLocked: !!(item && item.region_locked)
      }))
    : [];
}

module.exports = function(app) {
  app.get('/anime/animedao/latest', async (req, res) => {
    try {
      const animeList = await getLatestAnime();
      res.status(200).json({ status: true, result: animeList });
    } catch (error) {
      console.error(error);
      res.status(502).json({ status: false, code: 502, error: 'Failed to fetch anime list' });
    }
  });
};
