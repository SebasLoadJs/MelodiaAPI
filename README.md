# MelodyApi
API forkeada y personalizada por MelodyApi.

## Descargas en despliegues con systemd

Las rutas de descarga ejecutan `yt-dlp` como proceso externo. La imagen Docker
lo instala; en despliegues directos con systemd debe estar instalado en el host
y ser ejecutable desde el `PATH` del servicio. Usa el binario oficial de
[yt-dlp](https://github.com/yt-dlp/yt-dlp/wiki/Installation), comprueba
`yt-dlp --version` y configura `YTDLP_BIN` si está fuera del `PATH`.
La ruta `/healthz` solo comprueba que el servidor HTTP responde.
