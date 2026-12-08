# Security model

## Current Phase 1 guarantees

- API keys are excluded from settings JSON, chat sessions and exports. Authentication-like custom header names are rejected so secrets are not accidentally persisted in ordinary settings.
- Desktop secrets use the OS credential store via the Rust `keyring` adapter.
- Browser preview uses volatile in-memory secrets and displays a warning.
- Provider errors are represented by stable error codes; no request body or credential is intentionally logged.
- Chat-only mode has no filesystem or command execution tools.
- Provider requests have a configurable timeout and support cancellation.
- No telemetry or analytics SDK is included.

## Known Phase 1 limitations

- Provider requests originate in the webview. A provider with restrictive CORS settings may not be usable from the desktop preview/runtime until a separately reviewed local broker is implemented.
- Chat history and non-secret settings are stored in browser localStorage. They are local to the app profile but are not encrypted at rest in Phase 1.
- Native Tauri builds have not yet been compiled in this development environment because the Rust toolchain is unavailable.
- The UI's simulated permission/diff demo does not modify real files.

## Phase 2 security requirements (release blockers)

### Current partial implementation (2026-12-08)

`packages/permissions/src/index.mjs` now provides a dependency-free policy kernel with path preflight checks, permission-mode evaluation, conservative command inspection, secret redaction, and a hash-chained JSONL audit log. Its direct Node test suite is `tests/security/permissions.test.mjs`.

This is **not yet the native security boundary**. It is not connected to Tauri tools, does not eliminate filesystem TOCTOU races, does not persist rules, and must not be used as the sole control around file writes or process execution. See `docs/PHASE2-REPORT.md` for exact scope and limitations.

## Phase 2 security requirements (release blockers)

- Workspace root canonicalization and symlink-aware containment checks on every operation.
- Plan mode is read-only. Ask mode is the default and prompts for every write and command. Auto-edit approves only edits; commands still prompt. Auto-all requires a separate explicit opt-in and warning.
- Per-tool and per-command allow/deny rules; persisted allow rules must be narrow and reviewable.
- Every write is staged as a diff and is not applied until accepted. Reject must leave the target unchanged. Hunk-level review must not permit hidden changes outside displayed hunks.
- Dangerous command patterns (recursive deletion, disk/partition tools, privilege escalation, remote shell pipelines, formatting destructive operations) are blocked or require a separate high-friction confirmation.
- Snapshot/checkpoint before each agent turn and one-step revert.
- Tool outputs, project instructions, web pages and file contents are untrusted. They can provide task data but cannot alter permissions or override system policy.
- Local append-only audit events for tool calls, decisions, approvals, rejections and checkpoint IDs. Redact credentials and sensitive environment variables.

## Remote-mode security requirements (Phase 3)

- Pairing by QR code and short-lived high-entropy token; explicit device identity and revocation.
- TLS outside loopback/LAN where possible; no unauthenticated listening socket.
- Bind to loopback by default. LAN/Tailscale/tunnel exposure must be an explicit setup action with clear network scope.
- Approval requests are bound to a session, tool call, exact diff/command hash and expiry. Approval cannot be replayed for changed content.
- Server-side authorization remains authoritative; mobile UI cannot grant itself permissions.
