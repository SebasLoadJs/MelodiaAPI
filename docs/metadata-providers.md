# Metadata and local utilities

All routes are available through legacy and /v1 prefixes; existing search/anime/tools scopes apply. The new providers are disabled until explicitly enabled. No credentials are needed for local tools.

MusicBrainz: configure MUSICBRAINZ_ENABLED=1 and MUSICBRAINZ_CONTACT (an operator contact). Review commercial access terms before enabling on a paid gateway. See https://musicbrainz.org/doc/MusicBrainz_API and https://musicbrainz.org/doc/MusicBrainz_API/Rate_Limiting.

Jikan: configure JIKAN_METADATA_ENABLED=1; optionally configure JIKAN_METADATA_BASE_URL for a managed instance. See https://github.com/jikan-me/jikan-rest. Review upstream terms and rate limits. Neither adapter bundles upstream source or data.

Provider responses are bounded to 2 MiB, timeouts are 8 seconds, successful results are cached for five minutes, and provider admission is limited per process. For a horizontally scaled deployment, use a shared rate-limited provider proxy; the local limiter is not a distributed quota. Live provider smoke tests remain necessary before enabling production.

Local utilities: text statistics, JSON formatter, URL parser (no network), and cryptographically secure random tokens. Do not include private information in URL query strings.

See the API catalog and OpenAPI for endpoint paths. No legacy route was removed.
