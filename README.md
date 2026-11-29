# MelodiaAPI

Plataforma de APIs para bots y aplicaciones: búsqueda, IA, utilidades, multimedia,
cuentas, proyectos, consumo y jobs separados del servidor web.

Node>=22.12, PostgreSQL16 y npm. La imagen Docker usa Node24. Ejecuta npm ci,
copia .env.example a .env, configura DATABASE_URL y ejecuta npm run migrate.
Inicia con npm start. Workers: Redis7, JOBS_ENABLED=1 y npm run worker.

## Interfaces

- /developers: portal de proyectos, claves, permisos, consumo y facturación.
- /reference y /openapi.json: documentación OpenAPI3.1 de /v1.
- Authorization: Bearer <clave>: autenticación de API; nunca incluyas claves en enlaces de archivos.
- /v1/api/catalog y /v1/api/categories: descubrimiento público sin créditos; operaciones configuradas, no prueba de salud en vivo.
- /v1/jobs: infraestructura BullMQ; solo se admiten tipos habilitados por la política comercial. Consulta /v1/jobs/:id; descargas con fileUrl firmado temporalmente.
- Las rutas anteriores conservan compatibilidad de URL, pero las retenidas por política comercial no están habilitadas.
- /apis: playground GET/POST, JSON y archivos; ejecutar explícitamente puede consumir créditos.
- Ejemplos de respuesta son ilustrativos; el catálogo distingue esquema específico de genérico.

La cuota reserva capacidad de manera atómica y solo cobra respuestas2xx completadas.
Los errores y cancelaciones liberan reservas. Los pesos de créditos son configurables,
con1 crédito por operación de forma predeterminada para preservar los límites existentes.

## SDK

Instala packages/sdk localmente con npm install ./packages/sdk.
Consulta [ejemplos y tipos](packages/sdk/README.md). SDK utiliza cabeceras, deadlines,
AbortSignal, jobs y archivos firmados; no reintenta POST automáticamente.

## Verificación

npm run check, npm test, npm run test:integration y npm audit.
Integración necesita PostgreSQL dedicado melodia_audit en5548 y Redis en6388;
TEST_DATABASE_URL y TEST_REDIS_URL permiten configurar estos servicios.
Cada test crea y destruye únicamente su schema/prefijo de pruebas.

/healthz y /livez indican proceso vivo. /readyz comprueba DB/schema/Redis.
/api/status muestra capacidades locales y estadísticas de proveedores;
una API viva no asegura que un proveedor externo pueda descargar todas las canciones.

Stripe y Spotify Direct son opt-in. Stripe requiere credenciales y precios configurados;
las pruebas no crean pagos reales. Spotify Direct requiere instalación y credenciales
externas de Zotify; la imagen predeterminada no lo incluye.

Consulta [cambios y evidencias de la auditoría](docs/audit-20261011.md) y
[despliegue, configuración y rollback](docs/deployment.md).
