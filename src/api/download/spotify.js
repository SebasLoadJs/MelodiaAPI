const fetch = require("node-fetch")
const yts = require('yt-search');
const { getDirectUrl, getInfo } = require('../../lib/ytdlp');

module.exports = function (app) {
app.get('/download/spotify', async (req, res) => {
       const { url } = req.query
        try {
            if (!url) {
              return res.status(400).json({ status: false, error: 'Parametro "url" es requerido.' });
            }

            const resp = await fetch('https://spotifydown.app/api/download?link=' + encodeURIComponent(url), {
              headers: { Referer: 'https://spotifydown.app/' }
            });

            const links = await resp.json();
            const link = links && links.data && links.data.link;
            if (!link) throw new Error('SpotifyDown no devolvio link de descarga.');

            res.status(200).json({
              status: true,
              result: link
            });
        } catch (error) {
            res.status(500).json({ status: false, error: error.message });
        }
});

app.get('/download/playspotify', async (req, res) => {
       const { q } = req.query
        try {
            if (!q) {
              return res.status(400).json({ status: false, error: 'Parametro "q" es requerido.' });
            }

            const isSpotifyLink = /^https?:\/\//i.test(q) && /spotify\.com\//i.test(q);
            if (isSpotifyLink) {
              const metaResp = await fetch('https://spotifydown.app/api/metadata?link=' + encodeURIComponent(q), { method: 'POST' });
              const meta = await metaResp.json();
              const linkForDl = meta && meta.data && (meta.data.link || (meta.data.tracks && meta.data.tracks[0] && meta.data.tracks[0].link));
              if (!linkForDl) throw new Error('SpotifyDown no devolvio metadata valida.');

              const dlResp = await fetch('https://spotifydown.app/api/download?link=' + encodeURIComponent(linkForDl), {
                headers: { Referer: 'https://spotifydown.app/' }
              });
              const dl = await dlResp.json();
              if (!dl || !dl.data) throw new Error('SpotifyDown no devolvio descarga valida.');

              return res.status(200).json({
                status: true,
                result: {
                  metadata: meta.data || null,
                  download: dl.data
                }
              });
            }

            // If it's not a Spotify URL, behave like "play": search YouTube and return a direct audio URL.
            const search = await yts(q);
            const first = (search && search.videos && search.videos[0]) || null;
            if (!first || !first.url) throw new Error('No se encontro resultado en YouTube para la busqueda.');

            const info = await getInfo(first.url);
            const direct = await getDirectUrl(first.url, 'bestaudio[ext=m4a]/bestaudio/best');
            return res.status(200).json({
              status: true,
              result: {
                title: info.title || first.title || null,
                thumbnail: info.thumbnail || first.thumbnail || null,
                url: direct,
                source: 'youtube'
              }
            });
        } catch (error) {
            res.status(500).json({ status: false, error: error.message });
        }
});
}
