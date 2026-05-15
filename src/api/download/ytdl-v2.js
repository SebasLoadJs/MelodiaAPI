const axios = require('axios')
const fetch = require('node-fetch')
const { spawn } = require('child_process')
const { getDirectAudioUrl, getDirectVideoUrl, getInfo } = require('../../lib/ytdlp')
const { buildSelfApiUrl } = require('../../lib/apiUrlAuth')
const { setAttachmentHeaders } = require('../../lib/downloadResponse')

function apiError(res, err, opts = {}) {
	if (typeof sendApiError === 'function') return sendApiError(res, err, opts)
	const status = Number(opts && opts.status) || 500
	const msg = err && err.message ? String(err.message) : 'Internal Error'
	return res.status(status).json({ status: false, code: status, error: msg })
}

function isAllowedMediaHost(hostname) {
	const h = String(hostname || '').toLowerCase()
	return (
		h.endsWith('.googlevideo.com') ||
		h === 'googlevideo.com' ||
		h.endsWith('.ymcdn.org') ||
		h === 'ymcdn.org'
	)
}

async function streamUpstream(req, res, directUrl) {
	let u
	try {
		u = new URL(String(directUrl))
	} catch {
		return apiError(res, new Error('Bad upstream URL'), { status: 502, upstream: true })
	}
	if (!isAllowedMediaHost(u.hostname)) {
		return apiError(res, new Error('Upstream host not allowed'), { status: 502, upstream: true })
	}
	const range = req.headers.range
	let upstream
	try {
		upstream = await axios({
			method: 'GET',
			url: u.toString(),
			headers: {
				'User-Agent':
					'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
				Accept: '*/*',
				...(range ? { Range: range } : {})
			},
			responseType: 'stream',
			timeout: 20000,
			maxRedirects: 5,
			validateStatus: (s) => s >= 200 && s < 400
		})
	} catch (e) {
		const status = e && e.response ? e.response.status : 502
		const code = status === 404 ? 404 : 502
		return apiError(res, e, { status: code, upstream: true, fallback: 'Upstream error' })
	}

	const h = upstream.headers || {}
	if (h['content-type']) res.setHeader('Content-Type', h['content-type'])
	if (h['content-length']) res.setHeader('Content-Length', h['content-length'])
	if (h['accept-ranges']) res.setHeader('Accept-Ranges', h['accept-ranges'])
	if (h['content-range']) res.setHeader('Content-Range', h['content-range'])
	if (h['etag']) res.setHeader('ETag', h['etag'])
	if (h['last-modified']) res.setHeader('Last-Modified', h['last-modified'])
	res.setHeader('Cache-Control', 'no-store')
	setAttachmentHeaders(req, res, {
		fallbackBase: 'media',
		fallbackExt: String(req.query.type || '').toLowerCase() === 'mp4' ? 'mp4' : 'm4a',
		contentType: h['content-type']
	})

	res.status(upstream.status || (range ? 206 : 200))

	upstream.data.on('error', () => {
		try { res.destroy() } catch { }
	})
	req.on('close', () => {
		try { upstream.data.destroy() } catch { }
	})

	return upstream.data.pipe(res)
}

async function transcodeToMp3(req, res, directUrl) {
	let u
	try {
		u = new URL(String(directUrl))
	} catch {
		return apiError(res, new Error('Bad upstream URL'), { status: 502, upstream: true })
	}

	if (!isAllowedMediaHost(u.hostname)) {
		return apiError(res, new Error('Upstream host not allowed'), { status: 502, upstream: true })
	}

	let upstream
	try {
		upstream = await axios({
			method: 'GET',
			url: u.toString(),
			headers: {
				'User-Agent':
					'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
				Accept: '*/*'
			},
			responseType: 'stream',
			timeout: 20000,
			maxRedirects: 5,
			validateStatus: (s) => s >= 200 && s < 400
		})
	} catch (e) {
		const status = e && e.response ? e.response.status : 502
		const code = status === 404 ? 404 : 502
		return apiError(res, e, { status: code, upstream: true, fallback: 'Upstream error' })
	}

	res.status(200)
	res.setHeader('Content-Type', 'audio/mpeg')
	res.setHeader('Cache-Control', 'no-store')
	setAttachmentHeaders(req, res, {
		fallbackBase: 'media',
		fallbackExt: 'mp3',
		contentType: 'audio/mpeg'
	})

	const ff = spawn('ffmpeg', [
		'-hide_banner',
		'-loglevel',
		'error',
		'-i',
		'pipe:0',
		'-vn',
		'-ac',
		'2',
		'-ar',
		'44100',
		'-b:a',
		'128k',
		'-f',
		'mp3',
		'pipe:1'
	])

	const cleanup = () => {
		try { upstream.data.destroy() } catch { }
		try { ff.stdin.destroy() } catch { }
		try { ff.stdout.destroy() } catch { }
		try { ff.kill('SIGKILL') } catch { }
		try { res.destroy() } catch { }
	}

	ff.on('error', cleanup)
	ff.stdin.on('error', cleanup)
	ff.stdout.on('error', cleanup)
	upstream.data.on('error', cleanup)
	req.on('close', cleanup)

	upstream.data.pipe(ff.stdin)
	ff.stdout.pipe(res)
}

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
  if (!id) throw new Error('No se pudo obtener el ID del video de YouTube.')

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
            const raw = String(req.query.raw || '') === '1'
            const type = String(req.query.type || '').toLowerCase()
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

			if (raw) {
				const direct = type === 'mp4' ? mp4Url : mp3Url
				if (!direct) return apiError(res, new Error('No direct url'), { status: 502, upstream: true })
				// Video: pipe raw stream. Audio: transcode to MP3 for WhatsApp compatibility.
				if (type === 'mp4') return streamUpstream(req, res, direct)
				return transcodeToMp3(req, res, direct)
			}

			const mp3DownloadUrl = buildSelfApiUrl(req, '/download/ytdl-v2', {
				url,
				type: 'mp3',
				raw: 1,
				download: 1,
				filename: info.title || null
			})
			const mp4DownloadUrl = buildSelfApiUrl(req, '/download/ytdl-v2', {
				url,
				type: 'mp4',
				raw: 1,
				download: 1,
				filename: info.title || null
			})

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
					mp3: mp3DownloadUrl,
					mp4: mp4DownloadUrl
	                  }
                }
			});
        } catch (error) {
			return apiError(res, error, { upstream: true, fallback: 'Upstream error' })
        }
});
}
