# Regional and anime offline datasets

Six new GET endpoints use separate local SQLite files with FTS5. The GeoNames dump is CC BY 4.0, preserve attribution and disclose the normalization: https://www.geonames.org/export/ and https://download.geonames.org/export/dump/ . Download cities15000.txt (or cities1000.txt for wider coverage) and countryInfo.txt from the official archives. City coverage depends on selected file, coordinates and population are dataset observations, not live estimates.

Anime Offline Database continuation: https://github.com/cedya77/anime-offline-database/releases . ODbL 1.0 and DbCL 1.0. Import the decompressed anime-offline-database.jsonl release, not the minified JSON array. First metadata line skipped. Only selected titles, alternative titles, episodes, season, status and external numeric IDs. No images, summaries, streams or raw source dumps returned. Keep its derived database separate from CC0 and CC BY databases. Before enabling, provide a publicly accessible machine-readable copy of the derived database under ODbL, corresponding licence text and notices, and verify source-level rights. ANIME_DERIVED_DB_URL is an operator attestation, not proof of compliance or an automatically published file. Do not enable unless compliant. Internal IDs are stable within a snapshot, not across provider mapping changes.

```sh
node scripts/import-regional-catalog.js geo /data/geo.sqlite cities=/data/cities15000.txt countries=/data/countryInfo.txt
node scripts/import-regional-catalog.js anime /data/anime.sqlite anime=/data/anime-offline-database.jsonl
```

Use trusted verified files only. The two modes cannot mix licenses in one import. Mount indexes read-only, configure GEO_CATALOG_ENABLED/GEO_CATALOG_DB or ANIME_INDEX_ENABLED/ANIME_INDEX_DB/ANIME_DERIVED_DB_URL. No remote requests or new npm dependencies. Synthetic fixtures test real SQLite; full dataset import, distribution and performance benchmarks pending. No deployment.
