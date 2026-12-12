# Architecture decisions

This document records durable product and engineering decisions. Update it when a decision changes; do not silently rewrite history.

## ADR-001 — Monorepo with a framework-independent TypeScript core

**Status:** Accepted

The agent domain, session model, provider contracts, configuration and storage interfaces live in workspace packages. The desktop React application is an adapter/presentation layer and must not be imported by the core. This makes the same conversation and provider logic reusable by Android, CLI and remote clients.

## ADR-002 — Tauri 2 for desktop

**Status:** Accepted

Tauri 2 provides native Windows, Linux and macOS packaging while keeping the interface in React/TypeScript. Rust is deliberately limited to privileged platform capabilities such as filesystem/process adapters and OS credential storage. Native Tauri builds route provider requests through the Rust-backed HTTP plugin so Android/WebView CORS does not block custom provider endpoints. The plugin scope allows HTTPS providers and loopback HTTP for local model servers; browser preview retains standard fetch and remains subject to CORS.

## ADR-003 — Tauri 2 mobile for the first Android client

**Status:** Accepted for planning; implementation begins in Phase 3.

Choose Tauri 2 mobile rather than a separate Kotlin/Compose UI initially. The required product differentiator is a shared TypeScript agent experience, provider stack, localization system and session model. A second UI implementation would duplicate the majority of Phase 1 and make feature parity harder to maintain. Native Android code will still be used where the platform requires it: Storage Access Framework (SAF) folder grants, Android Keystore integration, notification channels, app lock and explicit Termux integration.

This decision does **not** imply unrestricted filesystem access. Android local mode will operate only on SAF-granted document trees or an explicitly configured execution bridge. No shell will be executed from the app's private data directory. If Tauri mobile proves unable to meet the accessibility, lifecycle or F-Droid requirements in Phase 3, revisit this ADR with a measured prototype before considering Kotlin/Compose.

## ADR-004 — API keys are not part of ordinary settings persistence

**Status:** Accepted

Provider profiles stored in localStorage contain a secret reference only. The desktop key is stored using the OS credential service through the Rust `keyring` crate. In browser preview, secrets are memory-only and the UI warns about that limitation. Logs and exports must never include API keys. Android will use Android Keystore-backed encryption in Phase 3/4.

## ADR-005 — Native HTTP transport for Tauri builds

**Status:** Accepted

Tauri builds use the Rust-backed HTTP plugin for provider requests. This avoids WebView CORS failures while preserving the standard browser fetch path for web preview. The HTTP plugin is restricted to HTTPS origins and loopback HTTP for local model servers; authorization headers are enabled only for provider requests. This is a local transport and does not introduce a hosted broker or cloud dependency.

## ADR-006 — Chat-only is the only executable mode in Phase 1

**Status:** Accepted

The UI models `chat-only`, `local` and `remote` per session. Local and remote modes are shown as planned but are disabled until their tool sandbox and pairing protocols are implemented. The provider layer never executes model-suggested commands. This avoids implying that an agent can access a workspace before the permission engine exists.

## ADR-007 — Permission model precedes tool execution

**Status:** Accepted

Phase 2 must ship the path sandbox, permission engine, diff review and checkpoint model before enabling write or command tools. Tool output and project files are untrusted data and cannot modify permission state. Auto-all must require a distinct explicit opt-in and a persistent warning.

## ADR-008 — Localization uses i18next JSON resources

**Status:** Accepted

All UI copy is keyed through i18next. Persian and English are the initial complete locales. The key-check script compares every shipped locale to English and fails on missing or extra keys. RTL is applied at the document root; code, file paths, commands and diffs explicitly remain LTR.

## ADR-009 — No telemetry by default

**Status:** Accepted

Assis does not include analytics, crash-reporting SDKs, advertising or a hosted account requirement. Any future opt-in diagnostics must be separately documented, disabled by default and scrub secrets and workspace contents.

## ADR — Stage A: bounded presentation and user-selected attachments

**Status:** Proposed; runtime verification pending.

Use per-session IndexedDB records and debounced writes with legacy fallback, a virtual timeline and a sanitized Markdown worker. Keep model catalogs memory-only with bounded TTL, and require explicit model metadata before sending images. Only user-selected attachments are normalized locally and sent on the associated turn (or explicit retry); later requests omit their bytes. No native filesystem, shell or agent permissions are introduced. Browser/Android keys remain volatile pending a separate approved stage. The previous Android provider transport is intentionally unchanged.

## ADR — Stage C0 candidate: shared credential adapters and recovery

**Status:** Implemented in source, native/device validation pending. Keep the Android candidate warning.

The shared storage package exposes one SecretStore contract. Native desktop keeps OS keyring commands. Android registers an internal Kotlin Tauri plugin behind main-window application commands, uses one AES-GCM AndroidKeyStore key per alias, app-private no-backup ciphertext, random encryption IV and authenticated alias, with StrongBox preferred. Browser preview uses an IndexedDB non-extractable WebCrypto key and is explicitly weaker. It fails closed when IndexedDB/WebCrypto is unavailable. Memory stays unavailable in browser preview, and Android uses the same native SecretStore contract for its encryption key. The optional Android authentication prompt is currently an app-level gate, not a cryptographically user-auth-bound key; enrollment invalidation is not guaranteed. The settings file excludes keys, references and custom headers; import creates new IDs. Non-secret settings retain a local startup mirror with versioned IndexedDB snapshots; sessions migrate to schema 2 with a second per-session copy. System backup rules exclude app WebView and no-backup storage; use explicit settings export to transfer non-secret profiles. No new filesystem/shell/workspace grants or C1–C3 functionality are introduced.

## Final-candidate safety decisions

- Retain the original permission package policy and chat-only capability. A native adapter must satisfy the coordinator's atomic compare-and-swap contract before any write is enabled. No arbitrary command executor is enabled.
- New Android biometric-bound mode uses strong biometrics only, with an empty-store requirement for switching protection. Existing app-level gate is preserved without destructive automatic migration. Provider keys may be exported only with explicit opt-in and passphrase encryption, not in ordinary settings JSON. Memory and custom headers remain excluded.
- Ten additional locale dictionaries are machine-generated previews with explicit English fallback metadata; they are not complete translations.

## ADR — Phase 1 settings center redesign (2026-12-11)

Use a presentation-only category navigation with a shared provider draft, existing storage and existing native APIs. Keep provider save/error controls visible independently of the selected category; mount native review surfaces only when visible. Model-list discovery occurs when opening the model picker, reuses the bounded cache, and never requires a generation call. Preserve user-selected active providers during desktop environment profile refresh; do not change the explicit environment configuration contract. No new dependencies, storage format, permission grants or execution tools.

### Foreground chat-agent integration (2026-12-11)

The chat composer now offers an explicit provider-independent agent mode. JSON proposals are parsed by a strict shared protocol; platform adapters retain exact local reviews and native permission/identity checks. Returned contact records are not sent back to providers. Existing Android SAF and Windows single-file checkpoint paths remain the only in-place edit boundaries. The persistent mode preference grants no permissions and cannot authorize background execution.

### Settings grouping, agent mode in Settings, voice conversation (2026-12-12)

Settings categories are grouped (AI & conversation, Agent & device, App & data); conversation summary/budget controls moved from the voice category to a dedicated Chat category. Agent mode moved out of the chat composer into its own Settings category; one shared store (`useAgentMode`) keeps Settings and the chat in sync, and the composer shows only a compact status chip that opens that category. The chat gains a microphone button for a spoken conversation: one explicit "Allow once" review covers at most five listen → send → speak turns, every native capture keeps its 30-second bound, leaving the app, opening a dialog or pressing stop ends the session, replies are read as plain text (code and markup skipped, chunked to the native 1200-character limit, at most four chunks), and nothing is retried after an error. The previous dictation/read-aloud controls remain, collapsed under the composer.

## Assis rename, one-place permissions, update key
- App is named Assis (package id `com.forgeai.app` is kept so installs update in place); logo is a single letter A.
- Owner-approved: MANAGE_EXTERNAL_STORAGE ("all files") granted once in Settings → Permissions replaces per-folder pickers; the SAF flow remains a fallback. Reads, listing, find, create, mkdir and copy run without prompts; edit, move and delete keep a review.
- Chat happens only on the app's chat screen. The Quick Settings tile opens the app; the native overlay is no longer used.
- Update key: the release keystore is never committed. It lives in GitHub Actions secrets (ANDROID_KEYSTORE_BASE64, ANDROID_KEYSTORE_PASSWORD, ANDROID_KEY_ALIAS, ANDROID_KEY_PASSWORD) so every release is signed with the same key and installs over older ones.
