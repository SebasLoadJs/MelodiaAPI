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
