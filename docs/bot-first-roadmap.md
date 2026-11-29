# MelodiaAPI — Bot-first product roadmap

## Product direction (2026-11-29)
MelodiaAPI is a multipurpose, multi-provider REST API for bot developers (WhatsApp/Baileys, Discord.js, Telegram), not a general enterprise SaaS API. One integration should cover common commands with normalized results and reliable provider fallbacks. The existing SDK, error contracts, keys, credit accounting and interactive catalogue are infrastructure; they are not the product focus. Do not expand enterprise billing/admin features ahead of command coverage. No Ollama or heavy models on the primary VPS; prefer lightweight libraries, permitted public data, local tools and reviewed independent adapters. No paid upstream resale as the default strategy.

## Reference projects (initial public README/docs review)
- https://github.com/dazacode/metaflux — normalized multi-provider entertainment metadata, provenance, music/anime/manga/film/TV and images.
- https://github.com/neoxr/neoxr-bot and https://api.neoxr.my.id — bot-facing API and commands.
- https://github.com/LoL-Human/Case-WA-Bot — concrete REST API command integration patterns, downloader/search/creator categories.
- https://github.com/TobyG74/ChisatoBOT — downloader, converter, anime, search, games; inspect scraper separation and handler inputs.
- https://github.com/TobyG74/tobz-api — multi-platform media resolution and modular scraper structure.
- https://docs.nekos.best/ — reaction category discovery, media formats, rate limits.
- https://github.com/kutashiakano/Akano-Bot — shared integration across WhatsApp, Telegram, Discord.
References are candidates for further code, licence and operational review, not permission to copy code or redistribute content. Do not assume current functionality, free quotas or commercial rights. Stripe/Resend are only error-contract inspiration.

## Command-first catalog priority
P0: YouTube search/video/channel/playlist metadata, music search (song/artist/album/ISRC), music artwork and artist details where permitted, anime/manga search/detail/characters/seasons, reaction GIFs and safe anime images, sticker generation (including animated if bounded), brat/quote/welcome/profile cards, media conversion and audio extraction from user-owned or authorized files.
P1: Authorized media URL resolution, public social post metadata, TikTok/Instagram/Pinterest/Facebook integration when permitted, lyrics with explicit redistribution rights, music identification, movies/series/games, Pokémon, image search, fun commands, translation, lightweight TTS, QR, OCR.
P2: Utility commands (weather, currency, geography), document processing, public knowledge; AI optional and only with an acceptable deployment/cost model.

Examples of command-to-operation mapping: play/ytsearch -> YouTube metadata search; song/artist/album -> music catalog; anime/character -> anime discovery; hug/pat/kiss -> licensed reaction GIF; sticker/brat/quote -> local rendering; toaudio/tomp3 -> conversion of authorized uploads; lyrics -> licensed lyrics source. Do not advertise unavailable commands. No streaming/copyright bypass, private profile scraping or unauthorized downloads. Providers may offer metadata but not media redistribution rights.

## Current inventory checkpoint
At dev 92f3c9e, settings/manifest contain 207 registered operations: 139 held, 68 candidates, including 18 unconditional platform/local entries. Held include YouTube, social downloaders, online music search, anime reactions, lyrics and brat. These are inventory, not active APIs. Existing local/optional data services and tools stay intact. Prioritize making high-demand command operations truly available rather than increasing the total or creating new dashboard features. Do not delete held routes just to change the statistics.

## Implementation sequence
1. Review each high-priority command and relevant reference repo source/README/license, provider terms, limits and response fixtures. Record evidence and resource cost. Map existing route to capability; distinguish metadata from media.
2. Implement or restore eligible adapters behind a capability registry: provider-specific request/normalization, fixed input constraints, timeouts, cache, bounded concurrency, failure categories, compatible fallback only across providers with reviewed rights; provider provenance in response. Use local data and transformations where viable.
3. Add real tests for supported commands, SDK methods and actual output formats; use synthetic fixtures for regression and clearly separate live smoke checks. For sticker media verify platform format limits and avoid unbounded conversions.
4. Reorganize public product cards around bot commands (YouTube, Music, Anime & Manga, Reactions, Stickers & Creator, Media, Search, Fun, Tools). Show only configured eligible operations, no false counts. Add command examples for Baileys, Discord.js and Telegram where applicable.
5. Benchmark CPU/RAM and latency on a representative VPS before enabling expensive engines. Keep existing dev-only workflow; no release or activation without evidence.

## Explicit exclusions
Do not treat enterprise API directories, generic scientific datasets, payment gateways, admin dashboards or arbitrary endpoint counts as success measures. Payment and request accounting remain supporting infrastructure. No blanket reactivation of held routes or reliance on third-party free tiers without rights and availability review. Do not infer commercial reuse from an open-source license alone.
