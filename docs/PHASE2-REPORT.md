# Phase 2 delivery report

**Date:** 2026-12-08  
**Status:** **Partial security foundation delivered; Phase 2 is not complete and is not release-ready.**

## What is included in this delivery

### Security policy kernel

Added `packages/permissions` as a dependency-free ESM package. It contains:

- Workspace path validation for parent traversal, absolute paths outside the workspace, UNC/device paths, drive-relative paths, Windows reserved names, alternate data streams, trailing dots/spaces, and case-insensitive name collisions.
- `realpath` checks for existing path components and symlink/junction escape detection.
- Permission modes `plan`, `ask`, `auto-edit`, and `auto-all`.
- A separate explicit opt-in requirement before entering `auto-all`.
- Workspace-scoped allow/deny rule evaluation, with deny rules taking precedence.
- A conservative command-chain scanner that recognizes chained commands, pipelines, quoting and common dangerous commands.
- Fail-closed handling for unsupported shell syntax, command substitution, subshells and redirections.
- Dangerous-command policies for recursive force deletion, disk/format/registry tools and remote-content-to-interpreter pipelines; privilege escalation and force-push operations require confirmation.
- Local JSONL audit events with key-based and pattern-based secret redaction, a SHA-256 hash chain, and a verifier.

### Tests executed

The following command was run successfully on Node.js `v22.16.0`:

```bash
node --test tests/security/*.test.mjs
```

Result: **11 tests passed, 0 failed**. The tests cover traversal, outside-root absolute paths, UNC and Windows reserved paths, symlink escape, in-root symlinks, case-collision handling, permission modes, workspace-scoped deny rules, chained commands, dangerous command parsing, shell constructs rejected by the parser, audit redaction and tamper detection.

The locale parity check also passed: `en` and `fa` each contain 178 keys.

## What is not implemented or verified

The following Phase 2 requirements are **not delivered**:

- Tauri/Rust native workspace adapters and OS-level sandboxing.
- Race-free filesystem operations using directory handles / `openat`-style APIs. The JavaScript path guard is a preflight check and cannot by itself eliminate time-of-check/time-of-use races.
- Persistent storage and UI for workspace-scoped allow/deny rules.
- The full `packages/tools` implementation: file read/list/glob/grep, staged write/edit with unified diffs, process execution, Git operations, and VS Code integration.
- A streamed, cancellable, timeout-limited native command runner.
- Native process isolation and command execution.
- Agent loop, native function calling, prompt-based fallback, cancellation, repetition detection, plan/TODO tracking, `AGENTS.md` handling, context compaction and automatic checkpoints/revert.
- Desktop workspace picker, file tree, read-only viewer, Git panel, tool cards, permission dialogs, per-hunk diff review, plan panel and audit viewer.
- Playwright approval/rejection E2E tests.
- Full project lint, typecheck, Vitest suite, Vite build, or Tauri build.

## Safety posture

No real file-write, shell, Git-mutation or agent execution capability is enabled by this delivery. Do not connect this policy kernel to a native executor until the native adapter enforces containment at the point of use, validates every operation, and has dedicated cross-platform tests. Keep local agent mode disabled until those controls are complete.

## Important limitations of the delivered kernel

- The command scanner is deliberately conservative; it is not a complete parser for Bash, PowerShell, CMD or other shells. Unsupported constructs are blocked rather than interpreted.
- The path guard checks filesystem state at validation time. A native adapter must defend against races between validation and file access.
- The audit log is hash-chained and opened in append mode, but it is not tamper-proof against a local administrator or a process able to rewrite the file. It is not a substitute for OS-level append-only storage.
- The audit append operation does not currently coordinate concurrent writers across processes.
- Permission rules are evaluated from in-memory state; durable workspace-scoped persistence and a user-facing “Always allow this” workflow are not included.

## Manual verification instructions

See [`docs/DELIVERY-TESTS.md`](./DELIVERY-TESTS.md) for exact commands and manual checks for the delivered policy kernel, plus the commands required to retry the blocked Phase 1 checks.

## Release decision

**Do not release Phase 2 as a real coding agent yet.** This archive is a useful security-policy starting point, not a completed desktop coding agent. Complete the missing native boundary, tools, agent loop, UI and full test matrix before enabling any workspace mutation or command execution.

## Final-candidate follow-up (partial)

The host-side `agent-session.mjs` coordinator adds separated tool/review surfaces, bounded staged edits, single-use approvals, per-hunk selection, stale-content compare-and-swap and explicit undo. Its in-memory adapter fixture passed Node security tests. This is not a native adapter, durable audit/checkpoint store, agent loop or runnable workspace implementation. `tool-output.mjs` adds bounded text/search, ranges, hash markers and an isolated LRU; the LRU is not wired to real workspace I/O. The original safety release decision remains unchanged.

## Foreground read-only Linux follow-up

A descriptor-rooted Linux read/list adapter and an opt-in CLI read agent now exercise the existing permission kernel in Plan mode. The strict JSON tool protocol permits only list, range-read and literal single-file search. Every call is explicitly reviewed; the actual folder is pinned before confirmation. The new tests cover symlink rejection, traversal, root replacement, bounded I/O, approval/denial, cancellation, repeated calls, terminal escaping and a real private hash-chained audit with a mocked provider. No native desktop/Android mutation or command runner is exposed. Windows and Android containment, full UI, remote pairing, atomic native CAS and full CI/device acceptance remain required before release. See the latest follow-up in STAGE-C-REPORT.md.

## Read-only Android candidate follow-up

The shared strict read-agent protocol and permission evaluator are now usable in the Android WebView without Node APIs. The separate Settings assistant uses Plan mode and exact human approval for each list/read/search action, with a second native SAF boundary, bounded outputs and metadata-only audit. Manual browsing is local-only; an explicitly approved agent read may transfer content to the configured provider. No native writes, execution, remote pairing or device tools are implemented here. Android plugin compilation, real-device confirmation, provider integration and E2E are **unverified**. This does not complete Phase 2.

## Private-copy edit agent follow-up

The opt-in Linux interactive CLI `--edit-copy` now runs the strict model tool loop in Ask mode, stages edits on a bounded private memory overlay, shows the exact old and new text per hunk, and requires a separate export decision after optional reverse-order checkpoint undo. It can write actual changed copies into a fresh private directory without overwriting existing source files. A source hash recheck rejects already-stale exports. This is intentionally not an in-place native filesystem CAS, Windows/Android executor, or a full desktop UI. The default CLI workspace and Android protocol remain read-only. See the latest STAGE-C-REPORT entry for the executed tests and unresolved acceptance gates.


## Observed-version hunk review and Android private-copy follow-up

Shared edit staging now requires an exact SHA-256 version and UTF-16 hunk offsets within a complete previously delivered read for that version. Truncated results do not authorize an edit; mutations invalidate observed ranges. The shared text policy rejects malformed Unicode and preserves original line endings and BOM. Local CLI and one-file SAF private overlays use per-hunk review, bounded tool output, metadata audit and explicit reverse undo. The Android Settings editor adds a separately confirmed, native-verified export to a new empty local document selected by the system picker, not an in-place source rewrite. General multi-file native writes, atomic provider CAS, unrestricted sandboxed command execution and full desktop/device agent integration remain incomplete. See the latest STAGE-C-REPORT entry and Android acceptance checklist.

## Optional Linux command sandbox follow-up

The new explicit `--edit-copy-sandbox` mode adds reviewed argv-based commands against a private read-only snapshot of 1–8 already observed, version-pinned text files. Existing command inspection and Ask permission checks are retained. The trusted rootless Bubblewrap path requires an isolation probe before any model-requested command, and never falls back to unsandboxed execution. It does not expose the original workspace, network, host home or credentials, but root-administered system program directories are visible. It is not a full desktop/Windows/Android execution implementation. Portable parsing, snapshot and approval tests passed; the actual Linux sandbox acceptance test is unverified in the current root container without Bubblewrap. See STAGE-C-REPORT.md for exact commands, resource limits and limitations.

## Permission and Node audit integrity follow-up

Dangerous requests now require fresh confirmation even with an allow rule or Auto-all; invalid risk, state and rule values fail closed. Private session audit appenders serialize, reject cooperating concurrent cross-process writers and verify the full bounded chain before appending. Malformed/torn records, unsafe file destinations and size violations stop logging rather than being silently repaired. These changes do not deliver persistent permission-rule management or a native audit UI. See STAGE-C-REPORT.md for tests and trust/recovery limitations.


## Desktop remote workspace follow-up

The native desktop Settings UI now exposes the existing read-only remote workspace and model loop with an explicit HTTPS pairing and separate local/host review. The authenticated host audit accepts bounded, validated client metadata, identified separately from real host operations; Android local audit remains intact. The TLS host/client and manual-review tests passed, including denial, bad metadata and stale session replacement. No local desktop native mutation or general command runner is exposed. This does not complete Phase 2; see the consolidated STAGE-C-REPORT.md for the outstanding requirements and verification.

## Foreground chat-agent delivery — 2026-12-11

**Status: implemented subset; not complete and not release-verified.** This update starts from `Assis-Phase1-Redesign.zip`. Existing UI, storage, permissions, CLI modes, tests, and CI workflows are retained. The source archive contained no `.git` directory, so no Git history is fabricated.

### New implementation

- A visible agent mode in the Android and Windows chat composer, with provider-independent JSON proposals and exact-schema validation, maximum eight model steps, approval per operation, repeat detection, cancellation checks, stop on ambiguous native failures, and per-step transcript persistence. The mode preference survives model/provider changes and app restart. Active runs do not silently resume after interruption or change of model.
- Android: native local SAF project folder listing and bounded UTF-8 reads; create files and subdirectories without replacing existing files; copy bounded files; move/rename through the existing journal/ticket mechanism; individually reviewed file deletion with current SHA-256 comparison. Create/copy verify destination identity and content; no directory deletion is exposed. In-place editing uses the existing separate SAF selection, exact observed version, full before/after review, original-file picker, single-use ticket, native checkpoint and verification. It requires the same folder selected for editing, and the edit is terminal for that run.
- Android: contact discovery via the real Contacts provider and OS permission, without an app-specific address book. Local contact results are displayed locally, not supplied to the model. A unique named contact can be called using the existing native two-stage direct-call review. Number-only dialer handoff and native add-contact editor are available; an editor handoff does not claim that a contact was saved. End-call uses the public `TelecomManager.endCall()` API on API 28+, with a separate runtime permission request, explicit confirmation and actual boolean result. The API is deprecated from API 29; device support is not guaranteed. No emergency call termination, no restricted API or accessibility bypass.
- Approved Android voice capture can submit the same command path when agent mode is active and the composer is empty. Existing push-to-talk and bounded foreground controls remain. Manual text and voice commands share the exact same approval path.
- Windows: chat agent for one file explicitly selected with the existing Windows file picker and exclusive handle. Read, exact-version edit and recovery use the existing native implementation. Switching models does not clear selection; leaving agent mode releases the file handle. Reopening the app requires choosing the file again.
- All new UI strings added to the 12 supported locales. Human translation review remains required for languages marked in the existing locale review metadata. No new dependencies or lockfile changes.

### Executed verification

- Baseline Node security tests: 80/80 passed.
- Final Node security tests: 84/84 passed (four new protocol/approval/loop cases). No test removed or relaxed.
- `node scripts/check-i18n.mjs`: all 12 locales, 591 keys each, parity/placeholder/plural checks passed.
- `bash scripts/test-android-policies.sh`: all six pure Kotlin policy suites passed. This is **not** compilation of native Android plugins or device execution.
- Global TypeScript `transpileModule`: no syntax diagnostics in changed TS/TSX files. Isolated strict semantic check of `deviceAgent.ts` plus real protocol declarations and workspace types, with stubs for unavailable Tauri/i18n modules: zero diagnostics. This is **not** full project type checking.
- Android project generator JavaScript syntax checked.
- `npm ci --offline --ignore-scripts --no-audit --no-fund`: blocked by uncached Vite tarball (`ENOTCACHED`). `npm run typecheck`: blocked by missing node, Vite and Vitest type definitions. Full npm lint, test, E2E, Vite build, Tauri/Rust build, Android compilation, real-device telephony/SAF and real provider execution are **unverified**. No SDK `android.jar` or Rust compiler was available here. No claim of CI-green or installable binary.

### Remaining Phase 2 requirements / limitations

- Full Codex/Claude Code-style multi-file desktop project agent, arbitrary sandboxed terminal/build/test/dependency installation on Android/Windows, Git mutations, full project-wide search and persistent resumable task execution are **not implemented** by this update. Existing limited CLI sandbox and Termux diagnostics remain intact.
- Automatic contact update/delete and direct contact creation without the OS contact editor, installed-app launching, full-device/global file access, and background device actions are **not implemented**. Native Android security/SAF limits remain enforced. The user must grant a directory through the system picker; app-private/protected folders are not accessible. Direct call/end-call require Android permission and foreground focus; device availability must be tested.
- File deletion is permanent (explicit review); existing native move/edit recovery mechanisms remain, but universal rollback of every tool action is not implemented. SAF does not provide an atomic compare-and-swap against non-cooperating writers. If creation/copy fails after creating a destination, a partial new file may remain; review the device state before repeating an action. Large/binary reads, large copy/delete agent actions, directory deletion, combined move+rename, and edited files with unresolved prior checkpoints are restricted. No privilege bypass.
- Provider responses must comply with the validated JSON fallback; native provider function calling is not implemented. Contact queries are user-supplied; returned address-book data remains local. Approved file data is sent to the configured provider, and chat transcript persistence is unchanged. No unrestricted background listener, call recording, or automatic task restart.

This is a full repository source archive, not a fully verified Phase 2 completion. Do not label it release-ready until native builds and device acceptance pass and the remaining requirements are delivered. Phase 3 workflow and test pruning has not been performed.

## Contacts write, app launch and file search — 2026-12-11 (unverified native code)

Added to the shared foreground tool protocol, Android plugin and Rust allow-list: `update_contact`, `delete_contact` (WRITE_CONTACTS requested only at first use; unique contact with exactly one phone row and exact name/number re-check natively; per-action confirmation; post-write verification), `open_app` (launcher apps only through a `<queries>` launcher intent, no QUERY_ALL_PACKAGES; own package excluded; unique match plus confirmation) and `find_files` (bounded breadth-first name search inside the selected SAF tree; paths are returned to the model like `list`, so the same transfer notice applies).
Executed: `npm run test:host` (136 pass, includes new schema/denial tests and manifest assertions) and `node scripts/check-i18n.mjs` (12 locales, 598 keys). **Not executed:** Kotlin/Rust compilation, TypeScript typecheck/lint/build, Android runtime behaviour (contact providers differ by account type; synced read-only accounts may refuse writes). Still not implemented: terminal/build/test execution, Git mutations, persistent task resume, directory deletion, whole-device file search, Android roles.
