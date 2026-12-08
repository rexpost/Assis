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
