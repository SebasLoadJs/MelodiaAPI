# Regional and anime offline datasets

Six new GET endpoints use separate local SQLite files with FTS5. The GeoNames dump is CC BY 4.0, preserve attribution and disclose the normalization: https://www.geonames.org/export/ and https://download.geonames.org/export/dump/ . Download cities15000.txt (or cities1000.txt for wider coverage) and countryInfo.txt from the official archives. City coverage depends on selected file, coordinates and population are dataset observations, not live estimates.

Anime Offline Database continuation: https://github.com/cedya77/anime-offline-database/releases . ODbL 1.0 and DbCL 1.0. Import the decompressed anime-offline-database.jsonl release, not the minified JSON array. First metadata line skipped. Only selected titles, alternative titles, episodes, season, status and external numeric IDs. No images, summaries, streams or raw source dumps returned. Keep its derived database separate from CC0 and CC BY databases. Before enabling, provide a publicly accessible machine-readable copy of the derived database under ODbL, corresponding licence text and notices, and verify source-level rights. ANIME_DERIVED_DB_URL is an operator attestation, not proof of compliance or an automatically published file. Do not enable unless compliant. Internal IDs are stable within a snapshot, not across provider mapping changes.

```sh
node scripts/import-regional-catalog.js geo /data/geo.sqlite cities=/data/cities15000.txt countries=/data/countryInfo.txt
node scripts/import-regional-catalog.js anime /data/anime.sqlite anime=/data/anime-offline-database.jsonl
```

Use trusted verified files only. The two modes cannot mix licenses in one import. Mount indexes read-only, configure GEO_CATALOG_ENABLED/GEO_CATALOG_DB or ANIME_INDEX_ENABLED/ANIME_INDEX_DB/ANIME_DERIVED_DB_URL. No remote requests or new npm dependencies. Synthetic fixtures test real SQLite; full dataset import, distribution and performance benchmarks pending. No deployment.

## Anime exact external-ID lookup
`/anime/offline-search?q=` accepts `anilist:<id>`, `mal:<id>`, `anidb:<id>`, `kitsu:<id>` (provider case-insensitive, id `[1-9]\d{0,11}`) or a canonical anime URL of those four providers (`anilist.co`, `myanimelist.net`, `anidb.net`, `kitsu.io|kitsu.app`). Matching is exact per provider: the same number on another provider is a different record, and an unknown ID returns an empty list. A malformed ID with a known provider prefix returns 400. A bare number is never mapped to a provider; it runs the normal title/alias search. Manga and character IDs are not covered: the dataset contains anime only and no eligible manga/character source is configured (blocked).

Implementation: provider+id tokens (for example `anilist123`) are added to the FTS `searchable` column at import time and each hit is verified against `externalIds` in the stored JSON. **Indexes imported before this change contain no such tokens: ID queries return no hits until the anime index is re-imported** with `scripts/import-regional-catalog.js anime`. Title/alias search on old indexes is unaffected. Schema `user_version` is unchanged.
