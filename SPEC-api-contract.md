# Spec: contrato y catálogo de MelodiaAPI

## Objetivo

Convertir el conjunto actual de rutas en un catálogo verificable por categoría. Ninguna ruta cargada puede quedar invisible en `src/settings.json`, y ninguna entrada documentada puede apuntar a una ruta inexistente.

## Comandos

- Pruebas: `npm test`
- Arranque: `npm start`
- Producción: `systemctl restart melodiaapi`
- Salud: `curl -fsS http://127.0.0.1:4000/readyz`

## Estructura

- `src/api/<categoria>/*.js`: rutas HTTP.
- `src/settings.json`: catálogo público.
- `src/lib/routeCatalog.js`: lectura y comparación de contratos.
- `test/*.test.js`: pruebas unitarias y de integración local.

## Contrato

- JSON exitoso: `{ "status": true, "result": ... }`; se permite `data` en rutas legacy mientras se migra.
- JSON fallido: `{ "status": false, "code": <http>, "error": "..." }`.
- Entradas obligatorias faltantes: HTTP 400.
- Fallos de proveedor: HTTP 502; saturación: HTTP 503; no encontrados: HTTP 404.
- Binarios declaran `Content-Type` y no devuelven secretos en URLs salvo el mecanismo de autenticación raw ya existente.

## Pruebas

- Comparación catálogo/rutas sin red.
- Una prueba de carga del servidor completo.
- Pruebas de validación por cada categoría.
- Sondeos reales separados, tolerantes a fallos externos, antes del despliegue.

## Límites

- Siempre: validar parámetros, aplicar timeout, limitar respuestas y conservar autenticación.
- Consultar antes: nuevas dependencias, cambios de base de datos o flujo de pagos.
- Nunca: guardar claves nuevas en Git, omitir autenticación o ocultar fallos con una respuesta exitosa vacía.

## Criterios de éxito

- Cero rutas cargadas sin entrada pública, excepto rutas raw internas marcadas explícitamente.
- Cero entradas públicas sin implementación.
- Todas las categorías tienen pruebas de contrato.
- `npm test` y `/readyz` pasan tras el despliegue.
