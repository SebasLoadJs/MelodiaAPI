const axios = require('axios');
const cheerio = require('cheerio');

async function getLatestAnime() {
  const url = 'https://animedao.lv/series/?status=&type=&order=update';
  const { data } = await axios.get(url, {
    timeout: 15000,
    maxRedirects: 5,
    validateStatus: (s) => s >= 200 && s < 400,
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
    }
  });
  const $ = cheerio.load(data);

  return $('.listupd article.bs').map((_, el) => {
    const a = $(el).find('a');
    return {
      title: a.attr('title') || $(el).find('h2').text(),
      link: a.attr('href'),
      image: $(el).find('img').attr('src'),
      status: $(el).find('.epx').text(),
      sub: $(el).find('.sb').text()
    };
  }).get();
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
