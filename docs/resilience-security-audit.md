# Resilience, security and provider architecture audit (F6)

## Audited controls
- **SSRF & DNS rebinding (`function.js`, `src/lib/safeFetch.js`):**
  - `isPrivateIp` blocks private IPv4, IPv6, and IPv4-mapped IPv6 (`::ffff:127.0.0.1`, hex `::ffff:7f00:0001`).
  - `createSafeLookup` validates resolved addresses on socket connect to prevent DNS rebinding.
  - `safeFetch` enforces `redirect: 'manual'`, re-validates every redirect target, strips cross-origin credentials (`authorization`, `cookie`, `x-api-key`, `x-auth-token`), bounds `follow` (redirects) and `size` (bytes), and enforces bounded timeouts.
- **Provider chain, cache keys & secret hygiene (`src/lib/providerChain.js`, `src/lib/serviceAdapters.js`, `src/lib/mediaCatalogProviders.js`):**
  - `providerChain.safeError` redacts `key`, `apikey`, `api_key`, `token`, `access_token`, `secret` query parameters and `Bearer` tokens before truncating messages.
  - `serviceAdapters.js` strips secret query keys (`key`, `apikey`, `api_key`, `token`, `access_token`, `secret`) from `cacheKey` (aligning with `mediaCatalogProviders.js`).
  - Failed, timed-out or invalid responses are never cached; circuit breakers (`failureThreshold: 3`, `cooldownMs: 30_000`) fail fast without cascading retries.
- **Signed URLs, billing & admission (`src/lib/signedMedia.js`, `src/lib/usageAccounting.js`, `src/lib/bulkhead.js`, `src/lib/loadControl.js`, `src/routes/jobs.js`):**
  - Signed links use HMAC-SHA256 with `crypto.timingSafeEqual`, canonical query/path binding, bounded TTL (`<= 3600s`) and `mediaVersion` binding.
  - `usageAccounting.shouldCharge` charges strictly on `completed === true && 200 <= statusCode < 300`; failed, canceled or aborted requests release reserved credits.
  - `/v1/jobs` enforces `pg_advisory_xact_lock` admission and per-user/global queue caps.

## Operational considerations
- **Multi-replica quotas:** Per-process `paced()` gates and in-memory `providerChain` caches are process-local. If running multiple API replicas against a rate-limited upstream (e.g. YouTube Data API, iTunes, LRCLIB), coordinate upstream quotas centrally via Redis or a single egress worker.
- **Production benchmarks:** No load/saturation benchmark was executed against production (`NOT RUN`). Local representative unit tests cover concurrency bulkheads, redirects, payload caps and secret redaction.
