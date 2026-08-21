'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { createAiProvider } = require('../src/lib/aiProvider')

test('selects the requested configured provider and normalizes its response', async () => {
  const calls = []
  const http = { post: async (url, body, options) => {
    calls.push({ url, body, options })
    return { data: { choices: [{ message: { content: ' respuesta ' } }] } }
  } }
  const ai = createAiProvider({ DEEPSEEK_API_KEY: 'secret' }, http)
  const result = await ai.chat({ provider: 'deepseek', text: 'hola', system: 'español' })
  assert.equal(result.text, 'respuesta')
  assert.equal(result.provider, 'deepseek')
  assert.match(calls[0].url, /deepseek\.com/)
  assert.equal(calls[0].options.headers.Authorization, 'Bearer secret')
})

test('auto uses the first configured provider', async () => {
  const http = { post: async () => ({ data: { choices: [{ message: { content: 'ok' } }] } }) }
  const ai = createAiProvider({ GROQ_API_KEY: 'groq-secret', OPENAI_API_KEY: 'openai-secret' }, http)
  const result = await ai.chat({ text: 'hola' })
  assert.equal(result.provider, 'groq')
})

test('returns an explicit capacity error when no official provider is configured', async () => {
  const ai = createAiProvider({}, { post: async () => { throw new Error('must not run') } })
  await assert.rejects(
    ai.chat({ text: 'hola' }),
    error => error.code === 'AI_PROVIDER_NOT_CONFIGURED' && error.statusCode === 503
  )
})

test('rejects empty provider responses as upstream failures', async () => {
  const http = { post: async () => ({ data: { choices: [] } }) }
  const ai = createAiProvider({ VENICE_API_KEY: 'secret' }, http)
  await assert.rejects(ai.chat({ provider: 'venice', text: 'hola' }), /respuesta vacía/)
})
