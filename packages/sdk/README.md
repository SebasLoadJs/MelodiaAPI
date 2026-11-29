# MelodiaAPI SDK

Instalación local: `npm install /ruta/MelodiaAPI/packages/sdk` (Node >=22.12).

 ```js
import { MelodiaClient } from '@melodiabl/sdk'
const api = new MelodiaClient({
  apiKey: process.env.MELODIA_API_KEY,
  baseUrl: process.env.MELODIA_BASE_URL
})
const catalog = await api.catalog()
const id = await api.get('/v1/tools/uuid')
const page = await api.post('/v1/tools/html-metadata', {
  html: '<title>Example</title>'
})
```

Los endpoints binarios devuelven ArrayBuffer como data en request(). Discord.js, Baileys y Telegram pueden usar Buffer.from(data). Los jobs requieren que el tipo esté habilitado. No envíes la API key al descargar archivos: download() usa exclusivamente el enlace firmado y rechaza otros dominios.
Las solicitudes admiten `signal`; los errores incluyen status, code, reason, hint, retryable y requestId.
Los POST no se reintentan automáticamente. Conserva Idempotency-Key para un mismo intento comercial.
