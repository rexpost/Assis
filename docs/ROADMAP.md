# Roadmap

## Phase 1 — Core, providers, settings, chat, desktop

**Implemented in this starter:** shared session/domain types; OpenAI-compatible, Anthropic, Gemini and Ollama provider adapters; streaming and cancellation; provider profile settings; model listing and connection checks; desktop React/Tauri shell; session management and export; English/Persian i18n; RTL foundation; demo flow; CLI one-shot mode.

**Remaining before a Phase 1 release:** install dependencies, complete automated checks, validate all four provider APIs against live test accounts, compile and package Tauri on Windows/Linux/macOS, capture product screenshots, and conduct a Persian copy/RTL review on real devices.

## Phase 2 — Local tools and safe editing

**Delivery status (2026-12-08): partial / not release-ready.** A standalone policy kernel and 11 direct Node security tests are present in `packages/permissions`. Native enforcement, actual tools, agent loop, UI and end-to-end flows remain outstanding. See `docs/PHASE2-REPORT.md`.

- Workspace picker and scoped file tree.
- Read/list/glob/grep tools behind a canonical-path and symlink-aware sandbox.
- Ask/Plan/Auto-edit/Auto-all permission engine and command rules.
- Unified diff review with per-file and per-hunk accept/reject.
- Snapshot/checkpoint and revert.
- Git status/diff/commit/branch/checkout with approval.
- Command runner with timeout, streamed output and dangerous-command blocks.
- AGENTS.md support, plan/todo UI, context compaction and audit log.

## Phase 3 — Remote server and Android client

- Headless agent server and versioned WebSocket protocol.
- QR token pairing, device revocation, TLS guidance and task monitor.
- Android Tauri 2 client, notifications and touch-first layout.
- Server owns provider calls and workspace tools in remote mode.

## Phase 4 — Android local mode and ecosystem

- SAF-selected folder access and Android Keystore secrets.
- Optional Termux RUN_COMMAND bridge or isolated PRoot/Alpine environment; never assume arbitrary app-private shell access.
- MCP stdio/HTTP client, web fetch, editor integration.
- Arabic, Turkish, Russian, Simplified Chinese, Spanish, French, German, Hindi, Urdu and Brazilian Portuguese translations.
- App lock, F-Droid-compatible build validation, release automation and polish.
