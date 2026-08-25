// Cliente compartido de IA pública SIN clave (API pública de Venice.ai — outerface).
// Probado funcionando desde el VPS. Lo usan /ai/deepseek y de fallback /ai/openai y /ai/qwen-max
// cuando no hay clave del proveedor real configurada.
const axios = require('axios');

const PUBLIC_API_URL = 'https://outerface.venice.ai/api/inference/chat';
const PUBLIC_MODEL_ID = String(process.env.AI_PUBLIC_MODEL_ID || 'qwen3-4b').trim() || 'qwen3-4b';
const PUBLIC_VERSION = String(process.env.VENICE_INTERFACE_VERSION || 'interface@20250523.214528+393d253').trim();

function parseOuterfaceResponse(payload) {
    return String(payload || '')
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .reduce((acc, line) => {
            try {
                const chunk = JSON.parse(line);
                if (chunk && chunk.kind === 'content' && typeof chunk.content === 'string') {
                    return acc + chunk.content;
                }
            } catch {
                // Ignorar líneas meta/parciales.
            }
            return acc;
        }, '')
        .trim();
}

// Genera una respuesta de chat sin clave. `system` opcional.
async function publicChat(text, { model = PUBLIC_MODEL_ID, system = '' } = {}) {
    const content = String(text || '').trim();
    if (!content) throw new Error('texto vacío');

    const { data } = await axios.request({
        method: 'POST',
        url: PUBLIC_API_URL,
        headers: {
            accept: '*/*',
            'content-type': 'application/json',
            origin: 'https://venice.ai',
            referer: 'https://venice.ai/',
            'user-agent':
                'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
            ...(PUBLIC_VERSION ? { 'x-venice-version': PUBLIC_VERSION } : {})
        },
        responseType: 'text',
        timeout: 30000,
        data: {
            requestId: `melodia-${Date.now()}`,
            modelId: model,
            prompt: [{ content, role: 'user' }],
            systemPrompt: String(system || ''),
            conversationType: 'text',
            temperature: 0.7,
            webEnabled: true,
            topP: 0.9,
            isCharacter: false,
            clientProcessingTime: 15
        }
    });

    const result = parseOuterfaceResponse(data);
    if (!result) throw new Error('No result found');
    return result;
}

module.exports = { publicChat, PUBLIC_MODEL_ID };
