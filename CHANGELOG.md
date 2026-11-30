# Changelog

## [Unreleased] — rama dev (2026-11-30)

### Added
- Búsqueda exacta por external IDs (`anilist:`, `mal:`, `anidb:`, `kitsu:` y URLs canónicas) en `/anime/offline-search?q=` sin colisiones entre proveedores (`4e63fd4`).
- Búsqueda exacta por MBID (UUID, `mbid:<uuid>` o URL canónica de MusicBrainz) en `/search/local-tracks`, `/search/local-artists` y `/search/local-albums` más casos de borde ISRC (`409ba85`).
- Pruebas de regresión para fallos `429`/`502`/`404`, cancelación y normalización en proveedores de YouTube/búsqueda (`44b1259`).
- Documentación de auditoría de reacciones/entretenimiento ([docs/reaction-entertainment-audit.md](docs/reaction-entertainment-audit.md)) y seguridad/resiliencia ([docs/resilience-security-audit.md](docs/resilience-security-audit.md)), y ejemplos Baileys/Discord.js/Telegram en [packages/sdk/README.md](packages/sdk/README.md).

### Security & Fixed
- Validación estricta de URLs `https:` sin credenciales y `.gif`, propagación de `AbortSignal`, límite de resultados y filtrado seguro de ratings explícitos en `reactionGifProvider`, `gifSearchProvider` y `booruProvider` (`7a28b28`).
- Límite de 2048 caracteres, `Cache-Control: no-store`, `abortSignal` y error 500 seguro en `/tools/txt2qr`, y propagación de cancelación en `localCreative.graphic` (`6f93738`).
- Exclusión de claves secretas en `cacheKey` de `serviceAdapters.js` (`apikey`, `api_key`, `key`, `token`) y redacción de secretos en `providerChain.safeError` (`4120665`).

### Held / Blocked
- Rutas `hold` (139 operaciones) sin activar por derechos/credenciales pendientes (YouTube search/metadata, descargas sociales, reacciones de terceros, lyrics, Pokémon, `/imagecreator/quote`).
- Manga por external ID, personajes y reconocimiento de huella de audio contra base de datos externa permanecen bloqueados sin fuente elegible.

## Auditoría 2026-10-12 — rama fix/audit-20261011

### Added

- API /v1, documentación OpenAPI, portal de desarrolladores y SDK Node.js/TypeScript.
- Proyectos, permisos por clave, créditos configurables y estadísticas por endpoint.
- Workers para OCR, capturas, TTS y audio; archivos privados con expiración y límites Redis compartidos.
- Checkout, portal y webhooks Stripe idempotentes con conciliación; activación pendiente de credenciales y precios.

### Fixed

- Reproducción MP3 cuando FFmpeg no estaba disponible en PATH.
- Consumo de cuota por solicitudes rechazadas o fallidas y carreras de admisión.
- Cancelación de proveedores, recuperación de trabajos y permisos de Chromium en producción.

### Security

- Los archivos devuelven enlaces temporales firmados; los bots deben usar la URL recibida, sin reconstruirla con API keys.
- Los enlaces dejan de funcionar al revocar o rotar la clave y caducan a los15 minutos.
- Verificación TLS activa, permisos de rutas consistentes y acceso restringido a archivos estáticos.
- Dependencias actualizadas sin vulnerabilidades conocidas en npm audit.

Las rutas legacy siguen disponibles. Spotify Direct requiere activación explícita y
dependencias instaladas. El SDK npm está empaquetado localmente, sin publicación.
