# Stage A report — source candidate, not release verified

Base: `816d153f8cfd9fbaa415fdf83790af4a2779efe3` (`fix/android-native-network-rtl`). The four patches were authored and committed in a reconstructed local working tree, not the live remote or the user's phone. Existing touched files were checked against the remote reference. Phase 2 report and roadmap were reviewed. The real agent is still incomplete; Stage B/C are out of scope. No changes to `packages/permissions`, existing HTTP transport helper, or Tauri capability grants.

## Candidate implementation

- A1: virtual timeline, memoized message rendering, sanitized Markdown worker with bounded cache and lazy highlighting, batched streaming, per-session debounced IndexedDB persistence with legacy fallback, lazy panels, mobile layout and reduced motion. Benchmark harness uses 200 existing messages, 160 synthetic SSE chunks, 5 fresh runs per language, 390x844 Chromium and 4x CPU throttle. No baseline metrics invented. First paint target <1500ms, input proxy <50ms, target 60fps (57fps gate). Measurements are proxies, not physical-device proof.
- A2: profile edit/create/duplicate/delete/reorder/default; masked stored-key placeholder, replace/remove without revealing old key, unsaved confirmation, validation, real short generation probe. New endpoints cannot silently reuse the saved key; external plain HTTP with a key is refused. Browser/Android keys remain memory-only. No Keystore work in Stage A.
- A3: searchable model listing, per-chat or profile choice, favorites/recents, manual name, bounded in-memory TTL cache (5 min, 12 profiles, 2000 rows per profile), refresh and localized errors. Capability metadata is explicit or unknown. Provider-specific paging beyond the first response is not implemented. Catalog cache is not persisted between launches.
- A4: file selection, draft chips/removal, drag-drop/paste, gallery/camera HTML input, bounded text/code/CSV, PDF text, DOCX and XLSX cached-value extraction; workers for document parsing; JPEG compression, vision capability check, provider-specific image formats. Records store normalized content once in local IndexedDB, referenced by ID, sent only on the associated turn or retry. Later turns omit attachment payloads; there is no attachment retrieval agent. Original documents are not retained, scanned PDF OCR is not provided, spreadsheet formulas are not executed, and extraction is intentionally bounded. 12 MiB input/file, 5 files, 6 MiB normalized total, estimated text budget 16000 tokens, local store 64 MiB. No arbitrary filesystem or execution privileges. Unknown vision metadata blocks images rather than guessing.

## Checks actually run in authoring environment

- Read current Phase 2 report and roadmap through GitHub.
- Base archive independent security/build checks: 14 passed. Reconstructed latest source candidate direct Node security/build checks: 17 passed, 1 failed because the reconstructed archive has no `package-lock.json`; not a green full suite. Actual remote has a lockfile.
- Four sequential patch applications on an independent reconstructed fixture: passed. `git diff --check` passed. Locale parity after each patch: 183, 206, 226, 245 keys in both en/fa.
- Syntax-only TypeScript transpilation: 41 changed TS/TSX files passed. Not a full typecheck.
- Independent dependency-free smoke assertions passed: token batching, attachment classification/limits, OpenAI/Anthropic/Gemini wire shapes, model cache expiry, explicit capability metadata.
- Benchmark JS syntax: passed. No actual benchmark values obtained.

## Unverified / blocked / incomplete

- Actual base lint, typecheck, Vitest, Vite build, dependency install and package-lock regeneration: unavailable dependencies and DNS/npm access in authoring environment. The full baseline gate was not satisfied here; therefore these patches are a source candidate, not a release. The supplied verifier runs baseline checks and profiling *before* applying any production patch in the actual repository, then stops at any failure.
- All dependency-based unit tests, Playwright tests, performance before/after, budgets, package vulnerability/dependency audit, actual native Windows/Android builds and installed device runtime are unverified here. The included browser tests use mocked responses, not a live API.
- Android physical keyboard/insets/SAF picker/gallery/camera, Windows drag-drop and clipboard, all real provider endpoints, FreeModel reconnection, real cancellation/retry, PDF/Office parsing fixtures and native WebView worker support: unverified. HTML file inputs depend on the platform WebView chooser; no separate native SAF/camera plugin added. No guarantee of full model listing or vision metadata when provider omits it.
- Data durability under sudden process termination, legacy fallback merge behavior after deletion, recovery of orphan attachment blobs, full accessibility and native RTL/device layout: unverified. Debounced writes may lose the last in-flight changes if killed. File names and normalized content remain local until send and are not encrypted by this stage.
- No direct commits or push to the user's GitHub: prior integration writes denied (403). Four local patch commits do not imply remote publication.

## Acceptance rule

No claim of a completed or working release until real CI and on-device/live-provider acceptance pass. Do not weaken existing permission tests, relax performance budgets to make the gate green, or change Android transport merely to pass mocks. Only a fully successful automated verifier emits a candidate Git bundle. Physical tests remain separate and must be recorded before release.

## Benchmark correction

Run 48250243414 failed during baseline keyboard automation. Replaced locator typing with individual keyboard events. Syntax and isolated Chromium test passed with 25/25 samples at 4x CPU throttle. Full repository benchmark remains unverified.

## Run 48251612823

Baseline typing passed; stream completion timed out. Added keyboard submission and HTTP diagnostics. Full benchmark and Stage A remain unverified.

## Actual verifier results


Baseline corrected with guarded language updates, memoized messages and batched streaming before measurement.
- Base lint/typecheck/unit/i18n/build/security checks: passed.
- Baseline benchmark: completed; see baseline.json and baseline.md.
- A1: patch, lint/typecheck/unit/i18n/build/security and browser suite passed.
- A1 synthetic performance regression gate: passed.
- A2: patch, lint/typecheck/unit/i18n/build/security and browser suite passed.
- A3: patch, lint/typecheck/unit/i18n/build/security and browser suite passed.
- A4: patch, lint/typecheck/unit/i18n/build/security and browser suite passed.
- A4 final synthetic performance and layout budgets: passed.
