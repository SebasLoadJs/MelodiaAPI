'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { parseDuckDuckGo, parseBing, searchWeb } = require('../src/lib/webSearch')

test('parseDuckDuckGo normalizes redirect links', () => {
  const html = '<div class="result"><a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fa">Example</a><div class="result__snippet">A useful result</div></div>'
  assert.deepEqual(parseDuckDuckGo(html), [{ title: 'Example', description: 'A useful result', url: 'https://example.com/a' }])
})

test('parseBing extracts standard results', () => {
  const html = '<ol id="b_results"><li class="b_algo"><h2><a href="https://example.org">Result</a></h2><div class="b_caption"><p>Description</p></div></li></ol>'
  assert.deepEqual(parseBing(html), [{ title: 'Result', description: 'Description', url: 'https://example.org/' }])
})

test('searchWeb falls back when first provider fails', async () => {
  const result = await searchWeb('test', { providers: [async () => { throw new Error('down') }, async () => [{ title: 'ok', description: '', url: 'https://example.net' }]] })
  assert.equal(result[0].title, 'ok')
})
