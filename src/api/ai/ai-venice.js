const axios = require('axios');

const OFFICIAL_API_URL = 'https://api.venice.ai/api/v1/chat/completions';
const PUBLIC_API_URL = 'https://outerface.venice.ai/api/inference/chat';
const PUBLIC_MODEL_ID = String(process.env.VENICE_PUBLIC_MODEL_ID || 'qwen3-4b').trim() || 'qwen3-4b';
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
                // Ignore partial/meta lines.
            }
            return acc;
        }, '')
        .trim();
}

async function venicechat(question) {
    const text = String(question || '').trim();
    if (!text) throw new Error('Text is required');

    const apiKey = String(process.env.VENICE_API_KEY || '').trim();

    try {
        if (apiKey) {
            const model = String(process.env.VENICE_MODEL_ID || 'venice-uncensored').trim() || 'venice-uncensored';
            const { data } = await axios.post(
                OFFICIAL_API_URL,
                {
                    model,
                    messages: [{ role: 'user', content: text }]
                },
                {
                    headers: {
                        Authorization: `Bearer ${apiKey}`,
                        Accept: 'application/json',
                        'Content-Type': 'application/json'
                    },
                    timeout: 30000
                }
            );

            const result = data && data.choices && data.choices[0] && data.choices[0].message
                ? String(data.choices[0].message.content || '').trim()
                : '';

            if (!result) throw new Error('No result found');
            return result;
        }

        const { data } = await axios.request({
            method: 'POST',
            url: PUBLIC_API_URL,
            headers: {
                accept: '*/*',
                'content-type': 'application/json',
                origin: 'https://venice.ai',
                referer: 'https://venice.ai/',
                'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
                ...(PUBLIC_VERSION ? { 'x-venice-version': PUBLIC_VERSION } : {})
            },
            responseType: 'text',
            timeout: 30000,
            data: {
                requestId: `melodia-${Date.now()}`,
                modelId: PUBLIC_MODEL_ID,
                prompt: [
                    {
                        content: text,
                        role: 'user'
                    }
                ],
                systemPrompt: '',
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
    } catch (error) {
        const upstream = error && error.response ? error.response.data : null;
        const message = upstream && typeof upstream === 'object' && upstream.error
            ? upstream.error
            : (error && error.message ? error.message : 'Upstream error');
        throw new Error(message);
    }
}

module.exports = function(app) {
    app.get('/ai/venicechat', async (req, res) => {
        try {
            const { text } = req.query;
            if (!text) {
                return res.status(400).json({ status: false, code: 400, error: 'Text is required' });
            }

            const result = await venicechat(text);
            return res.status(200).json({
                status: true,
                result
            });
        } catch (error) {
            return res.status(502).json({
                status: false,
                code: 502,
                error: error && error.message ? error.message : 'Upstream error'
            });
        }
    });
};
