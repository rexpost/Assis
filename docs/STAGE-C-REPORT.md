# Stage C report — C0 only

## Delivery and baseline

**C0 candidate; not verified or release-ready.** C1, C2, C3 and the final language expansion have not been started. The supplied `Assis-main (4).zip` was the main snapshot, not Stage B. Recovered the earlier full `Assis-stage-b-candidate.zip` from the user's library with its Git history (`a7b9a6672916734550eb3f697799de4284577346`). GitHub read access confirmed remote Stage B HEAD `000198da53856cee1f9d85a784ad6f1ce2d677aa`; inspected the intervening commits: lockfile removal/regeneration and two lint fixes. Applied both lint fixes to the recovered tree. The regenerated remote lockfile and those three remote commit objects are not present in the local archive. The GitHub integration denied branch creation (403) and direct git network access failed DNS resolution. The complete local ZIP therefore contains a branch named `stage-c-candidate` with the original local history and the C0 commit, not a byte-identical checkout of current remote HEAD. Do not force-push over the verified Stage B branch.

`package-lock.json`: the recovered copy was stale. Offline regeneration and install both failed (npm ENOTCACHED for fflate); removed the stale lockfile so existing CI bootstrap can regenerate it. No npm dependency was added in C0. Android Gradle adds AndroidX Biometric 1.1.0; Gradle resolution is unverified. `Cargo.lock` retained; no Rust dependency added. CLI mode remains 100755.

## Implementation present (runtime unverified)

- One shared SecretStore interface and native/browser adapters. Desktop commands retain the OS keyring; Android registers an internal Kotlin Tauri plugin behind main-window application commands. Per-alias non-exportable AES-256-GCM AndroidKeyStore keys, StrongBox preferred with explicit fallback, fresh random encryption IV, authenticated alias, atomic app-private no-backup ciphertext, set/get/delete/has. No filesystem/shell/workspace grants. Error codes for missing/invalidated keys, authentication cancellation and storage failure; localized replace/re-entry UI. Browser adapter uses non-extractable WebCrypto key and encrypted IndexedDB, fails closed if unavailable, and warns it is weaker.
- Optional Android device-authentication prompt via AndroidX BiometricPrompt (device credential fallback), setting stored natively. **Limitation:** gate is an app-level prompt; AES key is not cryptographically bound to authentication or biometric enrollment. A biometric enrollment change alone may not invalidate the key. Full biometric-bound-key invalidation/migration is not implemented. Actual missing/invalidated key and ciphertext authentication failure handling is implemented but unverified on device. Android authentication support on API 24–29 is unverified; unsupported prompts fail closed.
- Existing provider keys and Memory encryption key flow through SecretStore. Known legacy `profiles[].apiKey` migration writes to the profile alias before removing old settings fields; existing new credential is not overwritten. Original plaintext source remains if migration fails, and settings writes are blocked to prevent accidental loss. The actual Stage B Android volatile map cannot survive app-process termination or app upgrade; those old values cannot be recovered, and must be re-entered. No other persisted token format was found in the baseline. Authentication-like custom headers are rejected (also cookies); arbitrary user-entered secrets in ordinary text or non-obvious headers cannot be guaranteed to be detected. No new secret logging or export of credential fields.
- Versioned settings snapshots in IndexedDB with current/previous copies plus synchronous v1 localStorage startup mirror; legacy parsing and migration, storage persistence request and degraded notification. Sessions IDB schema v2 adds a second per-session copy, shorter async flush delay, and recovery of invalid records from the copy. Existing attachment/session and UI flows retained. Latest in-flight changes can still be lost on abrupt process kill before the transaction commits; corruption detection is structural, not comprehensive. Durable force-stop/update behavior is unverified.
- Settings export/import file without keys, secret refs, custom headers, or Memory. Imports as new profile IDs to prevent credential reuse. Android backup rules exclude no-backup and WebView storage for cloud backup/device transfer; explicit export is the transfer route. Optional passphrase-encrypted export **not implemented**. Actual Android file export/import is unverified.
- Android Memory uses the same native SecretStore, existing CRUD/approval/rejection/export/toggle/forget UI; prevent silent replacement on missing encryption key and block editing after failed read. Browser Memory remains disabled. Android warnings remain, updated to reflect unverified candidate status rather than claiming verified protection or Android Memory availability. Chat-only wording not changed.
- Existing i18n and Vite prebundle config preserved; new EN/FA strings and Tauri core subpath added. Existing permission package unchanged.

## Tests actually run

- `node scripts/check-i18n.mjs`: passed, 314 keys each in EN and FA.
- `node --test tests/security/*.test.mjs tests/build/*.test.mjs`: passed 19/19, including generated fixture checks for Kotlin source copying, Rust registration text, Gradle dependency, biometric permission and backup rules. Ran with the preexisting lockfile before removing it; the static HTTP-lock test needs a regenerated lockfile to rerun. These tests do not compile the Kotlin/Rust plugin.
- TypeScript `transpileModule` syntax check for 23 changed TS/TSX files: passed. Not full typecheck.
- Isolated strict TypeScript 5.8.3 compile of the shared storage package using a temporary path-mapped tsconfig: passed. Executed independent Node assertions against compiled output: mocked native CRUD/has/alias isolation, known legacy API key migration, schema version rejection, error mapping and fail-closed browser without IndexedDB: passed. No actual OS keyring or Android Keystore was exercised.
- `git diff --check`: passed; CLI executable mode verified.
- `npm install --package-lock-only --offline --ignore-scripts --no-audit --no-fund` and `npm ci --offline --ignore-scripts --no-audit --no-fund`: blocked by uncached fflate. `npm run typecheck`: blocked by missing `node`, `vite/client`, `vitest/globals` type packages.

## Unverified / not run

Full npm install/lock regeneration, ESLint, full workspace typecheck, Vitest suite (including new `stage-c-storage.test.ts`), Vite production build, Playwright E2E (including new `stage-c-storage.spec.ts`, parallel execution and stress tests), actual browser IndexedDB encryption/decryption, IDB migration/rollback/corruption and profile persistence across reload; native Rust/Kotlin compilation, Gradle dependency resolution, APK installation, native plugin IPC, Android Keystore/StrongBox, random IV/device credential/biometric runtime, actual key invalidation and re-entry, all Memory runtime paths, force-stop/app upgrade/reboot, backup/restore/device transfer and Android file picker/download, desktop OS keyring regression, actual provider requests, release CI and real-device validation. No CI-green claim for C0. The optional biometric cryptographic binding and optional encrypted backup are incomplete as described above. Keep the candidate warning until verified. See `docs/ANDROID-STORAGE-TEST.md`.

## Exact verification commands

Run from repository root with network and Node 22. Regenerate the missing npm lockfile first.

```bash
npm install --package-lock-only --ignore-scripts --no-audit --no-fund
npm ci --no-audit --no-fund
npm run i18n:check
npm run lint
npm run typecheck
npm test
npm test -- tests/unit/stage-c-storage.test.ts tests/unit/config-storage.test.ts tests/unit/capabilities.test.ts tests/unit/memory-policy.test.ts
node --test tests/security/*.test.mjs tests/build/*.test.mjs
npm run build
npx playwright install chromium
npm run test:e2e -- --workers=2
npm run test:e2e -- tests/e2e/stage-c-storage.spec.ts --workers=2
npm run tauri:android:init -w @forge-ai/desktop
node scripts/configure-android-project.mjs
npm run tauri:android:build -w @forge-ai/desktop -- --debug --apk
npm run build:desktop
```

Then use `docs/ANDROID-STORAGE-TEST.md` for every manual Android item and run the existing Release workflow against a correctly integrated C0 branch. For the actual remote history, fetch `origin/stage-b-candidate` and cherry-pick the C0 commit onto a new local branch from that ref; review the known lockfile deletion (keep the remote regenerated lockfile if unchanged) and resolve any overlapping baseline lint edits. The ZIP is a complete repo, not a patch. Do not claim C0 complete or remove warnings until gates and device tests pass.
