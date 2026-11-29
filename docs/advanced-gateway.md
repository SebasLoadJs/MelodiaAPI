# Advanced gateway adapters

Six routes integrate operator-managed services without bundling their source. They remain disabled until explicitly provisioned.

- LiteLLM or a compatible OpenAI gateway: set AI_GATEWAY_BASE_URL (including /v1 if required), API key, and comma-separated allowlists for chat, embedding and transcription models. No arbitrary model, upstream URL, tool invocation, streaming or fallback is exposed. Configure provider budgets, authentication and request retention. See https://docs.litellm.ai/docs/supported_endpoints.
- Rembg: POST multipart file to /api/remove. Only PNG/JPEG accepted; output must have PNG signature. Review the model weights' license as well as the software license. See https://github.com/danielgatis/rembg.
- Gotenberg: POST a single Office Open XML file to /forms/libreoffice/convert. The extension and ZIP signature are preliminary screening, not a full archive validator. Deploy Gotenberg in an isolated nonprivileged container with strict CPU/RAM/decompression limits, outbound network denied, no mounts containing secrets, and macros disabled. See https://gotenberg.dev/docs/libreoffice/convert.

Private request bodies are not cached. Upload limit 8 MiB; binary response limit 16 MiB; timeouts and bounded concurrency apply. No production services have been installed, no real API requests or payments were made. Configure and run live smoke tests prior to enabling. Use OpenAPI for POST requests.
