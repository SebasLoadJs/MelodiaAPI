# Commercial policy — independent business

Initial route inventory: 171 catalog entries plus 2 internal Spotify routes. This is a conservative technical classification, NOT a legal certification. The machine-readable source is src/commercial-policy.json. No paid provider was purchased or enabled.

- platform: 3 catalog operations; not resold data.
- local: 10 pure local operations, no upstream transaction. Review dependency notices before distribution.
- native: 8 local multimedia routes, enabled only with existing feature flags after resource limits and isolation. FFmpeg build licence, Sharp native libraries and metadata/cover rights require deployment review.
- selfhost: 11 configurable private service routes. Requires exact route attestation in COMMERCIAL_SELF_HOSTED_ROUTES, provider flag and internal base address. This is an operator attestation, not verification of actual upstream calls: LiteLLM can still call paid models, so configure local-only backends, disable paid fallbacks and enforce egress restrictions.
- hold: remaining catalog and two internal download routes. No environment override. Reassess individually with source, licence, commercial redistribution, rights, cost and security evidence. New routes fail closed until added to policy.

The gateway checks policy after authentication and scope validation but before credits reservation or provider execution; signed links are checked too. Jobs are checked at admission and worker execution. Existing job retrieval/cancel remains available. Public settings, catalog and served OpenAPI hide held or unconfigured routes. Internal OpenAPI generation retains full contract for tests. No legacy implementation removed.

Roadmap: replace paid APIs with local CPU-first operations, self-hosted OCR and TTS with licensed models, PDF tools, safe browser isolation, locally loaded open data (verify individual dataset terms), cost measurement (CPU seconds, memory, egress, storage). Do not use scraped services to avoid payment or quotas. No deployment performed.

## Local replacements
Three new routes added after the initial audit: /tools/pdf-info-local, /tools/pdf-text-local and /tools/ocr-file. These use Poppler and Tesseract, with Sharp for image preprocessing, no external request or paid service. Docker provisions English and Spanish language data. They remain disabled by default and require an isolated resource-limited nonprivileged runtime. The CI workflow installs real binaries and requires tests; review Poppler GPL distribution obligations, Tesseract Apache-2.0 and language data licences. Initial inventory is now 174 catalog entries, 11 native routes. Costs still need real infrastructure measurements; no production rollout.

## Local creative tools
Six additional endpoints bring the registered catalog to 180. Fixed Sharp SVG templates for text cards, gradients and swatches accept only escaped text, hex colors and bounded dimensions; no user SVG/HTML or network input. Local contrast is calculated directly. eSpeak NG is a CPU-only baseline, GPL-3.0-or-later, not neural speech; use non-impersonating default voices, and review binary redistribution obligations if shipping Docker images. Install fonts and eSpeak via distro packages. No external request. The graphic and voice flags are off by default. Piper model review and actual cost benchmarks remain pending.
