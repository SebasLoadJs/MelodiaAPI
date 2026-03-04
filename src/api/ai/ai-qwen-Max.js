const axios = require('axios');
const { v4: uuidv4 } = require('uuid');

async function qwenai(message, prompt, chatType = "t2t") {
    const model = 'qwen-max-latest';

    const messages = [
        { role: 'system', content: prompt },
        { role: 'user', content: message }
    ];

    try {
        const qwenToken = process.env.QWEN_TOKEN || process.env.QWEN_BEARER || '';
        if (!qwenToken) {
            throw new Error('Qwen token no configurado. Define QWEN_TOKEN en el servidor.');
        }

        const { data } = await axios.post('https://chat.qwen.ai/api/chat/completions', {
            stream: false,
            chat_type: chatType,
            model: model,
            messages: messages,
            session_id: uuidv4(),
            chat_id: uuidv4(),
            id: uuidv4()
        }, {
            headers: {
                accept: '*/*',
                'content-type': 'application/json',
                authorization: `Bearer ${qwenToken}`,
                origin: 'https://chat.qwen.ai',
                referer: 'https://chat.qwen.ai/',
                'user-agent': 'Mozilla/5.0',
                'x-request-id': uuidv4()
            }
        });

        return data.choices[0].message.content;
    } catch (error) {
        console.error('QwenAI Error:', error.message);
        throw new Error('QwenAI Error: ' + error.message);
    }
}

module.exports = function(app) {
    app.get('/ai/qwen-max', async (req, res) => {
        const { text, prompt } = req.query;

        if (!text) {
            return res.status(400).json({
                status: false,
                error: 'Parameter "text" wajib diisi'
            });
        }

        try {
            const systemPrompt = prompt || 'sekarang kamu adalah ai yang siap membantu & menjawab pertanyaan dan selalu gunakan bahasa Indonesia saat menjawab';
            const result = await qwenai(text, systemPrompt);
            res.status(200).json({ status: true, result });
        } catch (error) {
            res.status(502).json({
                status: false,
                code: 502,
                error: error.message
            });
        }
    });
};
