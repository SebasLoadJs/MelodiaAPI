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
    const official = Object.entries(PROVIDERS)
      .filter(([, config]) => String(env[config.key] || '').trim())
      .map(([name]) => name)
    const publicNames = String(env.AI_PUBLIC_PROVIDERS || '').split(',').map(name => name.trim().toLowerCase())
    return [...official, ...new Set(publicNames.filter(name => name === 'vireonix'))]
  }

  async function chat({ provider = 'auto', text, system = 'Responde en español, claro y conciso.', model, signal } = {}) {
    signal?.throwIfAborted()
    const content = String(text || '').trim()
    if (!content) throw serviceError('Parametro "text" es requerido.', 'AI_TEXT_REQUIRED', 400)
    if (content.length > 8000 || String(system || '').length > 2000) {
      throw serviceError('La consulta es demasiado larga.', 'AI_TEXT_TOO_LONG', 400)
    }
    const requested = String(provider || 'auto').toLowerCase()
    const configured = configuredNames()
    const names = requested === 'auto' ? configured : configured.filter(name => name === requested)
    if (!names.length) {
      throw serviceError(
        requested === 'auto' ? 'No hay proveedor de IA configurado.' : `El proveedor ${requested} no esta configurado.`,
        'AI_PROVIDER_NOT_CONFIGURED', 503
      )
    }
    const timeout = Math.max(100, Math.min(45000, Number(env.AI_PROVIDER_TIMEOUT_MS) || 16000))
    let lastError
    for (const name of names) {
      signal?.throwIfAborted()
      const isPublic = name === 'vireonix'
      const config = isPublic
        ? { url: 'https://vireonix.ai/v1/chat/completions', model: 'auto' }
        : PROVIDERS[name]
      const selectedModel = isPublic ? 'auto' : String(model || env[config.modelEnv] || config.model).trim()
      try {
        const response = await http.post(config.url, {
          model: selectedModel,
          messages: [
            ...(system ? [{ role: 'system', content: String(system) }] : []),
            { role: 'user', content }
          ],
          ...(isPublic ? { stream: false, max_tokens: 1024 } : {})
        }, {
          headers: {
            ...(!isPublic ? { Authorization: `Bearer ${String(env[config.key]).trim()}` } : {}),
            Accept: 'application/json', 'Content-Type': 'application/json'
          },
          proxy: false, signal, timeout, maxContentLength: 512 * 1024
        })
        const value = response?.data?.choices?.[0]?.message?.content
        const output = typeof value === 'string' ? value.trim() : ''
        if (!output || output.length > 32000) throw serviceError(`El proveedor ${name} devolvio una respuesta vacía o inválida.`, 'AI_EMPTY_RESPONSE', 502)
        return { text: output, provider: name, model: selectedModel }
      } catch (cause) {
        if (signal?.aborted) throw signal.reason
        if (cause.code === 'AI_EMPTY_RESPONSE') lastError = cause
        else {
          const status = Number(cause?.response?.status) || 0
          lastError = serviceError(`Proveedor ${name} no disponible${status ? ` (HTTP ${status})` : ''}.`, 'AI_UPSTREAM_FAILED', 502)
        }
      }
    }
    throw lastError
  }

  return { chat, configuredNames }
}

module.exports = { createAiProvider, PROVIDERS }
