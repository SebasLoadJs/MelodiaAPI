# Scraper source audit and initial engine

Repository metadata checked via GitHub API on 2026-11-29:
- BochilTeam/scraper: GPL-3.0, last pushed 2024-10-09. Use as feature reference; no code copied.
- danitechid/scraper: MIT, last pushed 2023-09-16. Old provider-specific scrapers; no dependency imported.
- dazacode/metaflux: MIT, last pushed 2026-11-18. Active candidate for entertainment provider-by-provider review. Keyless self-hosting does not establish data redistribution rights.

Initial engine uses existing Cheerio, not third-party scraper bundles. Four parsers accept user-supplied HTML/XML (64 KiB) without making network requests. No raw HTML, script execution or article body redistribution. RSS/Atom metadata only, reject DTD/entities. Fifth endpoint resolves only exact source IDs configured by operator with attribution and evidence of source permission; no arbitrary user-controlled URLs. HTTPS, safe connection DNS lookup, no redirects/proxies, bounded body and admission/cache. Operator must check robots/terms and rights, and enforce network isolation; an evidence string is attestation, not verification. No sources configured or real remote scraping performed.

USGS GeoJSON feeds are another candidate: https://earthquake.usgs.gov/earthquakes/feed/v1.0/geojson.php . USGS-authored data public-domain in US, third-party contributions may have separate terms: https://www.usgs.gov/information-policies-and-instructions/copyrights-and-credits . Review dataset provenance before enabling. MusicBrainz core CC0, Open Library data dumps, GeoNames and Wikidata are subsequent local dataset candidates.
