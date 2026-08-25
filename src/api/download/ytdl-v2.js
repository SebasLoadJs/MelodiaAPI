const axios = require('axios')
const { spawn } = require('child_process')
const { setTimeout: delay } = require('node:timers/promises')
const { getDirectAudioUrl, getDirectVideoUrl, getInfo } = require('../../lib/ytdlp')
const { buildSelfApiUrl } = require('../../lib/apiUrlAuth')
const { setAttachmentHeaders } = require('../../lib/downloadResponse')
const { assertYouTubeUrl } = require('../../lib/youtubeUrl')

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

// Streaming con bypass del throttle de googlevideo (Range: bytes=0-): lib compartida.
const { streamUpstream, streamTranscodeToMp3 } = require('../../lib/upstream')


async function transcodeToMp3(req, res, directUrl) {
		return streamTranscodeToMp3(req, res, directUrl, { bitrate: '128k' })
}

function throwIfAborted(signal) {
  if (!signal || !signal.aborted) return
  if (typeof signal.throwIfAborted === 'function') signal.throwIfAborted()
  throw signal.reason instanceof Error ? signal.reason : new Error('Request aborted')
}

function requestClosed(req, res) {
  return !!(
    (req && req.abortSignal && req.abortSignal.aborted) ||
    (res && (res.writableEnded || res.destroyed))
  )
}

async function allAbortOnError(tasks, signal) {
  throwIfAborted(signal)
  const controller = new AbortController()
  const onAbort = () => controller.abort(signal.reason)
  if (signal) signal.addEventListener('abort', onAbort, { once: true })

  try {
    return await Promise.all(tasks.map((task) => task(controller.signal)))
  } catch (error) {
    if (!controller.signal.aborted) controller.abort(error)
    throw error
  } finally {
    if (signal) signal.removeEventListener('abort', onAbort)
  }
}

async function resolveRedirectOnce(url, signal) {
  throwIfAborted(signal)
  try {
    const res = await axios.get(url, {
      maxRedirects: 0,
      timeout: 12000,
      signal,
      responseType: 'stream',
      validateStatus: (s) => s >= 200 && s < 400
    })
    const loc = res && res.headers ? (res.headers.location || res.headers.Location) : null
    if (res && res.data && typeof res.data.destroy === 'function') res.data.destroy()
    return loc || url
  } catch (error) {
    throwIfAborted(signal)
    return url
  }
}

async function convertYmcnd(youtubeUrl, format, signal) {
  throwIfAborted(signal)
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

  const timeout = 12_000
  const initial = await axios.get(`https://d.ymcdn.org/api/v1/init?p=y&23=1llum1n471&_=${Math.random()}`, { headers, timeout, signal })
  const init = initial.data
  const id = youtubeUrl.match(/(?:youtu\.be\/|youtube\.com\/(?:.*v=|.*\/|.*embed\/|shorts\/))([^&?/]+)/)?.[1]
  if (!id) throw new Error('No se pudo obtener el ID del video de YouTube.')

  const convertURL = `${init.convertURL}&v=${id}&f=${format}&_=${Math.random()}`
  const converts = await axios.get(convertURL, { headers, timeout, signal })
  const convert = converts.data
  if (!convert || !convert.progressURL) throw new Error('El proveedor no inicio la conversion.')

  let info = {}
  for (let i = 0; i < 12; i++) {
    throwIfAborted(signal)
    const j = await axios.get(convert.progressURL, { headers, timeout, signal })
    info = j.data
    if (info.progress === 3) break
    await delay(500, undefined, { signal })
  }
  if (info.progress !== 3) throw new Error('El proveedor no completo la conversion a tiempo.')

  return {
    id,
    title: info.title || null,
    url: convert.downloadURL ? await resolveRedirectOnce(convert.downloadURL, signal) : null
  }
}

module.exports = function (app) {
	app.get('/download/ytdl-v2', async (req, res) => {
	       const { url } = req.query
	        try {
			const signal = req.abortSignal
			throwIfAborted(signal)
			assertYouTubeUrl(url)
	            let mp3Url = null
            let mp4Url = null
            let info = {}
            const raw = String(req.query.raw || '') === '1'
            const type = String(req.query.type || '').toLowerCase()

			if (raw) {
				const format = type === 'mp4' ? 'mp4' : 'mp3'
				let direct = null
					try {
						direct = format === 'mp4'
							? await getDirectVideoUrl(url, { signal })
							: await getDirectAudioUrl(url, { signal })
					} catch (error) {
						throwIfAborted(signal)
						const converted = await convertYmcnd(url, format, signal)
						direct = converted.url
					}
					throwIfAborted(signal)
				if (!direct) return apiError(res, new Error('No direct url'), { status: 502, upstream: true })
				if (format === 'mp4') return streamUpstream(req, res, direct)
				return transcodeToMp3(req, res, direct)
			}

            try {
	              const [mp3Direct, mp4Direct, metadata] = await allAbortOnError([
	                (primarySignal) => getDirectAudioUrl(url, { signal: primarySignal }),
	                (primarySignal) => getDirectVideoUrl(url, { signal: primarySignal }),
	                (primarySignal) => getInfo(url, { signal: primarySignal }).catch(() => {
	                  throwIfAborted(primarySignal)
	                  return {}
	                })
	              ], signal)
	              throwIfAborted(signal)
              mp3Url = mp3Direct
              mp4Url = mp4Direct
              info = metadata
	            } catch (error) {
	              throwIfAborted(signal)
	              const [mp3, mp4] = await allAbortOnError([
	                (conversionSignal) => convertYmcnd(url, 'mp3', conversionSignal),
	                (conversionSignal) => convertYmcnd(url, 'mp4', conversionSignal)
	              ], signal)
              mp3Url = mp3.url
              mp4Url = mp4.url
              info = { title: mp3.title || mp4.title || null, id: mp3.id || mp4.id || null }
            }

				throwIfAborted(signal)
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
			if (requestClosed(req, res)) return
				return apiError(res, error, { upstream: true, fallback: 'Upstream error' })
        }
});
}
