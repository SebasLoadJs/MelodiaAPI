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

## Métodos tipados de datos

Los métodos utilizan los mismos contratos que OpenAPI. Consulta el catálogo antes de usar un servicio opcional: los índices locales requieren importación y los proveedores abiertos requieren configuración.

```js
const tracks = await api.searchTracks('Example', { limit: 5 })
for (const track of tracks.items) console.log(track.title, track.artists)
const anime = await api.searchOfflineAnime('Example')
console.log(anime.license, anime.derivedDatabase)
const publications = await api.searchScientificWorks('Example')
```

Métodos: `searchTracks`, `searchArtists`, `searchAlbums`, `searchLocalAnime`, `searchLocalManga`, `searchFilms`, `searchSeries`, `searchBooks`, `getLocalEntity`, `searchCities`, `getCity`, `searchCountries`, `getCountry`, `searchOfflineAnime`, `getOfflineAnime`, `searchWikidata`, `getWikidata`, `searchScientificWorks`, `getDOI`, `searchRadioStations`, `searchRadioCountry`, `getRadioStation`. Los resultados de búsqueda contienen items; las fichas contienen item. No se garantiza que un término tenga resultados. El SDK no instala datasets ni activa proveedores.

## Herramientas locales tipadas

```js
import { readFile, writeFile } from 'node:fs/promises'
const stats = await api.textStats('Hola mundo')
const png = await api.qrCode('https://example.com')
await writeFile('qr.png', Buffer.from(png))
const input = new Blob([await readFile('image.png')], {type:'image/png'})
const webp = await api.transformImage(input, {format:'webp',width:640,height:640})
await writeFile('image.webp', Buffer.from(webp))
```

Métodos: `uuid`, `base64`, `hash`, `slugify`, `urlCodec`, `textStats`, `formatJson`, `parseUrl`, `randomToken`, `colorContrast`, `qrCode`, `htmlMetadata`, `htmlLinks`, `htmlTables`, `parseFeed`, `convertImage`, `convertAudio`, `videoThumbnail`, `imageInfo`, `transformImage`, `audioMetadata`, `audioCover`, `audioFingerprint`, `pdfInfo`, `pdfText`, `ocr`, `textCard`, `gradient`, `colorPalette`, `textToSpeech`, `voices`.
Los métodos binarios devuelven ArrayBuffer. Los motores nativos requieren habilitación en el servidor. El SDK cubre las operaciones candidatas registradas; esto no significa que todas estén activas. No hay publicación npm en esta fase.

## Comandos de stickers (WhatsApp)

```js
// file is a Blob of a user-supplied static image.
const webp = await api.sticker(file, {fit:'contain'})
await sock.sendMessage(jid, {sticker: Buffer.from(webp)})
const png = await api.brat('hola mundo')
await sock.sendMessage(jid, {image: Buffer.from(png)})
```

Requires BOT_CREATIVE_ENABLED=1 on the server. No remote input URLs. Static stickers only; no pack metadata or animated GIF/video support in this phase.

### Stickers animados

```js
const webp = await api.animatedSticker(gifBlob, {fit:'contain'})
await sock.sendMessage(jid, {sticker: Buffer.from(webp)})
const brat = await api.animatedBrat('hola mundo melodia')
```
Requiere BOT_CREATIVE_ENABLED=1 y BOT_ANIMATION_ENABLED=1. GIF/WebP animado, 16 fotogramas, seis segundos, 8 megapíxeles acumulados y 500 KB de salida. No video ni metadatos de paquete; no recortes silenciosos de duración.

### Identificación por ISRC, MBID y external IDs de anime

`api.searchTracks('US-ABC-26-00001')` acepta un ISRC exacto con o sin guiones y sin distinguir mayúsculas. Devuelve todas las grabaciones coincidentes hasta `limit`, no una coincidencia aproximada por título. El ejemplo usa un identificador ilustrativo. Solo encuentra códigos presentes en el índice local importado; no identifica audio por sí solo.

`api.searchTracks('mbid:12345678-1234-1234-1234-123456789abc')`, un UUID directo o una URL canónica de MusicBrainz (`recording`, `artist`, `release-group`) realizan búsqueda exacta por MBID en `searchTracks`, `searchArtists` y `searchAlbums` (requiere `LOCAL_CATALOG_ENABLED=1`).

`api.searchOfflineAnime('mal:456')` o `api.searchOfflineAnime('anilist:123')` (también `anidb:`, `kitsu:` o URL canónica) resuelven el registro exacto en el índice offline de anime sin colisiones entre proveedores (requiere `ANIME_INDEX_ENABLED=1`, `ANIME_DERIVED_DB_URL` e índice reimportado).

## Ejemplos rápidos para bots (operaciones habilitadas por defecto)

Todos los ejemplos usan `process.env.MELODIA_API_KEY` (nunca incrustes claves reales en el código).

### WhatsApp (Baileys) — Generar QR PNG
```js
const png = await api.qrCode('https://example.com')
await sock.sendMessage(jid, { image: Buffer.from(png), caption: 'QR generado' })
```

### Discord.js — Extraer metadatos HTML
```js
const meta = await api.htmlMetadata({ html: '<title>Ejemplo</title><meta name="description" content="Bot">' })
await interaction.reply(`Título: ${meta.title}`)
```

### Telegram (Telegraf / grammY) — Generar QR PNG
```js
const png = await api.qrCode('https://example.com')
await ctx.replyWithPhoto({ source: Buffer.from(png) })
```
