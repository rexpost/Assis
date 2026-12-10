# Token reduction — Stage B

## Sample session (synthetic estimate, not a provider measurement)

A repeatable fixture is 120 messages with an average of 300 characters per message. The estimate uses 4 characters per token and a 40-message recent window. When configured, the summary model is capped at 256 output tokens.

| Measure | Before | After |
|---|---:|---:|
| Full conversation text | 36,000 characters | 12,000 recent characters |
| Estimated recent/history tokens | ~9,000 | ~3,000 |
| Summary allowance | 0 | up to 256 |
| Estimated prompt-context tokens | ~9,000 | up to ~3,256 |
| Estimated reduction | — | ~63.8% |

This is a deterministic sizing estimate only. It is not a measured tokenizer count, provider bill, or end-to-end latency result. The application does not currently have a common tokenizer across OpenAI-compatible, Anthropic, Gemini, and Ollama providers.

## Implementation

- Stable system prefix is separated from dynamic conversation summary/memory context.
- Optional sliding window keeps the configured number of recent messages after a successful summary.
- Older turns are summarized with the configured provider/model; summary failures do not block the normal chat request.
- The same configured summary model may generate the initial chat title, capped at 48 output tokens.
- Summary output is capped by `maxSummaryTokens`; title output is capped at 48; normal requests retain the profile's `maxTokens` cap.
- Session token/cost meter includes normal messages and reported summary/title usage. Optional token/cost budgets support warning and hard stop.
- Per-message usage remains visible; cache-read and cache-creation token counts are displayed when providers return them.

## Not applicable / not implemented

- Dynamic tool definitions, tool-output truncation, bounded grep/list output, ranged file reads, unchanged-file hash markers, and edit diffs are not implemented because this candidate has no enabled file/tool execution surface. Do not infer these capabilities from the chat-only UI.
- Real before/after provider-token measurements and cost measurements are **unverified** until the sample fixture is sent through a real provider with usage reporting. Do not present the estimate above as measured savings.
