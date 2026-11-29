const { z } = require('zod')
function parseHttpUrl(value) {
  try {
    const parsed = new URL(value)
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) return null
    return parsed
  } catch {
    return null
  }
}
const url = z.string().url().max(2048).refine(value => parseHttpUrl(value) !== null, 'URL invalida')
const jobInput = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('ocr'), input: z.object({ url }).strict() }).strict(),
  z.object({ kind: z.literal('screenshot'), input: z.object({ url }).strict() }).strict(),
  z.object({ kind: z.literal('tts'), input: z.object({ text: z.string().trim().min(1).max(500), lang: z.string().regex(/^[a-z]{2}(?:-[A-Z]{2})?$/).optional() }).strict() }).strict(),
  z.object({ kind: z.literal('youtube-audio'), input: z.object({ url: url.refine(value => {
    const parsed = parseHttpUrl(value)
    return parsed !== null && /^(?:www\.)?(?:youtube\.com|youtu\.be)$/.test(parsed.hostname)
  }, 'YouTube requerido') }).strict() }).strict()
])
const taskRoutes = { ocr: '/tools/ocr', screenshot: '/tools/ssweb', tts: '/tools/text-to-speech', 'youtube-audio': '/download/ytdl' }
module.exports = { jobInput, taskRoutes }
