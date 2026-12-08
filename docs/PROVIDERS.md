# Provider setup

ForgeAI sends requests directly to the configured endpoint. Use HTTPS for hosted providers. The desktop webview may require CORS support from self-hosted endpoints.

## OpenAI-compatible providers

- Base URL should normally end in `/v1` (for example `https://api.openai.com/v1`).
- ForgeAI calls `/chat/completions` and `/models` below that base URL.
- The API key is sent as a Bearer token.
- OpenRouter uses the same protocol; choose its preset or enter its API base URL in a Custom profile.
- Custom headers are for non-secret metadata only. Header names containing `authorization`, `api-key`, `token`, `secret` or `password` are rejected; use the API key field for authentication.

## Anthropic

- Base URL: `https://api.anthropic.com`.
- ForgeAI calls `/v1/messages` and `/v1/models`.
- The API key is sent using the `x-api-key` header and the API version header is set by the adapter.
- The model list depends on account and API access.

## Google Gemini

- Base URL: `https://generativelanguage.googleapis.com`.
- ForgeAI calls the Gemini `streamGenerateContent` endpoint and the models endpoint.
- The key is sent using the `x-goog-api-key` header rather than a URL query parameter.

## Ollama

- Start Ollama on the same machine or on a reachable LAN host.
- Use the OpenAI-compatible base URL, usually `http://localhost:11434/v1`.
- For a LAN host, use its reachable address and ensure the Ollama service is configured to accept that connection. HTTP on a LAN is not encrypted; do not send credentials over an untrusted network.
- Choose a model already pulled by the Ollama server.

## Connection troubleshooting

1. Verify the base URL and model identifier.
2. Use **Fetch models** to test the model-list endpoint.
3. Use **Test connection** to repeat the provider connectivity check.
4. Check provider quota, API key scope and provider status.
5. For self-hosted endpoints, check CORS and firewall rules. Do not solve CORS by disabling browser security globally.
