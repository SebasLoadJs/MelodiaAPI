'use strict'
const { createMetadataService, queryText, integer, mbid, normalizeAnime, normalizeCharacter } = require('../../lib/metadataProviders')
const service = createMetadataService()
module.exports = function registerMetadata(app, client = service) {
  const handle = work => async (req, res) => {
    try {
      const result = await work(req.query, req.abortSignal)
      return res.json({ status: true, result })
    } catch (error) {
      const code = [400, 404, 429, 502, 503].includes(error.statusCode) ? error.statusCode : 502
      if (code === 429) res.setHeader('Retry-After', '2')
      return res.status(code).json({ status: false, code, error: code === 502 ? 'Proveedor no disponible' : error.message })
    }
  }
  app.get('/search/music-recordings', handle((q, s) => client.musicSearch('recording', queryText(q.q), integer(q.limit, 10, 25), s)))
  app.get('/search/music-artists', handle((q, s) => client.musicSearch('artist', queryText(q.q), integer(q.limit, 10, 25), s)))
  app.get('/search/music-albums', handle((q, s) => client.musicSearch('release-group', queryText(q.q), integer(q.limit, 10, 25), s)))
  app.get('/search/music-track', handle((q, s) => client.musicTrack(mbid(q.id), s)))
  app.get('/search/music-artist', handle((q, s) => client.musicLookup('artist', mbid(q.id), s)))
  app.get('/search/music-album', handle((q, s) => client.musicLookup('release-group', mbid(q.id), s)))
  app.get('/search/music-isrc', handle((q, s) => {
    const code = queryText(q.isrc, 20).toUpperCase().replace(/-/g, '')
    if (!/^[A-Z]{2}[A-Z0-9]{3}[0-9]{7}$/.test(code)) throw Object.assign(new Error('ISRC inválido'), { statusCode: 400 })
    return client.musicIsrc(code, s)
  }))
  app.get('/anime/metadata', handle((q, s) => client.jikan('/anime/' + integer(q.id, undefined, 999999999), {}, normalizeAnime, s)))
  app.get('/anime/characters-search', handle((q, s) => client.jikan('/characters', { q: queryText(q.q), limit: integer(q.limit, 10, 25) }, normalizeCharacter, s)))
  app.get('/anime/character', handle((q, s) => client.jikan('/characters/' + integer(q.id, undefined, 999999999), {}, normalizeCharacter, s)))
  app.get('/anime/season', handle((q, s) => client.jikan('/seasons/now', { sfw: true, limit: integer(q.limit, 10, 25) }, normalizeAnime, s)))
  app.get('/anime/top', handle((q, s) => client.jikan('/top/anime', { sfw: true, limit: integer(q.limit, 10, 25) }, normalizeAnime, s)))
}
