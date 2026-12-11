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
