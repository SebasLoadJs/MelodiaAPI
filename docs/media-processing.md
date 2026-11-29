# Media processing and additional music metadata

Three multipart POST endpoints accept one file (8 MiB maximum) with optional query parameters:
- image-convert: PNG/JPEG -> PNG/JPEG, width/height 1–2048, aspect ratio preserved.
- audio-convert: WAV/MP3/MP4 -> MP3/WAV, start 0–600 seconds, duration 1–60 seconds.
- video-thumbnail: MP4 -> PNG/JPEG, at 0–600 seconds. Pipe input requires a streamable MP4; files with trailing metadata may be rejected.

Native FFmpeg has fixed demuxers, codecs and filters, pipe-only protocols, bounded output and timeouts, two concurrent uploads and no queued uploads. It is disabled by default. Before enabling MEDIA_PROCESSING_ENABLED=1 use an up-to-date system FFmpeg, isolated nonprivileged container, memory/CPU limits, and request/upload timeouts. Do not enable arbitrary file processing in the main production process without these protections. No Sharp dependency is introduced.

MusicBrainz now supports artist and release-group details by MBID and recording lookup by ISRC. Existing opt-in and contact settings apply. Check provider terms and live availability before production use.

Use OpenAPI for multipart requests; the legacy web tester is still GET-only. No new service or production deployment was performed.
