# Advanced local media

Five multipart POST routes accept a single file up to 8 MiB. No request content is cached.

- image-info and image-transform use Sharp (Apache-2.0 project; review bundled native dependency licences). PNG/JPEG/WebP input; output PNG/JPEG/WebP/AVIF, max 2048x2048, max input 16 megapixels, fixed resize, rotation, quality, grayscale. Output does not preserve input metadata.
- audio-metadata and audio-cover use Music Metadata (MIT project); WAV/MP3/MP4 input, selected tags/technical fields; cover is re-encoded using Sharp. Cover absence returns 404.
- audio-fingerprint decodes at most 60 seconds with fixed FFmpeg settings, then runs Chromaprint fpcalc on temporary PCM with restrictive permissions and cleanup. It returns a fingerprint, not a song identification. No AcoustID network lookup.

The dedicated workflow generates exact dependency manifests using npm and only commits them if real media tests, integration and audit pass. The ordinary suite skips optional native tests when libraries are not installed; the dedicated workflow requires all three. Docker includes fpcalc. Feature flags default off; enable only after isolation, resource limits and deployment smoke tests. Native parsing is not a complete sandbox. Keep libraries and native binaries updated. No deployment is performed.
