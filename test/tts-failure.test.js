'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const http = require('node:http')
const express = require('express')
const axios = require('axios')
const registerTts = require('../src/api/tools/tts')

test('TTS returns a non-billable upstream error when every voice provider fails', async t => {
  const upstream = t.mock.method(axios, 'post', async () => {
    throw Object.assign(new Error('Isolated test provider unavailable'), { code: 'ECONNRESET' })
  })
  const app = express()
  registerTts(app)
  const server = http.createServer(app)
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  t.after(() => new Promise(resolve => server.close(resolve)))

  const result = await new Promise((resolve, reject) => {
    const request = http.get({
      host: '127.0.0.1', port: server.address().port,
      path: '/tools/text-to-speech?text=Hello', agent: false
    }, response => {
      let body = ''
      response.on('data', chunk => { body += chunk })
      response.once('error', reject)
      response.once('end', () => {
        try { resolve({ status: response.statusCode, body: JSON.parse(body) }) }
        catch (error) { reject(error) }
      })
    })
    request.once('error', reject)
    request.setTimeout(5000, () => request.destroy(new Error('Local TTS request timed out')))
  })

  assert.equal(upstream.mock.callCount(), 12)
  assert.equal(result.status, 502)
  assert.equal(result.body.status, false)
})
