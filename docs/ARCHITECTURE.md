# Architecture

## Dependency direction

```text
Desktop React UI ─────┬────> Agent core / session types
                      ├────> Provider adapters
                      ├────> Config + storage interfaces
                      └────> i18n resources

CLI ──────────────────┬────> Agent core / session types
                      └────> Provider adapters

Phase 2 native adapters ───> filesystem / process / git capabilities
Phase 3 remote server ─────> agent core + providers + permission engine
Phase 3 Android UI ────────> same shared packages + SAF/Keystore adapters
```

`packages/core` owns domain types and session helpers. It must not import React, Tauri or provider-specific HTTP code. `packages/providers` implements the provider contract and returns normalized text/usage deltas. `packages/config` validates non-secret provider configuration. `packages/storage` defines persistence and secret-store boundaries. `packages/protocol` defines versioned messages for the future remote client.

## Provider request lifecycle

1. The UI resolves the provider profile attached to the active session.
2. The secret reference is resolved through the platform secret-store adapter.
3. The provider adapter applies the profile timeout and caller cancellation signal.
4. Provider-specific streaming events are normalized to `ChatDelta` events.
5. The UI appends text deltas to the assistant message and stores usage only when supplied by the provider.
6. Provider failures are mapped to stable error codes; localized UI copy is selected by code.

## Phase 1 boundaries

- Chat-only sessions are executable.
- The UI can create, search, rename, pin, delete and export sessions.
- Provider profiles can be saved and switched. Model discovery and connection checks are provider-dependent.
- API keys are stored in the OS credential service on desktop. Browser preview is memory-only.
- No filesystem, shell, git, MCP or remote pairing tool is enabled.

## Phase 2 partial implementation

`packages/permissions` contains a platform-independent policy kernel. It is intentionally not wired to the desktop UI or native filesystem/process execution. The only safe integration direction is:

```text
Desktop UI -> Core tool request -> Permission policy -> Tauri native adapter
                                             |
                                             +-> append-only audit event
```

The Tauri adapter must independently enforce workspace containment at the point of use, use race-resistant directory-handle operations, and reject any request that has not passed the current permission decision. The JavaScript path preflight must never be treated as a sandbox by itself.

## Future boundaries

- Phase 2 introduces a capability broker that is the only path to workspace access. All file paths are resolved relative to a user-selected root and checked after symlink resolution.
- Phase 3 introduces a token-paired WebSocket server. The server owns provider calls and tool execution; mobile is a thin client. Pairing tokens are short-lived and revocable.
- Android SAF grants are represented as scoped capabilities, not converted into unrestricted filesystem paths.
