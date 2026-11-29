# MelodiaAPI — Developer experience and catalog specification
Date: 2026-11-29. Research and implementation requirements; not a claim that proposed features exist.

## Product decision
**Scope correction:** See [bot-first-roadmap.md](bot-first-roadmap.md) for the current, superseding product priorities. Enterprise API platforms are references for error handling, not product direction. Bot commands, entertainment discovery, authorized media, stickers and creative tools lead the roadmap. Generic enterprise functionality and additional billing UX are not expansion priorities.
MelodiaAPI sells a unified, reliable API for bot and app developers. Prioritize independently operable, lightweight APIs, open datasets and reviewed scrapers; no paid API resale as core dependency. No Ollama or other heavyweight inference on the primary VPS. A new endpoint is not a product until discoverable, documented, tested, commercially eligible, and measurable.

## Evidence and references
- API Ninjas directory (159 APIs in 11 groups at review): https://api-ninjas.com/api ; country product https://api-ninjas.com/api/country — product grouping, search, endpoints, parameters, service status, latency percentiles. Note APIs/products and HTTP operations are different units.
- RapidAPI listing: https://docs.rapidapi.com/v2/docs/api-listing-overview — versions, request client, code snippets, sample responses, prices, quotas.
- Stripe: https://docs.stripe.com/api/errors and https://docs.stripe.com/api/request_ids — HTTP semantics, machine codes, affected parameter, actionable messages, trace correlation.
- Resend: https://resend.com/docs/api-reference/introduction and https://resend.com/docs/api-reference/errors — concise auth, quickstart, SDK and recommended corrective action.
- NekosBest: https://docs.nekos.best/getting-started/api-reference.html and https://docs.nekos.best/getting-started/api-endpoints.html — bot-friendly discovery, SDKs, rate headers, language choices and response format.
- Scalar Express: https://scalar.com/docs-for/express and https://scalar.com/products/api-references/openapi — interactive reference from OpenAPI, searchable schemas and generated examples. Already installed in MelodiaAPI; reuse.
- Popcat wrapper endpoint inventory: https://app.unpkg.com/popcat-wrapper%401.5.5/files/README.md — bot feature inspiration, not proof of current upstream availability or commercial permission.
- MetaFlux https://github.com/dazacode/metaflux — provider-level normalization and provenance; see earlier provider review.
- GitHub REST rate limits https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api — retry guidance and quota headers.
- RFC 9457 https://www.rfc-editor.org/rfc/rfc9457.html — machine readable error design reference; retain existing envelope in v1 instead of silently introducing a breaking change.

Research used accessible public documentation and repository source, not end-to-end visual browser recordings, logged-in trials or live third-party load tests.

## Current repository baseline
Reviewed dev at 1df4a83da0cbba649d2103bbcea1705840150c1c. CI 46221138973 succeeded. 207 registered catalog operations; 139 held, 68 candidates (15 local, 3 platform, 16 native, 11 selfhost, 9 local-data, 7 open-data, 4 geo-data, 2 anime-data, 1 reviewed-source). Only 18 unconditional entries; 3 are platform operations. Candidates are not necessarily configured, legally cleared, or live-tested. 30 entries declare POST. Do not advertise 207 active APIs.

Observed defects:
1. api-page/js/page-apis.js around lines 509/527/536 and 818–821 hardcodes GET, while catalog contains POST JSON/multipart. Playground and examples cannot reliably exercise these methods.
2. Same file treats unspecified/other statuses as ready; settings.json ready describes registration, not actual availability. Separate lifecycle, configuration, commercial policy and measured health. Unknown is not operational.
3. src/api/api/catalog.js returns partial route metadata; GET method implicit, params a loose object; no response schema, actual credit cost, stable product/operation ID, examples, health evidence or availability reason. settings and OpenAPI generation differ; build a common registry.
4. src/lib/v1Contract.js starts from generic GET and adds path-specific exceptions; success/error schema broadly generic. JSON errors collapse 5xx to SERVICE_UNAVAILABLE and 4xx to HTTP_<status>, dropping reason and resolution. data.meta can overwrite reserved requestId/creditsUsed; deferred settlement should agree with header.
5. packages/sdk/index.js has a useful generic request, download and job client; typed per-operation methods and actionable error fields are absent. SDK default URL must be verified before publishing. Existing v1/legacy compatibility matters.
6. Developers dashboard currently lists projects, API keys, usage, average duration and billing. Add recent request-level metadata/logs, distinct credit reservation/settlement, diagnostics and scopes only after privacy review. Avoid storing secrets, request bodies or raw content by default.
7. README describes job kinds and legacy routes as available although policy may hold them. Make published docs describe runtime eligibility and migration notes.
8. Current page uses remote Tailwind CDN, Bootstrap alpha and Font Awesome plus local CSS, English/Spanish copy mixed. Consolidate local assets and locale; verify actual rendering and accessibility before visual redesign.

## Target information architecture
Public: home, catalog, API reference, quickstart, SDKs, pricing, status, changelog, legal, support.
Authenticated: overview, projects, API keys, playground, usage, request logs, billing, settings.
Operator-only: provider health, inventory (including holds), licence evidence, deployment flags, budgets and publish gates. No operator secrets or private upstream URLs in public docs.
Catalog should list products by task, then related HTTP operations, e.g. Music > track search/track detail/ISRC; Media > image transform/audio conversion; Anime > search/detail/IDs. Filter by input/output type, availability, category, and cost. Search names/aliases/paths. Stable shareable deep links, keyboard navigation, mobile usable; not a giant modal-only grid.

## Unified registry
Canonical record: stable operationId and productId, version, method/path, title/description, category and tags, auth/scopes, request query/path/body schemas, media type, response schema(s), sanitized example, credit cost from real billing function, rate-limit policy, lifecycle, eligibility, source/licence attribution, last verified timestamp (with evidence kind), status, timeout/resource cost class, related operations and changelog.
Build one source of truth progressively; generate existing settings-compatible view, public catalog, OpenAPI 3.1 and SDK types/examples from it. Retain aliases and current success envelope until an explicit migration. Add CI check for method/path parity, schema validity and example validation. No guessed metrics. Publish availability only if configuration and review gates pass; a mock example is never a live probe. Maintain separate health "unknown" until observed, with timestamp; no conflation of operational/degraded and beta/deprecated.

## Playground
Method-aware and schema-driven: required/optional fields, enums/numbers, JSON editor, multipart file input, input limits, selected project's key/session authorization, actual cost shown before request, confirm billable expensive calls, cancel/timeouts, copy cURL/Node fetch/Python, no secret in generated examples or query URLs, display headers and elapsed time/status/request ID/credits, structured JSON viewer, previews for image/audio and safe downloads, actionable errors. Use Scalar for interactive reference; avoid maintaining duplicate clients unnecessarily. Mock examples clearly labeled, live calls only deliberate. No remote asset CDN required in critical path. Never render untrusted HTML or SVG as executable content.

## Response and message proposal (not implemented)
Keep success: {"success":true,"data":...,"meta":{"requestId":"<uuid>","creditsUsed":1}}.
Error: {"success":false,"error":{"code":"INVALID_PARAMETER","message":"The q parameter is required.","param":"q","hint":"Provide a non-empty search term.","retryable":false,"docUrl":"/docs/errors#invalid-parameter"},"meta":{"requestId":"<uuid>","creditsUsed":0}}.
Document stable machine codes independent of translations, HTTP status, action, retryability and safe user-facing reason. English default for developer API proposed; Spanish UI/localization separately, preserve existing compatibility or explicit migration.
Codes: INVALID_PARAMETER (400), API_KEY_REQUIRED / INVALID_API_KEY (401), INSUFFICIENT_SCOPE (403), RESOURCE_NOT_FOUND (404), PAYLOAD_TOO_LARGE (413), UNSUPPORTED_MEDIA_TYPE (415), CREDIT_LIMIT_REACHED (429, not automatically retryable), RATE_LIMIT_EXCEEDED (429 with Retry-After), PROVIDER_UNAVAILABLE (502), ENDPOINT_UNAVAILABLE (503, configuration/hold vs temporary reason), PROCESSING_TIMEOUT (504), INTERNAL_ERROR (500). Do not expose internal secrets, upstream raw bodies, SQL or stack traces. Document which outcomes settle credits; preserve no-charge errors, distinguish reserved from charged, and handle binary through headers. Use standard Retry-After only when real retry time is known; distinguish provider overload from account limits.

## Roadmap and release gates
P0 contract and registry parity: method and content type correct for all enabled routes; fix reserved metadata and error normalization, add compatibility tests and typed errors.
P1 catalog and playground: product grouping, filter/search, shareable pages, real costs and scopes, JSON/multipart/binary flows tested via browser, keyboard/mobile, accessible errors. Reuse Scalar.
P2 onboarding and developer dashboard: first call guide, project/key creation, masked keys, usage and scoped request logs, documented quotas, SDK tests, status and changelog.
P3 commercial catalog restoration: prioritize music metadata, anime, entertainment, search, bot utility/images, then geography/open data and document tools. Evaluate every provider/dataset by licence, maintenance, rate limits, real requests, failure mode and VPS CPU/RAM/egress/storage. Do not install provider suites indiscriminately; no Ollama on primary VPS. Add features only with known demand and operational evidence.
P4 pre-release audit: actual HTTP smoke probes, realistic load benchmarks within infrastructure budget, browser testing, security and commercial review, signed media, quotas, and rollback. CI plus synthetic tests are necessary but not sufficient. No main merge, tag or production release before explicit readiness.

Acceptance checklist per endpoint: commercial rights and dependency licence evidence; documented stable operation and schema; usable example; enabled environment and real smoke result; success + invalid input + auth + scope + quota + provider failure tests; billing parity and correct status; working playground/SDK; resource limits; no data leakage; source provenance where applicable. Failed checks leave it as candidate, not advertised as active.
