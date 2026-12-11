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

## Final-candidate follow-up

Bounded text output, ranged read and unchanged hash markers, and bounded literal search are implemented in the host-side coordinator; an isolated version-keyed LRU is tested. No live workspace adapter, directory cache, cache UI integration, exact-match provider response cache, or Gemini cached-content integration is delivered. Do not count these tests as measured token savings.

## Follow-up: real Linux read-only CLI

The new bounded Linux adapter drives file and listing caches with content-derived version hashes. The adapter re-reads/re-lists to detect external changes; the in-memory cache is not claimed to eliminate disk I/O. Both caches are invalidated after accepted edits/undo in the coordinator and cleared by the trusted host when the CLI session exits. No separate cache persistence or response caching is enabled. Provider-token savings are not measured; a native desktop cache control and Gemini cached-content remain outstanding.

## Explicit Gemini public-reference cache (opt-in terminal session)

A separate foreground command can reuse one deliberately selected **public** UTF-8 reference across up to 20 independent questions. It uses Google's official HTTPS GenerateContent and CachedContent endpoints, with a 10-minute requested TTL and a deletion attempt on exit/cancellation. The command displays the file path, model, SHA-256 and fee/retention warning, and requires typing `PUBLIC` before making any network request. It does not import chat history, Memory, workspace files selected by the agent, attachments, settings, or credentials. Common credential patterns and the current API key are rejected from reference/questions; pattern detection is not a guarantee of public content, so only deliberately public text is allowed. API keys are sent only as an authentication header. No local or exact-match response cache, automatic re-creation, fallback or hidden cache storage is enabled. Normal chat and agent provider paths are unchanged. Cache availability and minimum input tokens depend on the exact model and account; explicit caching is not enabled for Gemini 4. A rejected request is not retried. Actual fees, token discounts and live service behavior remain unverified; use reported cached-input tokens, not estimates. Creation whose response is lost and failed deletion may leave the resource until its requested expiration; check the Google project if needed.

```bash
# Set APP_API_KEY securely in the shell environment, never in source control.
export APP_MODEL=gemini-2.5-flash
node scripts/gemini-public-cache.mjs /absolute/path/to/verified-public-reference.txt
# Type PUBLIC only after reviewing the file and accepting possible fees.
# Enter questions, then an empty line to exit and request deletion.
node --test tests/security/gemini-public-cache.test.mjs
```

Official API references: https://ai.google.dev/api/caching and https://ai.google.dev/gemini-api/docs/caching.

## Exact read-range receipts and CLI cache control

Conditional file reads are authorized by current-run metadata for an exact previously disclosed complete range, not by the full-file hash alone. New ranges, truncated outputs and stale versions cannot suppress content. The shared protocol covers the Linux reader, private editors, Android SAF and the remote reader. A repeated request for an already observed version remains bounded by the action limit. Type `/clear-cache` during an interactive Linux CLI action review to purge local file/list caches; the pending approval still requires a separate answer. This does not erase conversation history, private edit snapshots or previously transferred data. The native Settings cache control is separate. Real provider-token or cost savings remain unmeasured; an exact-match provider response cache is not enabled.
