# Implementation Plan: renovación integral de MelodiaAPI

## Arquitectura

- `src/settings.json` continúa siendo el catálogo público.
- Las rutas se descubren desde `src/api`; una prueba impide divergencias.
- Los proveedores se corrigen por categoría en commits pequeños.
- Los sondeos externos no forman parte de las pruebas unitarias para evitar falsos fallos.

## Fases

1. Contrato y catálogo completo.
2. Descargas y búsquedas prioritarias para OguriCap.
3. IA con proveedores configurables.
4. Anime, stalk, random, imagecreator y tools.
5. Sondeo real, despliegue y reporte de disponibilidad.

## Riesgos

- Scrapers cambian HTML: parser probado con fixtures y fallback cuando exista.
- Proveedores bloquean VPS: timeout corto, error 502 y aislamiento de carga.
- Árbol de trabajo existente: commits solo con archivos de cada bloque.
- Pagos: solo contrato/validación, sin transacciones de prueba.
