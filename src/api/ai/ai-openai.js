const axios = require('axios');
const Groq = require('groq-sdk');

module.exports = function(app) {
    let api = [
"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"
]

let apikey = api[Math.floor(Math.random() * api.length)]

const client = new Groq({
  apiKey: apikey,
});

async function groq(teks, prompt = `sekarang kamu adalah ai yang siap membantu & menjawab pertanyaan dan selalu gunakan bahasa Indonesia saat menjawab`) {
try {
  const chatCompletion = await client.chat.completions.create({
    messages: [
      { role: 'system', content: prompt },
      { role: 'user', content: teks }
    ],
    model: 'compound-beta'
  });

  const content = chatCompletion && chatCompletion.choices && chatCompletion.choices[0] && chatCompletion.choices[0].message
    ? chatCompletion.choices[0].message.content
    : null;

  if (!content) {
    throw new Error('Provider tidak mengembalikan jawaban.');
  }

  return content;
} catch (e) {
  if (e instanceof Groq.APIError) {
    throw new Error(`Groq API error ${e.status || ''}`.trim());
  }
  throw e;
}
}

app.get('/ai/openai', async (req, res) => {
        try {
            const { text } = req.query;
            if (!text) {
                return res.status(400).json({ status: false, error: 'Text is required' });
            }
            const result = await groq(text);
            res.status(200).json({
                status: true,
                result: result
            });
        } catch (error) {
            if (res.headersSent) return;
            res.status(500).json({ status: false, error: error.message });
        }
    });
    
}
