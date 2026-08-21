# Capability Map: renovación integral de MelodiaAPI

| Módulo | Responsabilidad | Depende de |
|---|---|---|
| `api-contract` | Inventario único, validación y documentación de rutas | — |
| `downloads-search` | Descargas y búsquedas con validación y fallback | `api-contract` |
| `ai-providers` | IA con proveedores oficiales configurables y errores claros | `api-contract` |
| `content-services` | Anime, random, stalk e imagecreator | `api-contract` |
| `tools-services` | OCR, TTS, capturas, conversores y utilidades | `api-contract` |
| `production-health` | Pruebas reales, disponibilidad y diagnóstico por categoría | Todos |

Orden: `api-contract` → `downloads-search`, `ai-providers`, `content-services`, `tools-services` → `production-health`.

## Supuestos aprobados por “continuar”

- El alcance es `/home/MelodiaAPI`; el panel de OguriCap no se modifica.
- “Implementar cada categoría” significa que cada ruta publicada existe, valida entradas, responde con un contrato JSON coherente o contenido binario documentado y tiene una prueba sin red.
- Un proveedor externo puede caer; la API debe responder de forma controlada y no tumbar el proceso.
- Pagos (`orderkuota`) no se prueban con transacciones reales ni se cambian sus credenciales.
- Rutas NSFW permanecen protegidas por la autenticación y límites existentes.
