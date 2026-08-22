'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const {
  normalizeMediafireUrl,
  parseMediafirePage,
  normalizeWikipedia,
  normalizePokemon,
  normalizeTenor,
  normalizeGifResults
} = require('../src/lib/contentProviders')

test('MediaFire only accepts public HTTPS links and extracts download metadata', () => {
  assert.equal(normalizeMediafireUrl('http://mediafire.com/file/a'), null)
  assert.equal(normalizeMediafireUrl('https://evil.example/file/a'), null)
  assert.equal(normalizeMediafireUrl('https://www.mediafire.com/file/a'), 'https://www.mediafire.com/file/a')
  const result = parseMediafirePage('<a id="downloadButton" href="https://download1.mediafire.com/a/demo.zip">Download (12 MB)</a><div class="filename">demo.zip</div>')
  assert.deepEqual(result, {
    filename: 'demo.zip', size: '12 MB', mime: 'application/zip', extension: 'zip',
    link: 'https://download1.mediafire.com/a/demo.zip'
  })
  assert.throws(() => parseMediafirePage('<a id="downloadButton" href="https://evilmediafire.com/payload">Download</a>'), /no entregó/)
})

test('generic GIF results normalize the current upstream format', () => {
  assert.deepEqual(normalizeGifResults([{ id: 'a', title: 'saludo', mp4: 'https://cdn/a.mp4', gif: 'https://cdn/a.gif' }]), [
    { id: 'a', title: 'saludo', mp4: 'https://cdn/a.mp4', gif: 'https://cdn/a.gif' }
  ])
})

test('Wikipedia response is reduced to the stable bot contract', () => {
  assert.deepEqual(normalizeWikipedia({ title: 'Luna', extract: 'Satélite natural.', content_urls: { desktop: { page: 'https://es.wikipedia.org/wiki/Luna' } }, thumbnail: { source: 'https://img/luna.jpg' } }), {
    title: 'Luna', extract: 'Satélite natural.', url: 'https://es.wikipedia.org/wiki/Luna', thumbnail: 'https://img/luna.jpg'
  })
})

test('Pokemon and Tenor providers expose only fields consumed by clients', () => {
  const pokemon = normalizePokemon({ id: 25, name: 'pikachu', height: 4, weight: 60, types: [{ type: { name: 'electric' } }], abilities: [{ ability: { name: 'static' } }], sprites: { front_default: 'https://img/p.png' } }, { flavor_text_entries: [{ language: { name: 'es' }, flavor_text: 'Ratón\neléctrico' }] })
  assert.equal(pokemon.description, 'Ratón eléctrico')
  assert.equal(pokemon.heightMeters, 0.4)
  assert.deepEqual(normalizeTenor({ results: [{ id: '1', title: 'hola', media_formats: { mp4: { url: 'https://media/a.mp4' }, gif: { url: 'https://media/a.gif' } } }] }), [{ id: '1', title: 'hola', mp4: 'https://media/a.mp4', gif: 'https://media/a.gif' }])
})
