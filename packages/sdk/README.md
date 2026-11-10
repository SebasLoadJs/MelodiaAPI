# MelodiaAPI SDK

Instalación local: `npm install /ruta/MelodiaAPI/packages/sdk` (Node >=22.12).

```js
import { MelodiaClient } from '@melodiabl/sdk'
const api = new MelodiaClient({ apiKey: process.env.MELODIA_API_KEY })
const videos = await api.get('/v1/search/youtube', { q: 'mi canción' })
const job = await api.createJob('youtube-audio', { url: videos[0].link })
const result = await api.waitForJob(job.id)
const audio = await api.download(result.fileUrl)
```

Discord.js, Baileys y Telegram pueden consumir el buffer obtenido con
`Buffer.from(await audio.arrayBuffer())`. No envíes la API key al descargar archivos:
`download()` usa exclusivamente el enlace firmado y rechaza otros dominios.
Las solicitudes admiten `signal`; los errores incluyen status, code y requestId.
Los POST no se reintentan automáticamente. Conserva Idempotency-Key para un mismo intento comercial.
