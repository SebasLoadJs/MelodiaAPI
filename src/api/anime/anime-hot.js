const axios = require('axios');
const cheerio = require('cheerio');

async function hotSeries() {
  const url = 'https://animedao.lv/';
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
  return $('article.bs').map((_, el) => ({
    title: $(el).find('h2').text().trim(),
    animeName: $(el).find('.tt').contents().first().text().trim(),
    episode: $(el).find('.epx').text().trim(),
    subtitle: $(el).find('.sb').text().trim(),
    image: $(el).find('img').attr('src'),
    link: $(el).find('a').attr('href'),
    upload: $(el).find('.timeago').text().trim()
  })).get();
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
