# Optional external services

Seven additional endpoints use independently operated upstream services. No upstream source code is bundled. Set the corresponding ENABLED flag and BASE_URL only after reviewing provider conditions and provisioning an instance. Never expose service ports publicly without access controls.

- SearXNG: configure JSON output and search engines. See https://docs.searxng.org/dev/search_api.
- LibreTranslate: configure languages and API key if required. See https://docs.libretranslate.com/guides/api_usage/. Translate and detect accept POST JSON only, no application cache for submitted text. Use the OpenAPI reference rather than the legacy GET-only interactive tester for these routes.
- Open-Meteo: use a self-hosted instance or a commercial customer endpoint with key for paid usage; public hosted endpoint is restricted to noncommercial use. See https://open-meteo.com/en/pricing. Responses include attribution.

All service roots are operator-controlled; redirects disabled, 2 MiB upstream limit, bounded concurrency and request timeout. Production needs live smoke tests and service-specific monitoring. No production deployment has been performed.
