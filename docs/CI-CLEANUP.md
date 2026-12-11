# CI audit and cost control — Phase 3

Current workflow layout supersedes the historical decisions below:

- `ci.yml`: PRs and main pushes run frontend checks, a consolidated Node host suite, JVM Android policies and functional browser regressions. Manual dispatch also offers `visual_audit=true` to capture the 16 visual combinations. The screenshot matrix is no longer in every CI or release run. The same quality workflow is called once by manual Release.
- `release.yml`: manual dispatch only on main. `verify_only=true` defaults to producing checked installers without publishing. `verify_only=false` explicitly enables publication. Native lint, Rust Windows tests, signing, version checks, asset digests and release safeguards remain. Node cache was removed from preflight because it installs no dependencies; Cargo caches now explicitly target the actual Tauri workspace. Native jobs still install dependencies once per OS because their toolchains and native npm modules differ.
- `cleanup.yml` removed: the built-in two-day artifact retention replaces automatic artifact deletion. CI run history is no longer automatically deleted. No `actions: write` permission remains in workflows.
- The duplicate isolated and Vitest encrypted-backup tests now live in `tests/isolated/crypto-languages.test.mjs`. Every distinct assertion remains; the host suite runs once. The existing mobile CSS regression now checks the actual Phase 1 settings layout rather than the unused old selector.

See `PHASE3-REPORT.md` for current verification and limitations. The entries below describe prior states, not the current triggers.

---

# CI audit and cost control

## Removed / consolidated

- `ci.yml`: removed the branch-wide lockfile bootstrap job (both lockfiles are tracked; a missing lockfile is now a failure, not an automatic write to a branch). Removed Rust setup and Cargo cache from the frontend-only quality job, which did not invoke Cargo. PRs and main pushes only; Markdown/docs-only changes ignored. Existing lint/typecheck/unit/security/Android-preparation/i18n/Vite checks are preserved; added the complete Playwright suite once, including visual audits.
- `release.yml`: removed duplicated frontend quality checks and explicit Vite builds on both Windows and Android (the Tauri `beforeBuildCommand` already builds the frontend). Retained both Windows NSIS and MSI, Android APK and optional AAB, and all signing checks. A single quality gate before the release builds is provided in the following release commit. npm lockfile regeneration fallback removed; tracked lockfile is authoritative. npm, Cargo and Gradle caching and transient download retries are configured; compilation errors are not intentionally retried. Temporary artifact retention is two days.
- `agent-finish.yml` and its only referenced input `docs/AGENT-TASK.md`: obsolete multi-hour automated self-edit/retry workflow; it could force-push a branch even after a failed gate. Removed rather than carry forward. No test source files or shipped target architectures were removed.
- `cleanup.yml`: weekly/manual/reusable cleanup snapshots run pages before deletion, retains latest five runs per workflow, never deletes active/current runs, removes expired Actions artifacts. It uses the repository token with `actions: write` only and never calls release asset APIs. API pagination limits or repository policies may limit cleanup; rerun if necessary. Published release assets are preserved independently.

## Verification

Workflow syntax and script behavior must still be verified on GitHub Actions. Docs-only path filtering can leave a required branch-protection check pending if the repository requires that check on every PR; review repository policy before enabling that requirement. No native build or Playwright verification was available locally.

Follow-up: the existing five pure JVM Android policy suites now run once in the normal quality job and once in release preflight (no emulator/native build). Those jobs use the explicit `ubuntu-24.04` image with preinstalled Kotlin and JDK, avoiding a compiler download and the moving `ubuntu-latest` alias. The remaining runner labels are unchanged. The release publish checkout now needs full history for commit-range notes. The Node build suite also includes offline release transaction tests. No existing test was removed.

The release workflow also offers manual `verify_only` mode. It uses the same native build jobs, adds a real SDK/Gradle lint gate and checks the combined artifacts without creating a tag or release. No heavy native jobs were added to normal CI; no tests were removed. The extra verification artifact expires after two days.
