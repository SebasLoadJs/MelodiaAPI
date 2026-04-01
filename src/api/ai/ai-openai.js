const Groq = require('groq-sdk');

module.exports = function(app) {
  function pickGroqKey() {
    const single = String(process.env.GROQ_API_KEY || '').trim()
    const multiRaw = String(process.env.GROQ_API_KEYS || '').trim()
    const list = []
    if (single) list.push(single)
    if (multiRaw) {
      multiRaw
        .split(/[\s,]+/)
        .map((s) => s.trim())
        .filter(Boolean)
        .forEach((k) => list.push(k))
    }
    if (!list.length) return ''
    return list[Math.floor(Math.random() * list.length)]
  }

  function groqClient() {
    const key = pickGroqKey()
    if (!key) throw new Error('GROQ_API_KEY no configurado en el servidor.')
    return new Groq({ apiKey: key })
  }

async function groq(teks, prompt = `sekarang kamu adalah ai yang siap membantu & menjawab pertanyaan dan selalu gunakan bahasa Indonesia saat menjawab`) {
try {
  const client = groqClient()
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
             const msg = error && error.message ? error.message : 'Provider error'
             // 502 for upstream/provider errors, 500 for unexpected.
             const code = msg.includes('GROQ_API_KEY') || msg.toLowerCase().includes('groq api') ? 502 : 500
             res.status(code).json({ status: false, code, error: msg });
         }
     });
     
 }
