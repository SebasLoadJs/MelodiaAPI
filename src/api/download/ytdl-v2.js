const axios = require('axios')
const fetch = require('node-fetch')
const { getDirectAudioUrl, getDirectVideoUrl, getInfo } = require('../../lib/ytdlp')

async function resolveRedirectOnce(url) {
  try {
    const res = await axios.get(url, {
      maxRedirects: 0,
      timeout: 12000,
      validateStatus: (s) => s >= 200 && s < 400
    })
    const loc = res && res.headers ? (res.headers.location || res.headers.Location) : null
    return loc || url
  } catch {
    return url
  }
}

async function convertYmcnd(youtubeUrl, format) {
  const headers = {
    accept: '*/*',
    'accept-language': 'id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7',
    'sec-ch-ua': '"Not A(Brand";v="8", "Chromium";v="132"',
    'sec-ch-ua-mobile': '?1',
    'sec-ch-ua-platform': '"Android"',
    'sec-fetch-dest': 'empty',
    'sec-fetch-mode': 'cors',
    'sec-fetch-site': 'cross-site',
    Referer: 'https://id.ytmp3.mobi/',
    'Referrer-Policy': 'strict-origin-when-cross-origin'
  }

  const initial = await fetch(`https://d.ymcdn.org/api/v1/init?p=y&23=1llum1n471&_=${Math.random()}`, { headers })
  const init = await initial.json()
  const id = youtubeUrl.match(/(?:youtu\.be\/|youtube\.com\/(?:.*v=|.*\/|.*embed\/|shorts\/))([^&?/]+)/)?.[1]
  if (!id) throw new Error('Gagal mengambil ID video.')

  const convertURL = `${init.convertURL}&v=${id}&f=${format}&_=${Math.random()}`
  const converts = await fetch(convertURL, { headers })
  const convert = await converts.json()

  let info = {}
  for (let i = 0; i < 5; i++) {
    const j = await fetch(convert.progressURL, { headers })
    info = await j.json()
    if (info.progress === 3) break
  }

  return {
    id,
    title: info.title || null,
    url: convert.downloadURL ? await resolveRedirectOnce(convert.downloadURL) : null
  }
}

module.exports = function (app) {
app.get('/download/ytdl-v2', async (req, res) => {
       const { url } = req.query
        try {
            let mp3Url = null
            let mp4Url = null
            let info = {}
            const base = `${req.protocol}://${req.get('host')}`
            try {
              const [mp3Direct, mp4Direct] = await Promise.all([
                getDirectAudioUrl(url),
                getDirectVideoUrl(url)
              ])
              mp3Url = mp3Direct
              mp4Url = mp4Direct
              try {
                info = await getInfo(url)
              } catch {
                info = {}
              }

              // Return direct URLs
              mp3Url = mp3Direct
              mp4Url = mp4Direct
            } catch (_) {
              const [mp3, mp4] = await Promise.all([
                convertYmcnd(url, 'mp3'),
                convertYmcnd(url, 'mp4')
              ])
              mp3Url = mp3.url
              mp4Url = mp4.url
              info = { title: mp3.title || mp4.title || null, id: mp3.id || mp4.id || null }
            }
            res.status(200).json({
                status: true,
                result: {
                  metadata: {
                    title: info.title || null,
                    id: info.id || info.display_id || null,
                    uploader: info.uploader || null,
                    duration: typeof info.duration === 'number' ? info.duration : null
                  },
                  download: {
                    mp3: mp3Url,
                    mp4: mp4Url
                  }
                }
            });
        } catch (error) {
            res.status(500).json({ status: false, error: error.message });
        }
});
}
