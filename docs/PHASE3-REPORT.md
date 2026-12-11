# Phase 3 — CI optimization and verification report

Date: 2026-12-11. Input: `Assis-Phase2-Agent.zip` (266 source files; no `.git`).

**Status: source-level Phase 3 CI/test changes delivered. Native release and full functional acceptance remain unverified.** This is not a claim that the outstanding Phase 2 requirements have been completed.

## Changes

- Reduced three workflow files to two. CI runs automatically on PRs and main code pushes, or manually. Release is manual only on main: no native build on a main push or tag push. `verify_only` defaults to true; set it explicitly to false to publish, using a fresh synchronized version. The reusable quality gate is retained and runs once per release, not separately inside each platform build.
- Removed `cleanup.yml` and the post-publication cleanup job. Temporary artifacts already expire after two days. The automatic deletion of older workflow runs is removed; CI no longer needs `actions: write`. Published release assets are unaffected. The old pushed-tag rollback job is no longer reachable under manual-only triggers; its helper and transaction regression tests remain available. Manual publication retains its rollback trap and tag/release overwrite protection.
- Removed the unused npm cache setup in release preflight. Explicitly point Rust caches to `apps/desktop/src-tauri -> target`; retain npm and Gradle caches and bounded download retries. Each native OS still requires its own npm install and Tauri build. Preserve Windows NSIS/MSI, Android APK/AAB, all configured target architectures, signing validation, SDK/Gradle lint, Rust native selected-file tests, and exact artifact checksums.
- `npm run test:host` runs security, build regression and isolated TypeScript policy suites together on Node 22. Consolidated the encrypted-backup suite into `tests/isolated/crypto-languages.test.mjs`: the old isolated smoke and eight Vitest tests overlapped. All distinct assertions (including both encrypt and decrypt KDF bounds, no plaintext, malformed inputs, salt/IV uniqueness, wrong passphrase and tamper rejection) remain. Deleted only the now-redundant `tests/unit/encrypted-backup.test.ts`. Existing `npm run test:security` remains available for targeted security checks.
- All 16 screenshot scenarios are retained, but `npm run test:visual` or manual CI `visual_audit=true` now runs them on demand. Functional E2E tests remain in the default quality gate. The visual fixture intercepts automatic model discovery. The old static CSS regression now checks the actual Phase 1 scrollable settings layout and one-column mobile form. Added a foreground agent step-budget regression covering exact approvals/execution and invalid bounds.
- Both lockfiles and every application source, shipped asset, permission definition and native plugin from Phase 2 remain byte-for-byte unchanged. No capability or user-data schema changes, new dependency, secret, or generated native project. Executable file modes are preserved. No Git history was present in the input; no history is fabricated.

## Verification actually performed

| Check | Result |
|---|---|
| `npm run test:host` (Node 22.16.0) | PASS: 134 tests, 0 failures, 0 skipped (85 security + 35 build + 14 isolated). Includes offline release transaction fixtures, not a real GitHub publish. |
| `bash scripts/test-android-policies.sh` | PASS: all six pure JVM Kotlin policy suites (not Android framework compilation). |
| `node scripts/check-i18n.mjs` | PASS: 12 locales, 591 keys each, parity, placeholders and plural checks. Human translation review remains required for preview locales. |
| `node scripts/version.mjs check` | PASS: 0.1.0, Android versionCode 1000; synchronized manifests and lockfiles. |
| Global TypeScript syntax transpilation | PASS: 91 TS/TSX/MTS implementation/test/config source files, no syntax diagnostics; not semantic type checking. |
| Node VM module parse | PASS: 57 JS/MJS files, no syntax errors. |
| YAML parse, duplicate keys, referenced job names and local workflow paths | PASS for both workflow files. Explicit Bash workflow steps and all scripts/*.sh pass `bash -n`. This is not hosted Actions schema validation or execution. |
| Source preservation | All baseline files preserved except the removed cleanup workflow and migrated duplicate backup test; both lockfiles byte-identical; executable modes unchanged. |

## Blocked / unverified

- `npm ci --offline --no-audit --no-fund`: blocked by ENOTCACHED for Vite 6.4.6. A direct registry connectivity check returned DNS resolution failure. Dependency versions and lockfiles were not changed to bypass the error.
- `npm run lint`, `npm test`, `npm run typecheck`, `npm run build`, `npm run test:e2e`: attempted, blocked by missing project ESLint/Vitest/Vite/Node type dependencies and correct Playwright CLI. Optional visual suite also unverified. No assertion weakened to claim green CI.
- Rust compilation and Windows native tests, native Android compilation/SDK API linkage/Gradle lint, actual installer signing/version validation, GitHub Actions schema execution, cache hit rates, hosted publication, and real-device visual, telephony, storage, voice, provider and persistence acceptance are **unverified**. No Rust toolchain, Android SDK jar, or browser dependencies were available here. No APK/EXE was built.
- Prior Phase 2 limitations still apply: full multi-file Codex-class desktop agent, general sandboxed terminal/build execution, complete Git mutations, persistent task resumption, direct contact update/delete and full device coverage are not implemented. See the latest dated section of `PHASE2-REPORT.md`. This phase does not expand permissions or fill those gaps. Never treat a syntax check or a ZIP as proof that a native operation works.

## Next verification on the real repository

Import the source files into a clean clone (including the two intended deletions), review and commit to main, then run CI. The current archive has no `.git` and does not replace the real history. For non-publishing installer verification use Actions > Release > Run workflow, branch main, version `0.1.0`, `verify_only=true` (or the corresponding `gh workflow run release.yml --ref main -f version=0.1.0 -f verify_only=true`). Download `verified-native-installers` only after successful native jobs and inspect its checksums. Run the existing physical-device acceptance cases, including all new Phase 2 foreground commands. Only consider publication after those checks pass and remaining required functionality is delivered. See `RELEASING.md` for the updated workflow and `ANDROID-AGENT-TEST.md` for device checks.
