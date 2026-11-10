# Aplicación de la auditoría de MelodiaAPI

Autorización: el usuario seleccionó «Aplicar la auditoría completa» el 2026-10-11.
Base: código que ejecuta el servicio, commit 04cba7e; rama fix/audit-20261011.
El plan anterior en tasks/plan.md permanece como historial de otra iniciativa.

## Mapa y orden

| Módulo | Responsabilidad | Dependencias |
| --- | --- | --- |
| runtime | FFmpeg, TLS/red coherente, proveedores y cancelación | — |
| media-security | URLs temporales firmadas, revocación y registros sin claves | runtime |
| usage | Reserva atómica, liquidación por resultado, créditos y métricas | media-security |
| developer-platform | /v1, OpenAPI, proyectos, permisos, portal y SDK | usage |
| jobs | Redis compartido, BullMQ, workers y archivos privados temporales | developer-platform |
| payments | Checkout, portal Stripe, webhooks idempotentes y conciliación | usage |

## Supuestos y decisiones

- Se conserva Express, PostgreSQL y el catálogo. Las rutas legacy siguen disponibles.
- No se instala Zotify automáticamente: Spotify Direct requiere activación explícita y diagnóstico de dependencia.
- Las claves se entregan solo al crearlas/rotarlas; los enlaces de archivos no las contienen.
- La cuota se reserva antes de trabajo y se liquida solo ante éxito HTTP 2xx; se libera al fallar/cancelar. Un enlace firmado no vuelve a cobrar la misma descarga.
- Los créditos ponderados son configurables; el valor inicial de 1 mantiene los límites de los planes actuales hasta medir costes.
- Redis se exige cuando se configura ejecución con varias instancias; el modo de una instancia conserva almacenamiento local de límites.
- Las colas almacenan identidad e inputs validados, nunca claves permanentes ni cookies.
- Stripe no cambia derechos de acceso por la URL de retorno de Checkout; solo por estado verificado del proveedor.
- Cambios de producción, cobros reales y publicación npm requieren un resultado probado y revisable primero.

## Comandos y calidad

Node CommonJS, pruebas node:test en test/*.test.js; npm ci, npm test, npm run check.
Integración: PostgreSQL y Redis aislados; pruebas de carrera, autenticación, pagos firmados y colas sin proveedores reales.
Browser: portal y documentación en servidor de prueba, sin sesión de producción.
Siempre: consultas SQL parametrizadas, límites, expiración, aislamiento por usuario/proyecto.
Nunca: claves en Git/logs/URLs, reducción de pruebas, desactivar TLS, sustituir fallos con éxitos vacíos.

## Lista de tareas y aceptación

- [x] runtime: convertir audio con binario disponible, cancelar providers al vencer deadline; tests de reproducción y descarga real.
- [x] media-security: firma expira y se liga a ruta/query/identidad; clave revocada rechaza URLs; tests de abuso.
- [x] usage: ni inválidos ni 429 ni upstream fallido consumen; carrera no excede cuota; informe de consumo/métricas.
- [x] developer-platform: contrato /v1 uniforme, OpenAPI verificable, SDK instalable localmente, proyectos y permisos aislados; portal funcional.
- [x] jobs: límites compartidos entre procesos, jobs aislados y bounded retention; workers drenan y archivos caducan; integración Redis.
- [x] payments: firma real Stripe, duplicados y desorden inocuos, checkout solo precios del servidor, conciliación y pruebas.
- [x] cierre: suite completa, audit npm, carga, README/despliegue/rollback y informe punto por punto.

Cierre técnico el2026-10-12:104 unitarias y56 integraciones; npm audit0.
CI aprobado en https://github.com/melodiabl/MelodiaAPI/actions/runs/38183970072.
Producción: migraciones aplicadas, API/Redis/worker activos, MP3 real con clave de Oguri,
captura/OCR/TTS/audio completados en worker, sin reservas pendientes del sondeo.
Stripe implementado y probado; activación comercial pendiente de credenciales/precios.
SDK empaquetado localmente; Python y publicación npm corresponden a una fase posterior.
