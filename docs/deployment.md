# Despliegue y recuperación

## Requisitos

Node >=22.12 (imagenNode24), PostgreSQL16, FFmpeg y yt-dlp. Chromium para capturas.
Redis7 con maxmemory-policy noeviction para límites compartidos y jobs.
PUBLIC_BASE_URL debe ser el dominio públicoHTTPS y CORS_ORIGIN debe incluirlo.
Para réplicas, AUTH_SECRET y MEDIA_SIGNING_SECRET deben ser iguales en todas.

## Secuencia

1. Crear backup consistente de PostgreSQL y del código/configuración antes de migrar.
2. Instalar lockfile: npm ci. Ejecutar npm run check, npm test, npm run test:integration y npm audit.
3. Aplicar npm run migrate. Migraciones 0007–0011 son aditivas;0007 acorta los prefixes visibles a4 caracteres y preserva los hashes/claves.
4. Configurar Redis, MEDIA_SIGNING_SECRET o data compartido, YTDLP_IP_FAMILY=4 y CHROMIUM_BIN si no está en el sistema.
5. Iniciar worker con JOBS_ENABLED=1 y Redis configurado; iniciar API con la misma configuración.
6. Comprobar /readyz (DB, schema, Redis), /api/status (capacidades), worker heartbeat, request real y descenso de reserved al completar/cancelar.

El worker funciona con npm run worker. API y worker usan el mismo filesystem para
JOB_FILES_PATH o el mismo bucket privadoS3. El directorio no debe publicarse con nginx.
Configurar lifecycle S3 de2d para huérfanos tras caída entre upload y commit, además
de la limpieza de objetos registrados a24h. IAM debe limitarse al prefijo melodia-jobs/.

Mantener STRIPE_ENABLED=0 mientras se valida la instalación. Los tests usan SDKStripe
y firmas reales con proveedores simulados, nunca credenciales de producción.

## Stripe

- Configurar precio recurrenteactivo deStripe en api_plans.stripe_price_id para cada plan vendible.
- Registrar webhook: customer.subscription.created/updated/deleted, checkout.session.completed/expired, invoice.paid/payment_failed.
- Activar STRIPE_ENABLED=1 solo con secret/webhook secret y dominio correctos.
- Ejecutar npm run billing:reconcile periódicamente. Revisa subscriptions y checkouts conocidos; unresolved señala intents cuyo resultado externo no se confirmó.
- No repetir un intent desconocido con una nueva clave. Stripe guarda claves idempotentes durante un período limitado; una conciliación/manual review debe resolver lo desconocido antes de abrir otro pago.

## Rollback

Restaurar el WorkingDirectory/ExecStart de la versión anterior y reiniciar API;
detener el worker nuevo. Las tablas/columnas nuevas pueden permanecer y el código
anterior las ignora. Conservar data/auth_secret.txt para mantener sesiones.
No ejecutar rollback SQL durante una incidencia: los scripts en db/rollback eliminan
ledger/archivos/intent history y requieren exportación previa y orden 0011→0010→0009→0008→0007.

Activar rollback si hay errores de autenticación nuevos, incoherencia en count/reserved,
errores DB, /readyz503 persistente o aumento sostenido de latencia frente a la línea base.
Las colas y resultados privados sobreviven al reinicio; un lease caduca45s tras caída.

## CI

El workflow verify.yml ejecuta sintaxis, tests, integración y audit. El secreto
MELODIA_CI_POSTGRES_PASSWORD es exclusivo de la base efímera melodia_audit del runner;
nunca utiliza credenciales de producción.
