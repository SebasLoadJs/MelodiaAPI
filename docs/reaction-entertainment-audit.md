# Reactions and entertainment audit (F4)

## Commercial availability status: BLOCKED / `hold`
All third-party reaction, random image, booru, GIF search and franchise entertainment routes (`/anime/reaction`, `/anime/waifu`, `/search/booru`, `/search/tenor`, `/search/pokemon*`, `/random/*`) remain in `class: "hold"` in `src/commercial-policy.json`.

- **Reactions (`purrbot`, `nekos.best`, `gifsnap`):** No commercial redistribution rights or operator terms verified. `nekos.best` also blocks default Node TLS from this VPS (Cloudflare) and `waifu.pics` is defunct.
- **Booru / Random (`/search/booru`, `/random/waifu`, `/random/nsfw`):** User-submitted artwork/GIF boards (`safebooru.org`, `danbooru.donmai.us`, `rule34.xxx`) carry mixed creator rights and cannot be commercially redistributed without explicit licensing.
- **Pokémon / Entertainment (`/search/pokemon*`):** Franchise IP review pending; PokéAPI data remains held unless authorized.
- **Alternative for commercial release:** Build a small, locally hosted catalog of owned or explicitly licensed media assets (with recorded attribution, license metadata and SFW classification) served through the existing local catalog / static media controls instead of un-holding unverified third-party scrapers.

## Hardening applied (code-level safety)
- `gifSearchProvider.onlyGifFiles` and `reactionGifProvider.searchReactionGifs` enforce `https:` URLs without credentials and `.gif` pathnames.
- `searchReactionGifs` propagates `AbortSignal` to `purrbot` and fallback calls, and caps results (default 10, max 20).
- `booruProvider.normalizePosts` rejects credentialed URLs and filters out `questionable`/`explicit`/`nsfw` ratings (`q`, `e`, `questionable`, `explicit`, `nsfw`) when `adult !== true`.
- `/search/booru` rejects empty `q` with `400` before calling upstream.
