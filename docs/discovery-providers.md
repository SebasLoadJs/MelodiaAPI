# Discovery APIs

Ten GET routes extend the existing search scope. All four upstream providers are disabled by default and must be explicitly enabled by the operator.

- TMDB movie search/detail: https://developer.themoviedb.org/docs/search-and-query-for-details . Set TMDB_READ_TOKEN; obtain commercial permission and satisfy attribution/logo requirements before paid usage.
- TVmaze show search/detail/episodes: https://www.tvmaze.com/api . Returned data preserves attribution and CC BY-SA 4.0 license; honor share-alike obligations or arrange alternative licensing.
- RAWG game search/detail: https://rawg.io/apidocs . Set RAWG_API_KEY; review redistribution/commercial limitations and preserve attribution/linkback.
- Open Library search, work and ISBN: https://openlibrary.org/developers/api . Set operator contact, use low-volume queries, cache metadata, respect rate limits; for bulk needs use data dumps. Cover and description rights may differ from catalog metadata.

Per-process admission limit (one call per 1.1 seconds per provider), bounded cache, timeout, response cap, fixed upstream hosts and no redirects. For multiple replicas use a shared rate-limited service. No secrets returned. Existing /v1 aliases, quotas and scopes apply. No live provider requests or production changes were performed. Configure and validate before enabling.
