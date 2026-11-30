# Music and video catalog APIs

Eleven GET routes extend the existing search scope. All providers are disabled by default.

- iTunes Search API: store metadata only, no preview or artwork redistribution. Country defaults to US; configure usage according to Apple's search API terms: https://performance-partners.apple.com/search-api.
- LRCLIB: search exposes metadata and availability flags; lyric text requires a separate operator authorization flag and appropriate content rights. No caching of full lyrics. See https://lrclib.net/docs. The existing legacy lyrics route is unchanged.
- Steam: public concurrent player counts by application ID; excludes offline players. See https://partner.steamgames.com/doc/webapi/ISteamUserStats.
- YouTube Data API v3: public video, channel and playlist metadata plus paginated playlist items. Operator API key required; obey quota, API terms, attribution and data refresh/deletion requirements. See https://developers.google.com/youtube/v3. No media extraction or authentication impersonation. YouTube.js is not installed by this change.

Fixed upstream hosts, response size cap, bounded per-process request admission and cache, cancellation and no redirects. For multiple instances coordinate provider quotas centrally. No real provider calls, credentials or deployment were performed. Validate access and commercial conditions before enabling.

## Commercial policy status and error mapping
- `/search/youtube` and `/search/youtube-video|channel|playlist|playlist-items` remain `hold` in `src/commercial-policy.json` by default until operator credentials, quotas and commercial terms are verified. Metadata routes never imply playback or download rights.
- Error handling verified with fixtures: upstream `429` maps to `429` with `Retry-After: 4`, upstream `5xx`/network/malformed payloads map to `502` without caching, missing items (`404` or empty `items` on single-entity YouTube lookups) map to `404` distinct from provider failure, and pre-aborted callers reject before hitting upstream without exposing API keys.
