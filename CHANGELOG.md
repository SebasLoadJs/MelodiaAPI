# Changelog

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
