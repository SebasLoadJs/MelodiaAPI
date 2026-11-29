# Public data and market information

12 additional GET routes reuse the anime, search and tools scopes. All integrations are opt-in.

- AniList GraphQL: fixed anime/manga queries, public metadata only, no adult entries, no local data cache. Commercial use requires permission under https://docs.anilist.co/guide/terms-of-use . Do not bulk harvest or republish a catalog. 
- PokéAPI: species, abilities, moves, types. https://pokeapi.co/docs/v2 ; follow fair use, cache requests, and review intellectual-property rights for commercial usage.
- Frankfurter v2: reference exchange rates by date, currency pair conversion; not real-time trading quotes. https://frankfurter.dev/ ; currency availability and reference date depend on provider coverage. Converted amounts are indicative, not executable prices.
- CoinGecko: demo/pro key and plan, market data with attribution. https://docs.coingecko.com/ ; review plan-specific commercial redistribution rights. The data is informational, not financial advice.

Fixed upstream URLs, bounded response sizes, per-process rate control, timeout, cancellation, no redirects. Cache crypto prices for 60 seconds, other permitted public data for five minutes. Multi-instance deployments need distributed provider rate limits. No credentials, live provider calls or production changes performed.
