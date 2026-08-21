'use strict'

const axios = require('axios')

const PROVIDERS = {
  groq: {
    key: 'GROQ_API_KEY',
    url: 'https://api.groq.com/openai/v1/chat/completions',
    modelEnv: 'GROQ_MODEL',
    model: 'llama-3.3-70b-versatile'
  },
  openai: {
    key: 'OPENAI_API_KEY',
    url: 'https://api.openai.com/v1/chat/completions',
    modelEnv: 'OPENAI_MODEL',
    model: 'gpt-4o-mini'
  },
  deepseek: {
    key: 'DEEPSEEK_API_KEY',
    url: 'https://api.deepseek.com/chat/completions',
    modelEnv: 'DEEPSEEK_MODEL',
    model: 'deepseek-chat'
  },
  qwen: {
    key: 'QWEN_API_KEY',
    url: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions',
    modelEnv: 'QWEN_MODEL',
    model: 'qwen-max'
  },
  venice: {
    key: 'VENICE_API_KEY',
    url: 'https://api.venice.ai/api/v1/chat/completions',
    modelEnv: 'VENICE_MODEL_ID',
    model: 'venice-uncensored'
  }
}

function serviceError(message, code, statusCode) {
  const error = new Error(message)
  error.code = code
  error.statusCode = statusCode
  return error
}

function createAiProvider(env = process.env, http = axios) {
  function configuredNames() {
    return Object.entries(PROVIDERS)
      .filter(([, config]) => String(env[config.key] || '').trim())
      .map(([name]) => name)
  }

  async function chat({ provider = 'auto', text, system = 'Responde en español, claro y conciso.', model } = {}) {
    const content = String(text || '').trim()
    if (!content) throw serviceError('Parametro "text" es requerido.', 'AI_TEXT_REQUIRED', 400)

    const requested = String(provider || 'auto').toLowerCase()
    const name = requested === 'auto' ? configuredNames()[0] : requested
    const config = PROVIDERS[name]
    if (!config || !String(env[config.key] || '').trim()) {
      throw serviceError(
        requested === 'auto'
          ? 'No hay proveedor de IA oficial configurado.'
          : `El proveedor ${requested} no esta configurado.`,
        'AI_PROVIDER_NOT_CONFIGURED',
        503
      )
    }

    const selectedModel = String(model || env[config.modelEnv] || config.model).trim()
    let response
    try {
      response = await http.post(config.url, {
        model: selectedModel,
        messages: [
          ...(system ? [{ role: 'system', content: String(system) }] : []),
          { role: 'user', content }
        ]
      }, {
        headers: {
          Authorization: `Bearer ${String(env[config.key]).trim()}`,
          Accept: 'application/json',
          'Content-Type': 'application/json'
        },
        timeout: 45_000,
        maxContentLength: 2 * 1024 * 1024
      })
    } catch (cause) {
      const status = Number(cause && cause.response && cause.response.status) || 0
      const error = serviceError(`Proveedor ${name} no disponible${status ? ` (HTTP ${status})` : ''}.`, 'AI_UPSTREAM_FAILED', 502)
      error.cause = cause
      throw error
    }

    const output = response && response.data && response.data.choices && response.data.choices[0] && response.data.choices[0].message
      ? String(response.data.choices[0].message.content || '').trim()
      : ''
    if (!output) throw serviceError(`El proveedor ${name} devolvio una respuesta vacía.`, 'AI_EMPTY_RESPONSE', 502)
    return { text: output, provider: name, model: selectedModel }
  }

  return { chat, configuredNames }
}

module.exports = { createAiProvider, PROVIDERS }
