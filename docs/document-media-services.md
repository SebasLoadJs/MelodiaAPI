# Optional document and media integrations

Four opt-in endpoints. Stirling PDF must run in a private, isolated resource-limited container, with authentication and no access to secrets. Only PDF uploads up to 8 MiB, compression levels 1–3 and text extraction are exposed. PDF signature screening is not a malware sandbox. See https://docs.stirlingpdf.com/Developers/API/.

AcoustID accepts a Chromaprint fingerprint and the integer duration of the complete original recording (not necessarily the 60-second sample length returned by our fingerprint tool). Results are candidates with scores, not guaranteed identifications. Obtain appropriate commercial access before enabling. See https://acoustid.org/webservice.

Cobalt requires an operator-managed compatible instance and optional API key. Only supported HTTPS source hosts are accepted. No automatic fetching of result links, arbitrary proxying or credential forwarding to source websites. Returned links can expire; only process content for which the client has permission. See https://github.com/imputnet/cobalt/blob/main/docs/api.md. Review software licensing and upstream terms.

No service is deployed or enabled by default. No request content is cached. Live provider tests are still required. Use OpenAPI for POST calls.
