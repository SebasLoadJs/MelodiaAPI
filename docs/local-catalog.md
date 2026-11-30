# Offline music and entertainment catalog

Nine routes use Node's built-in SQLite and FTS5, not a remote API. Supports MusicBrainz official decompressed JSON-lines recording, artist and release-group dumps and Wikidata official decompressed JSON dump (one entity per line inside array). Import only core fields from MusicBrainz; exclude ratings, tags, cover art, lyrics and audio. Wikidata imports selected direct P31 instances of anime, manga, film, TV series and book, not a comprehensive subclass traversal. Labels and selected aliases only; no images or descriptions. Source data is CC0: https://musicbrainz.org/doc/About/Data_License and https://www.wikidata.org/wiki/Wikidata:Database_download .

Download and verify official dump checksums offline first: https://metabrainz.org/datasets/postgres-dumps and https://dumps.wikimedia.org/wikidatawiki/entities/ . Decompress with appropriate archive tools, then:

```sh
node scripts/import-local-catalog.js /data/catalog.sqlite musicbrainz-recording=/data/recording musicbrainz-artist=/data/artist musicbrainz-release-group=/data/release-group wikidata=/data/wikidata.json
```

Input files must come from trusted reviewed official sources. Full dumps can be enormous; start with a reviewed subset, use a dedicated import machine with disk and memory limits, then mount the published SQLite file read-only in API containers. The importer streams lines, builds a new index and atomically replaces the destination only after a complete successful import. No import happens during HTTP requests. Set LOCAL_CATALOG_ENABLED=1 and LOCAL_CATALOG_DB=/data/catalog.sqlite. Node 22.12+ SQLite is experimental on some releases; CI uses Node 24. FTS query tokens are parameterized. Queries are synchronous, so benchmark a realistic index and move reads to a dedicated worker if necessary. No real dumps downloaded, no full dataset imported, no production changes. Tests use synthetic fixtures and real SQLite.

Track search accepts an exact ISRC in compact or standard hyphenated form through the existing `q` parameter, case-insensitively. It verifies actual stored ISRCs rather than trusting title matches and can return multiple recordings. No schema migration or network call. New imports normalize and deduplicate valid ISRCs; older indexes continue to support compact ISRCs already present. Reimport to include previously omitted hyphenated codes. Coverage depends on the imported source records.

## Exact MusicBrainz ID lookup and metadata scope
`/search/local-tracks`, `/search/local-artists` and `/search/local-albums` accept an exact MusicBrainz ID through the existing `q` parameter: a bare UUID, `mbid:<uuid>` (case-insensitive) or a canonical `https://musicbrainz.org/{recording|artist|release-group}/<uuid>` URL. The lookup is an exact `kind`+`id` read on the existing unique index: no FTS token, no schema change and no reimport, so it works on indexes already imported. An unknown ID, an ID of another entity type, or a URL for a different entity type returns an empty list (never a guess); a malformed `mbid:` value returns 400. Albums are MusicBrainz release groups. `/search/local-entity?kind=&id=` remains the detail lookup.

ISRC lookup (above) is unchanged. A truncated or malformed code is not an ISRC lookup: it runs the normal prefix text search and never errors; queries over 200 characters or 12 words return 400.

What the current index stores: recording title, artist credits, length, first release date and normalized ISRCs; artist name; release-group title and credits. Credits with roles, relationships, releases/labels, track lists and genres are not imported and would need a new import with an extended importer and schema review. Cover art, lyrics and audio are deliberately excluded (rights); lyrics routes and online music search stay on hold.

`/tools/audio-fingerprint` only extracts a Chromaprint fingerprint from an uploaded file locally. Identifying a recording from a fingerprint needs a fingerprint database (for example AcoustID) and its commercial terms, which are not configured: identification is BLOCKED and must not be advertised.
