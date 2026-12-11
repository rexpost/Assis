# Stage C — final-candidate delivery report

**Date:** 2026-12-10
**Status: PARTIAL, NOT RELEASE-READY.**

## Consolidated candidate status — latest (supersedes historical tables below)

**114 Node tests and all six pure JVM Android policy suites passed.** The 12 locale dictionaries have 536 keys each, with interpolation/plural parity and zero declared English fallbacks; ten dictionaries still need human review. The desktop Settings UI now includes the same explicitly paired, read-only remote workspace and agent used on Android. No native release or remote `main` update has occurred.

| Requested item | Current implementation | Outstanding / unverified |
|---|---|---|
| 1 — credentials | Auth-bound Android Keystore mode, CryptoObject prompt, encrypted opt-in credential backup with authenticated encryption and bounded KDF | No automatic credential/Memory migration; real Keystore, invalidation, Android framework and import/export tests unverified. |
| 2 — agent core | Shared strict tool loop, Linux descriptor-rooted reads, versioned staged edits with per-hunk review, private-copy export, undo, permission modes, bounded audit chain, optional diagnostics/rootless sandbox; desktop remote read-only UI | General native in-place edits, full desktop/Windows command runner, persistent scoped permission editor, complete desktop agent UI and Phase 2 requirements not delivered. Real Bubblewrap isolation unverified. |
| 3 — Android workspace | Persisted SAF read grant, bounded list/read/search, versioned private-copy edit/export, separate manual writable organizer, optional fixed Termux diagnostics, TLS host/client and optional QR | No general agent-controlled in-place SAF edits, arbitrary Termux commands or remote edit/exec; QR/WebView/native device behavior unverified. |
| 4 — token/cache | Bounded results, range receipts, versioned caches, invalidation, Clear cache, diffs, opt-in standalone Gemini public-reference cache | Optional exact-match response cache not delivered; live Gemini/provider billing and full cache coverage unverified. |
| 5 — device tools | Manual foreground organizer dry run/move/undo, contacts, dialer, opt-in direct call, one-shot/push-to-talk/bounded hands-free voice, kill switch, metadata audit | No general model-device tool registration or persistent scoped Always permission UI; broad storage permission deliberately absent; real Android lifecycle, provider and Play policy acceptance unverified. |
| 6 — languages | 12 complete dictionaries with RTL fa/ar/ur and parity checks | Human translation review and device rendering unverified. |
| 7 — tests | Node security/build/isolated suites and six JVM policy suites; manual acceptance docs | Full npm lint/typecheck/Vitest/Playwright, native Android plugin linkage/instrumentation, Windows and device acceptance unverified. |
| 8 — CI | PR/main quality workflow, caches/retries, concurrency, docs filtering and bounded Actions cleanup | Actual hosted workflow execution and cleanup unverified. |
| 9 — release | Shared version source, native build workflow, signature/version validation, checksum and digest checks, draft publication/rollback and cleanup | Actual APK/AAB/Windows installer builds, hosted release and cancellation recovery unverified. |

**Delivery decision:** This is the accumulated source candidate, not a completed nine-item release. The archive retains the reconstructed baseline and incremental commits rather than the requested exactly nine independent commits. The original source ZIP contained no original commit objects. The reconstructed baseline tree is `b44e2ba5aebc0c8e7b0a563ec1b5b21b18c2f502`, matching the previously retrieved GitHub main base tree. GitHub connector write access was later restored, but the incomplete candidate has not been applied to main; direct `git` transport still fails DNS. Do not force-push or publish this candidate as complete. No package-lock or Cargo.lock changes, no new filesystem/shell capability grants, and the CLI executable bit remains intact. The original report and incremental checkpoints below are historical evidence, not current feature status.

**Initial checkpoint:** The nine requested items are represented by nine local commits, but not all features are implemented. The native agent/device features must remain disabled. Do not interpret the branch name, archive, test count, or workflow configuration as confirmation that all items work.

## Baseline and delivery integrity

- Source: supplied `Assis-main (8).zip`, whose ZIP comment identifies `eade6ab8b298da5d009f6f191c3f8aa64781fd76`. The ZIP contains no `.git` directory or original commit objects. A new local `main` snapshot commit (`c9b47ef`) and nine numbered candidate commits were created. The resulting ZIP includes this reconstructed local `.git`, not the original remote ancestry. Do not force-push it over the real repository.
- Direct GitHub access failed DNS resolution (`git ls-remote`). The connected GitHub integration's `create_branch` request for `rexpost/Assis:final-candidate` returned HTTP 403, `Resource not accessible by integration`. No remote branch or release was created, and no existing branch was changed.
- `package-lock.json` and `apps/desktop/src-tauri/Cargo.lock` are byte-identical to the supplied baseline. `apps/cli/src/index.ts` remains executable (100755). Existing `packages/permissions/src/index.mjs` and existing Tauri capabilities are unchanged. No new package dependency was introduced.

## Item-by-item status

| Item | Implementation present | Not delivered or unverified |
|---|---|---|
| 1 — C0 | Opt-in AES-GCM/PBKDF2 encrypted export/import including provider API keys, fresh aliases on import, wrong-passphrase handling, bounded file/KDF parameters. Android mode 2 uses strong biometric authentication-bound AES keys and CryptoObject; legacy mode 1 remains app-level. Existing ciphertext format retained for unlocked/legacy mode. Invalidated reads fail closed. | **Partial, native unverified.** No automatic migration of existing credentials or Memory; mode changes require an empty store to prevent silent loss. Back up provider keys, remove keys and clear Memory first; legacy gate must be disabled and re-enabled. Only strong biometric is supported for bound keys, not PIN-only fallback. Invalidated bound keys must be explicitly removed before replacement; removal may require enrolling a new strong biometric. Android export/import, prompt lifecycle, StrongBox compatibility and actual Keystore binding unverified. Rollback of failed key import is best-effort if native deletion fails or authentication is cancelled; orphaned newly created aliases may remain. |
| 2 — agent core | Host-only dependency-free coordinator: separate untrusted tool and trusted review surfaces; staged hunk selection; one-use expiring review IDs; CAS-based stale checks and undo; permission-kernel evaluation; audit callback; command inspection without execution. In-memory adapter tests passed. | **Partial.** No native filesystem adapter, actual model/tool loop, durable approval rules/checkpoints/audit UI, process execution, persistent audit integration, or Windows containment boundary. Native adapters must implement atomic CAS and point-of-use containment; no execution is enabled. |
| 3 — Android workspace | Safety and acceptance-gate documentation, including SAF provider semantics and remote/Termux criteria. | **Not implemented.** No SAF picker/plugin, persisted grants, native read/list/search/write/edit, Termux bridge, QR/TLS pairing or connection UI. Chat-only wording intentionally retained. |
| 4 — token/cache | Bounded head/tail output, literal search, ranged reads, unchanged-content hash markers wired into the coordinator; bounded version-keyed LRU primitive; staged edits instead of direct rewrites. | **Partial.** No real directory listing/grep adapter, live file/directory cache invalidation or Clear cache integration, response cache or Gemini cached-content. No real provider-token savings measured. |
| 5 — device tools | `ANDROID-PERMISSIONS.md` with proposed minimal permissions, threat boundaries and per-tool manual acceptance gates. | **Not implemented.** No native file organizer, contact/call, speech recognition/TTS, permission dialogs, global kill switch, move log, or device audit bridge. No new runtime permissions granted. |
| 6 — languages | 12 supported locale codes, persistence/import, reply-language selection and RTL for fa/ar/ur; 43 translated common labels per new locale, machine-generated review metadata. All 12 dictionaries have 323 keys. | **Partial.** Each new locale has 280 English fallback keys; translations are explicitly preview-quality and not full localization. No human review or RTL device/E2E verification. |
| 7 — tests/docs | Node coordinator, output, isolated WebCrypto/language, version and existing security/build tests; credential-backup Vitest tests added; manual Android checklists and updated decisions. | **Partial.** No instrumented native tests; no device/toolchain, no full dependency installation, no actual provider/Playwright integration. |
| 8 — CI | Main/PR quality workflow, one full E2E suite, docs-only ignore, npm/Cargo/Gradle caches in relevant jobs, bounded download retries, short artifact retention, obsolete agent workflow removed, scheduled and reusable cleanup. See `CI-CLEANUP.md`. | **Unverified on GitHub Actions.** YAML/Bash syntax and jq cleanup selections tested locally. No live API deletion test; cleanup cannot guarantee deletion during cancellation or repository/API failures. |
| 9 — release | Root version source and offline synchronization script; new-tag/manual workflow; preflight; native Windows and Android build commands retained; APK signature/version inspection; signed AAB verification; asset checksum/notes/publish and failure rollback; post-release cleanup. | **Unverified on GitHub Actions.** No actual Windows installer, APK/AAB, release or tag created. GitHub cancellation, tag protection or network failures can prevent rollback. Manual dispatch requires the version already synchronized on `main`. Debug signing keys may vary by runner. |

## Checks actually executed

- Node.js v22.16.0, npm 10.9.2, global TypeScript 5.8.3.
- `node --test tests/security/*.test.mjs tests/build/*.test.mjs`: **27 passed, 0 failed** (includes existing permissions and Android preparation tests, new coordinator/output/version tests).
- `node --experimental-strip-types --test tests/isolated/*.test.mjs`: **2 passed, 0 failed**. Combined runnable Node total: **29 passed**.
- `node scripts/check-i18n.mjs`: 12 dictionaries, 323 keys each; explicit human-review warning for 280 fallback keys in each of 10 preview locales. Key parity is not translation completeness.
- `tsc --strict --noUnusedLocals --noUnusedParameters --noEmit --target ES2022 --module ESNext --lib ES2022,DOM apps/desktop/src/features/settings/encryptedBackup.ts packages/core/src/languages.ts packages/core/src/truncate.ts`: passed.
- Targeted `tsc` using actual core/storage/settings backup/i18n modules plus a temporary declaration matching the existing `validateProfile(profile: ProviderProfile): ProviderProfile` signature (Zod not installed): passed. This does not typecheck the actual Zod implementation or React UI.
- TypeScript `transpileModule` syntactic diagnostics across all 15 changed TS/TSX files: none. This is not a full project typecheck or ESLint result.
- `node --check` on changed `.mjs` files; `bash -n` on release scripts and Ubuntu workflow shell blocks; PyYAML parse of three workflows; sample jq run/artifact cleanup filters; `node scripts/version.mjs check` (0.1.0, Android code 1000); version bump fixture verifying unchanged dependency versions; retry wrapper successful exit smoke test; `git diff --check`: passed.
- Initial unflagged Node 22.16 run of the isolated TS test failed with unknown `.ts` extension. Fixed by moving it to a separate explicit `--experimental-strip-types` suite; the final plain security/build test command passes as shown above.

## Unverified / blocked checks

- `npm ci --offline --no-audit --no-fund`: blocked (`ENOTCACHED`, `vite-6.4.6.tgz` absent). No online package access in this environment. Full `npm run typecheck` attempted and blocked by missing `node`, `vite/client`, `vitest/globals` type definitions. Full lint, Vitest (including new credential-backup tests), Vite production build, Playwright and all native/provider integration tests are **unverified**. Do not call these checks green.
- Rust compiler/Cargo, Gradle and the Android SDK's actual public `android.jar` are unavailable. No new Rust file was added. Kotlin source was reviewed against the existing Tauri bridge and public API documentation, including Android `KeyGenParameterSpec.Builder` (authentication methods and API 30 guards), `AtomicFile.baseFile` (not nonexistent `AtomicFile.exists()`), and AndroidX BiometricPrompt CryptoObject. The actual android.jar/minSdk linkage check, Kotlin compile/lint and runtime behavior are **unverified**. Official references: https://developer.android.com/reference/android/security/keystore/KeyGenParameterSpec.Builder and https://developer.android.com/reference/androidx/biometric/BiometricPrompt.
- Native Tauri Windows/Android builds, MSI/NSIS installer functionality, release rollback, cleanup permissions/API behavior, signing and Play Store submission are **unverified**. Public Tauri versionCode reference: https://v2.tauri.app/distribute/google-play/.
- No E2E tests were deleted and Vite optimizeDeps config was retained. No new worker dependencies introduced. Parallel E2E stability remains **unverified**.

## Exact verification commands

Run in the candidate checkout with Node 22 and network access. Items 3 and 5 are not implemented and cannot pass an end-to-end command; the manual checklists specify future acceptance gates, not current test results.

```bash
# Items 1, 2, 4, 6, 7: available isolated checks
node --test tests/security/*.test.mjs tests/build/*.test.mjs
node --experimental-strip-types --test tests/isolated/*.test.mjs
node scripts/check-i18n.mjs
node scripts/version.mjs check

# Full application quality (currently unverified)
npm ci
npm run lint
npm run typecheck
npm test
npm run build
npx playwright install --with-deps chromium
npm run test:e2e

# Targeted credential import/export Vitest after dependencies install
npx vitest run tests/unit/encrypted-backup.test.ts tests/unit/credential-backup.test.ts tests/unit/stage-c-storage.test.ts

# Android, on a configured CI runner with SDK/NDK/Rust/JDK
npm run tauri:android:init -w @forge-ai/desktop -- --ci --skip-targets-install
node scripts/configure-android-project.mjs
npm run tauri:android:build -w @forge-ai/desktop -- --apk --debug --ci
# On a device: adb install path/to/generated.apk, then ANDROID-AGENT-TEST.md.

# Windows, on a configured Windows CI runner
npm run tauri:build -w @forge-ai/desktop -- --bundles nsis,msi

# Items 8, 9 (do not publish until full implementation/verification)
node scripts/version.mjs check
bash -n scripts/publish-release.sh scripts/rollback-release-tag.sh
# CI: open a PR targeting main, then inspect its checks.
# Release: follow RELEASING.md only after outstanding features and checks are complete.
```

## Transplant local history safely

The supplied source ZIP lacked original Git history. Do not push this reconstructed snapshot as an unrelated history. Instead extract the delivered ZIP and use its nine commits as a local fetch source in a real clone. Verify the source snapshot first; do not cherry-pick onto a divergent baseline without review.

```bash
git clone https://github.com/rexpost/Assis.git Assis-real
cd Assis-real
git switch -c final-candidate origin/main
git fetch /absolute/path/to/extracted/Assis-final-candidate final-candidate
# Confirm both trees match the supplied snapshot before applying.
git diff --exit-code origin/main c9b47ef
# Run only if that command succeeds:
git cherry-pick $(git rev-list --reverse c9b47ef..FETCH_HEAD)
git push -u origin final-candidate
gh pr create --base main --head final-candidate --title 'Stage C partial candidate' --body 'Not release-ready; see docs/STAGE-C-REPORT.md.'
```

**Release decision:** Do not publish this candidate as the completed ForgeAI agent. Native workspace/device actions, remote mode, full localization and the unverified build/test gates remain outstanding.

## Follow-up verification and implementation (latest)

**Still incomplete; not suitable for a release or a direct update to main.** The GitHub Connector was subsequently installed and a write probe returned the original blob SHA, so the earlier HTTP 403 is no longer the blocker. The direct shell clone still fails DNS resolution. The live main head was verified as `eade6ab8b298da5d009f6f191c3f8aa64781fd76`; no ref update was performed. The previously created detached CI commit (`82f5e27d80ba50865ead867672dbbdeede69a948`) was not applied to main. The user's later instruction supersedes the earlier branch/PR preference: any complete remote delivery should update main without a new branch, using the real ancestry and no force-push. Do not apply this incomplete local archive as that delivery.

New actual implementation:

- Linux-only, descriptor-rooted read adapter: user-selected root is opened and pinned; path segments are opened relative to directory file descriptors using `/proc/self/fd`, no symlinks are followed, special files are pinned without opening them for I/O and rejected. Strict UTF-8 reads are capped at 256 KiB; listings are bounded; external root rename/replacement does not redirect an opened capability. Tested on this Linux host only. Open handles define the capability at traversal time; this is not a process sandbox or an atomic snapshot under arbitrary concurrent writes. Mounts/hardlinks inside the explicitly selected folder are part of the selected filesystem view. Windows, macOS, Android and platforms without compatible procfs/O_PATH semantics are unsupported. No write or exec adapter exists.
- Foreground opt-in CLI `--workspace` mode: actual provider tool loop with a strict JSON protocol, three read-only tools, exact one-time human confirmation of the pinned root and every action, no permission-changing or write/command surface, eight-action limit, repetition detection, cancellation checks, terminal escape protection and a private hash-chained audit file. No action is initiated after a denial. Approved data is sent to the configured provider and can be repeated in later requests in that session. Redirects are rejected for these requests. A Linux fixture exercises the actual adapter, approval loop and audit-chain verification with a mocked provider, not a live service. The CLI remains opt-in; desktop/Android chat behavior is unchanged.
- File-content and directory-listing caches are connected to the coordinator. The adapter verifies actual content/listing hashes before an unchanged result is accepted; stale versions are rejected, entries are bounded, writes and undo clear both caches, and the trusted host clears them on CLI session exit. Current adapter re-reads or re-lists to verify freshness: this avoids duplicate response transfer and cached processing, not the underlying disk access. No persistent exact-match response cache, explicit desktop cache UI or Gemini cached-content feature is delivered.
- UTF-8 output caps now count bytes, preserve code points, and include JSON framing overhead for search/list entries. en/fa include all ten new CLI messages. All 12 locale dictionaries have 333 keys. The ten preview locales each still have 290 English fallback keys; this is not completed localization.

Executed on the final local sources:

```bash
node --test tests/security/*.test.mjs tests/build/*.test.mjs # 40 passed, 0 failed
node --experimental-strip-types --test tests/isolated/*.test.mjs # 2 passed, 0 failed
node scripts/check-i18n.mjs # structural parity only, explicit preview warnings
node scripts/version.mjs check # version 0.1.0, code 1000
git diff --check
```

Targeted strict TypeScript check of the actual CLI, core and provider implementations using global Node type declarations and temporary signatures for the unavailable Zod/config and Tauri HTTP dependencies passed. This does not verify the actual missing dependencies or the full application. New Vitest redirect-policy cases were added for all four providers, but **not run** because npm dependencies cannot be installed. No Android public `android.jar` could be retrieved; the Kotlin/Android build, Rust/Windows build, actual E2E and real-provider integration are still **unverified**. No release, installer or APK has been published. The 42 passing Node tests are not evidence of full completion.

To manually exercise the new CLI after dependencies are installed, use a small non-sensitive folder and a configured HTTPS or loopback provider:

```bash
npm ci
npm run cli -- --workspace /absolute/path/to/fixture 'Summarize the text files'
```

Confirm the root and exact approved read actions with `y`; test denial and Ctrl+C in separate runs. Use `LANG=fa_IR.UTF-8` to inspect Persian prompts. Ensure the provider returns only the documented JSON protocol and check the audit file printed by the CLI. This is a Linux CLI acceptance step, not a Windows or Android test. The original nine items, native Android SAF/Termux/pairing/device tools, full translations and real release acceptance gates remain open as described above.

## Read-only Android SAF follow-up

This checkpoint implements actual Android read-only workspace source and an opt-in foreground assistant, not a completed native agent or release. The general chat-only flag remains unchanged. The picker requests a persisted tree read grant only. The selected tree and a random selection token are stored privately; startup and every operation revalidate the actual grant. Child enumeration resolves exact unique names; caller-supplied URIs/document IDs are never accepted. The bridge allows only the enumerated read-only methods. Files are bounded strict UTF-8 (256 KiB), path depth and directory enumeration are limited, duplicate/virtual documents are excluded, ranges and literal search are capped, and failures do not fall back to unrestricted storage. The existing permission engine and JSON tool loop are shared with the Linux CLI, with exact foreground human approval for every agent read. Native audit records bounded hashed metadata. Directory/file caches are bounded in-memory version caches: actual provider contents/rows are re-read to validate them. Clear cache and disconnect clear both caches. Caches are not persistent response caches. Provider calls already started cannot be forcibly cancelled by the UI. No generic SAF atomic compare-and-swap is guaranteed; writes remain disabled.

All 30 new messages have translations in all 12 dictionaries, 363 keys per dictionary. The ten additional dictionaries still have 290 English fallback keys each; their preview warnings remain. No dependency, lockfile, broad storage permission or device action permission was added.

Executed on this host:

```bash
node --test tests/security/*.test.mjs tests/build/*.test.mjs # 41 passed
node --experimental-strip-types --test tests/isolated/*.test.mjs # 2 passed
kotlinc apps/desktop/src-tauri/android-workspace/SafPolicy.kt apps/desktop/src-tauri/android-workspace/SafVersionCache.kt tests/android/SafPolicyTest.kt -include-runtime -d /tmp/forge-saf-policy.jar
java -jar /tmp/forge-saf-policy.jar # passed
node scripts/check-i18n.mjs # structural parity; preview warnings
node scripts/version.mjs check
git diff --check
```

Targeted strict TypeScript check of the actual SAF client/protocol integration with a temporary Tauri invoke signature passed. TS/TSX syntax check and JavaScript syntax checks passed. These checks do not substitute for the unavailable Android public android.jar, generated Tauri plugin compilation, Rust build, full dependency-based TypeScript/lint/Vitest/Playwright checks or real-device/provider tests, all **unverified**. A hung SAF provider can delay the native worker. See ANDROID-AGENT-TEST.md for acceptance checks. Termux, TLS/QR pairing, native writes/undo, device actions, full translation, Gemini cache and release verification remain incomplete. This local checkpoint is not a final delivery and has not been applied to main.

## Manual Android contacts/dialer checkpoint

Item 5 is advanced, not complete. New native `DeviceToolsPlugin` exposes an initially-disabled foreground switch, bounded `READ_CONTACTS` queries after exact manual confirmation and Android consent, and ordinary-number-only `ACTION_DIAL`. Settings has separate review controls, escaped contact labels and localized errors. Results are not passed to the model. The switch invalidates pending queries and requests CancellationSignal cancellation when disabled or Activity stops; a provider can ignore cancellation, but stale results are discarded. Audit logs contain action/status/time only, are bounded, and do not contain contact names, numbers or query text. No direct calls, background listening, persistent Always grant, model device-tool registration, shared permission-engine integration, voice or file organization is delivered. This is a conservative manual surface pending actual device testing. The Android preparation test now requires exactly one READ_CONTACTS declaration and still rejects CALL_PHONE, RECORD_AUDIO and broad storage. All 16 new labels have translations across the 12 locales (379 keys each; 290 prior fallback keys per preview remain).

Executed: 41 existing security/build Node tests, 2 isolated Node tests, pure JVM Kotlin DevicePolicy and SafPolicy checks, i18n parity, version check, TS/TSX syntax check and git diff --check. Android public android.jar and Gradle/Tauri native compilation, full TypeScript typecheck/lint/Vitest/E2E, provider behavior and real-device permission lifecycle are **unverified**. Public API review: Android ContactsContract.CommonDataKinds.Phone, ContentResolver.query with CancellationSignal, ACTION_DIAL, Activity lifecycle and Tauri Plugin permission callbacks; actual locked SDK/linkage must still be checked in CI. See ANDROID-AGENT-TEST.md for precise device acceptance steps. This checkpoint does not change remote main and is not the final ZIP.

```bash
kotlinc apps/desktop/src-tauri/android-device/DevicePolicy.kt tests/android/DevicePolicyTest.kt -include-runtime -d /tmp/forge-device-policy.jar
java -jar /tmp/forge-device-policy.jar
node --test tests/security/*.test.mjs tests/build/*.test.mjs
node --experimental-strip-types --test tests/isolated/*.test.mjs
node scripts/check-i18n.mjs
```

## Foreground voice checkpoint (item 5 continued)

Implemented actual source for manual tap-to-dictate (Android SpeechRecognizer) and user-approved playback of a bounded last assistant reply (TextToSpeech). The shared device switch, one-shot exact approval UI, metadata-only native audit, runtime microphone permission and foreground restrictions apply. Voice language derives from the current UI locale, and unsupported engines fail closed. Transcripts are rendered safely into the current editable draft; neither recording nor speech playback is triggered by model output, and sending is always a separate user action. No audio is stored by ForgeAI. Android's installed engines may use remote processing (disclosed in the review UI). Long replies are rejected rather than silently shortened. No hands-free looping, continuous dictation, provider transcription fallback, file organization, direct call option or native Always approval is implemented. Native engine callbacks, permissions and pause/resume behavior are not device-verified; the first OS grant may require retry if the Activity has not regained focus. All fourteen new UI keys are translated in all twelve dictionaries (393 keys each); 290 pre-existing fallback keys per preview remain. No dependency or lockfile change.

API signatures and minimum versions reviewed against official Android SpeechRecognizer, RecognitionListener, TextToSpeech and lifecycle documentation; public android.jar is absent, so actual Kotlin/Android/Tauri linkage is **unverified**. No full npm lint/typecheck/Vitest/Playwright or Windows/Android artifact build was performed. No remote ref was updated, no final ZIP/release was delivered. This is a local checkpoint, not completion of the nine-item delivery.

Executed on host:

```bash
node --test tests/security/*.test.mjs tests/build/*.test.mjs # 41 passed
node --experimental-strip-types --test tests/isolated/*.test.mjs # 2 passed
kotlinc apps/desktop/src-tauri/android-device/VoicePolicy.kt tests/android/VoicePolicyTest.kt -include-runtime -d /tmp/forge-voice-policy.jar
java -jar /tmp/forge-voice-policy.jar # passed
node scripts/check-i18n.mjs # structural parity only
node scripts/version.mjs check
node --check scripts/configure-android-project.mjs
node --check tests/build/configure-android-project.test.mjs
git diff --check
```

TypeScript/TSX syntax-only transpilation passed for VoiceControls and ChatView. See ANDROID-AGENT-TEST.md for device acceptance checks.

## Optional foreground direct calling (item 5 continued)

Implemented the separate opt-in direct call control, retaining the existing dialer default. The native bridge requires actual foreground status, global and per-call switches, runtime CALL_PHONE grant, and a one-time 30-second challenge bound to the exact normalized named target; obtaining the OS grant never starts a call. A second explicit confirmation is mandatory. The challenge is consumed even on failed confirmation, and disable/stop/deny invalidates it. A trusted local WebView renders the review, not model output; this is not a general native trusted approval dialog or a shared model tool permission engine. No direct dialing of short codes, manual unnamed numbers, background calls, Always approval, or call-log access. A permission-dialog visibility/focus transition may require retry. Telephony hardware is optional. Five new UI keys are translated in all 12 dictionaries, 398 each; 290 prior fallback keys per preview remain. No dependency or lockfile change.

Executed: 41 Node security/build tests, 2 isolated Node tests, pure JVM Kotlin DevicePolicy tests (named/normalized numbers, expiry, replay, epoch mismatch, cancellation), structural i18n parity, version check, TSX syntax transpilation and git diff --check. Android API review covered public ACTION_CALL, CALL_PHONE, elapsedRealtime and the existing permission callback; no Android public android.jar is available. Android/Kotlin plugin linkage, Rust/native builds, full TS/lint/Vitest/E2E, actual call, device lifecycle and Play acceptance remain **unverified**. No release or remote main update. The original delivery is still incomplete (including file organization, SAF writes, Termux, remote pairing, hands-free mode, full languages and other outstanding features). See ANDROID-PERMISSIONS.md and ANDROID-AGENT-TEST.md for device acceptance steps.

```bash
kotlinc apps/desktop/src-tauri/android-device/DevicePolicy.kt tests/android/DevicePolicyTest.kt -include-runtime -d /tmp/forge-call-policy.jar
java -jar /tmp/forge-call-policy.jar
node --test tests/security/*.test.mjs tests/build/*.test.mjs
node --experimental-strip-types --test tests/isolated/*.test.mjs
node scripts/check-i18n.mjs
```

## Limited manual Termux bridge (item 3 continued)

Implemented actual foreground `RUN_COMMAND` intent handoff for a fixed set of diagnostics (`pwd`, Git, Node, npm and Python version). The expected explicit service, exported status, declared permission, actual grant, foreground status and global switch are checked. Setup instructions, missing-service status, permission request, exact per-command review and audit are localized. An OS permission grant never dispatches a command. No arbitrary paths, command arguments, local app-data execution, model-callable `run_command`, SAF-to-Termux path equivalence, result callback, or cancellation of already dispatched external commands is implemented. No claim is made that an external command completed successfully. Full agent command execution remains incomplete. Termux's official RUN_COMMAND intent wiki was checked for the component, permission and extra names. No `android.jar` is available for actual linkage verification. Ten additional keys are translated in all 12 dictionaries (408 keys each), with 290 previous English fallback keys per preview remaining. Lockfile unchanged.

Executed: 41 Node security/build tests, 2 isolated Node tests, pure JVM TermuxPolicy test (fixed argument mapping and arbitrary-command rejection), structural i18n parity, version check, TypeScript syntax check, `git diff --check`. Native plugin compilation, installed Termux handoff and permission lifecycle, full npm checks/E2E, Windows/Android builds and Play policy review are **unverified**. No release or remote main update. This is not the final ZIP or completion of all nine items.

```bash
kotlinc apps/desktop/src-tauri/android-device/TermuxPolicy.kt tests/android/TermuxPolicyTest.kt -include-runtime -d /tmp/forge-termux-policy.jar
java -jar /tmp/forge-termux-policy.jar
node --test tests/security/*.test.mjs tests/build/*.test.mjs
node --experimental-strip-types --test tests/isolated/*.test.mjs
node scripts/check-i18n.mjs
```

## Private-copy CLI edit integration (items 2 and 4 continued)

Implemented the separate opt-in Linux interactive `--edit-copy` mode. The strict JSON agent loop permits proposals against existing bounded UTF-8 files only, requiring exact action confirmation before I/O, then a separate before/after review for every hunk. The existing permission engine, single-use checkpoint coordinator and bounded cache are used in Ask mode. The original workspace is opened read-only; CAS is exact only over the private in-memory snapshot (16 files/2 MiB total). Reverse-order user-controlled undo is available before export. A final trusted review includes the exact changed paths and hashes; only those files are exported into a newly created private directory in the user's home, with exclusive creation, no replacement of existing files and restrictive permissions. A source preflight hash check rejects already-stale snapshots. Applying the copies to the original repository is manual and must recheck the original hashes. The home directory may overlap the selected root, but no existing source file is modified. Model calls cannot export, undo, change permission, create new workspace paths or execute commands. No in-place CAS on a concurrently edited real tree, Windows/Android editing, GUI integration, command execution or full permission-mode UI is delivered by this checkpoint. The Android read-only entry point rejects edit proposals. Ten new UI/CLI keys translated across all 12 dictionaries, 418 keys each, with 290 existing fallback keys per preview locale remaining. Lockfile unchanged.

Executed on the host: 44 Node security/build tests (including 3 new real private-overlay and local agent tests), 2 isolated Node tests, i18n structural parity, version check, JavaScript and targeted TypeScript syntax checks, and git diff --check. Full dependency-based lint/typecheck/Vitest/Playwright, live provider, public android.jar linkage, Windows/Android build and device checks remain **unverified**. No release or remote main update. The original nine-item delivery remains incomplete.

```bash
node --test tests/security/*.test.mjs tests/build/*.test.mjs
node --experimental-strip-types --test tests/isolated/*.test.mjs
node scripts/check-i18n.mjs
npm ci
npm run cli -- --edit-copy /absolute/path/to/fixture 'Suggest a small edit to a.txt'
```

Manual test: approve the actual selected root/provider, approve the model proposal and some hunks, reject undo, then approve export; inspect the emitted private directory and compare source hashes. Repeat denying all hunks or export, and test Ctrl+C. Do not copy stale output back into a concurrently changed original. The live provider case is not verified on this host.

## Foreground TLS remote read server (item 3 continued)

Implemented the Linux host-side remote read-only API and interactive `scripts/serve-workspace.mjs`. It binds loopback by default, requires a TLS certificate/key and HTTPS invitation origin, explicitly reviews the selected root, uses a 256-bit single-use invitation (two minutes), and an independently generated 256-bit session credential (15 minutes, at most 32 tool attempts). Every valid action receives exact local terminal approval; strict schemas, descriptor-contained filesystem reads, bounded responses, Plan policy, memory-only cache, serialized hash-chained audit, cancellation, and disconnect revocation remain in force. Tokens and file contents are excluded from audit events. Unauthenticated malformed input does not write an audit record. TLS client verification is mandatory; the test uses an explicitly trusted fixture certificate, not a bypass. No write or command route exists. Seven new host UI keys translated across all 12 dictionaries, 425 total each; 290 prior fallback keys per preview locale remain. Lockfile unchanged.

This is the host server only, not the finished Android remote mode. QR generation/scanning, actual app client, remote edit/command integration, authenticated tunnel setup and Android connection UI are still incomplete. No automatic network exposure, TLS trust override or background service. The invitation must be kept private. The host operator supplies certificate trust and endpoint routing; a reverse proxy must not log secrets and must preserve verified TLS. Ctrl+C stops the foreground service and revokes access. Do not select a root containing credentials or TLS private keys. The service must not be exposed publicly until deployment-specific security review.

Executed: 46 Node security/build tests including two new remote grant and real HTTPS endpoint tests; 2 isolated Node tests; structural i18n parity; version synchronization check; JS syntax checks; git diff --check. Tested grant expiry, replay, revocation, per-action review, invalid write/traversal, origin rejection, real TLS read, and audit integrity. Actual Android client, real remote network deployment, full dependency-based lint/typecheck/Vitest/Playwright and native builds are **unverified**. No release or remote main update. The complete nine-item delivery remains incomplete.

```bash
node --test tests/security/remote-read-server.test.mjs
node --test tests/security/*.test.mjs tests/build/*.test.mjs
node --experimental-strip-types --test tests/isolated/*.test.mjs
node scripts/check-i18n.mjs
node scripts/serve-workspace.mjs /approved/root https://agent.example.org /path/to/cert.pem /path/to/key.pem 127.0.0.1 8443
```

## Android remote read client and assistant (item 3 continued)

Implemented the Settings remote workspace UI and a real platform-neutral HTTPS client. Only the canonical host-generated invitation form is accepted; pairing is explicit and host-approved. Credentials are memory-only; fetch rejects redirects, omits cookies, uses no-store/no-referrer, validates exact response URL and caps decoded JSON bytes to 64 KiB. Local timeout is 55 seconds. Pairing status is last known, not a live network monitor. Explicit disconnect requests revocation; hiding the app or closing Settings clears local credentials and aborts active requests, but is not guaranteed to revoke the host session. Stop the host to revoke immediately; otherwise host expiry remains enforced. Client and host clocks must agree reasonably. The host still approves all reads. Manual read/list/search results are rendered as untrusted text. The remote assistant uses the existing strict read-only protocol and Plan policy, Android metadata audit, exact remote action approval, separate provider disclosure approval and host review. No remote writes, commands or permission changes are exposed. A denied model action stops the loop. The manual UI does not send results to a model. Host audit covers dispatched requests; local assistant audit also covers local denials. No additional Android permission, dependency or lockfile change.

Optional `FORGEAI_PAIR_QR=1` displays a private terminal QR using the operator-installed `qrencode` binary, supplied through stdin (not command-line arguments), with bounded runtime. Plain invitation is always available. Android UI can read a locally selected PNG/JPEG QR image (at most 1 MiB) if the WebView supports the experimental BarcodeDetector API and qr_code format; it only fills the masked invitation field and never pairs automatically. No camera access or network QR service. The encoder is not installed here and WebView scanning is **unverified**. References for optional API review: https://developer.mozilla.org/en-US/docs/Web/API/BarcodeDetector and https://manpages.debian.org/testing/qrencode/qrencode.1.en.html. Do not retain screenshots containing a live invitation. Use a valid TLS certificate trusted by the client and a privately configured route/tunnel; no trust bypass, automatic tunnel setup, public exposure or background reconnect. 17 additional UI keys translated in all 12 dictionaries (442 keys per locale); 290 prior fallback keys in each preview remain.

Executed: 51 Node security/build tests and 2 isolated Node tests, including a separate Node process using the actual client fetch against the real TLS host with an explicitly trusted fixture certificate. New tests cover canonical invitations, redirect refusal, bounds, cancellation, expiry, explicit revocation, exact remote agent approval, prompt-injection labeling, and no command escalation. Targeted strict TypeScript for workspace panels and related types with temporary external dependency stubs passed (not the actual React/Tauri/provider dependencies). TS/TSX syntax check, JS syntax check, i18n structural parity, version check, and git diff --check passed. Android WebView connectivity/CORS, optional QR encoding/decoding, actual provider requests, full dependency-based lint/typecheck/Vitest/Playwright, all native builds and actual devices remain **unverified**. No release or remote main update. The complete nine-item delivery remains incomplete.

```bash
node --test tests/security/remote-read-client.test.mjs tests/security/remote-read-server.test.mjs
node --test tests/security/*.test.mjs tests/build/*.test.mjs
node --experimental-strip-types --test tests/isolated/*.test.mjs
node scripts/check-i18n.mjs
FORGEAI_PAIR_QR=1 node scripts/serve-workspace.mjs /approved/root https://agent.example.org /path/to/cert.pem /path/to/key.pem 127.0.0.1 8443
```

## Bounded hands-free and push-to-talk (item 5 continued)

Added a foreground-only hands-free dictation review (at most three serial native recognitions, 30 seconds each, 90-second client budget) and an explicit held-button/pointer or keyboard push-to-talk review. Each phrase is separately checked by the existing Android runtime permission, global device switch, native focus check, timeout and metadata audit. A short hold release calls the public Android `SpeechRecognizer.stopListening()` (API 8) on the main looper, allowing the captured speech to be recognized; cancellation is separate. A 128-bit random press identifier binds release to the current recognition, and the native bounded release history rejects a start arriving after its release. The microphone grant must already exist for held-button mode; use reviewed single dictation for the initial grant. No action follows a permission dialog automatically in held mode. No automatic sending, TTS, background capture, indefinite recognition, provider transcription fallback or permanent approval is introduced. Recognized phrases enter the editable draft only. Installed engine endpointing may complete a held phrase early. Cancel and error end the bounded session; previously accepted phrases remain. Six new UI labels translated across 12 dictionaries (448 each); 290 existing fallback keys per preview locale remain. No dependency, lockfile, new Android permission, or model device-tool registration change.

Executed: 51 Node security/build tests, 7 isolated Node tests (5 new voice session tests for bounds, cancellation, stale results, failure and time budget), JVM Kotlin VoicePolicy tests (release matching, invalid token rejection, bounded history), structural i18n parity, version check, targeted strict TypeScript for voice helper and component with temporary external dependency stubs, TS/TSX syntax check and git diff --check. Public Android API signature and minSdk review: https://developer.android.com/reference/android/speech/SpeechRecognizer#stopListening() (API 8). Public android.jar and actual Android/Tauri/Rust compilation, full dependency-based lint/typecheck/Vitest/Playwright, pointer/keyboard behavior on WebView, installed recognition service, actual fa/en speech and native lifecycle are **unverified**. No release or remote main update. The original nine-item delivery remains incomplete, in particular native writes/file organization and broader command execution. See ANDROID-AGENT-TEST.md.

```bash
node --test tests/security/*.test.mjs tests/build/*.test.mjs
node --experimental-strip-types --test tests/isolated/*.test.mjs
kotlinc apps/desktop/src-tauri/android-device/VoicePolicy.kt tests/android/VoicePolicyTest.kt -include-runtime -d /tmp/forge-voice-modes.jar
java -jar /tmp/forge-voice-modes.jar
node scripts/check-i18n.mjs
node scripts/version.mjs check
```

## Manual SAF file organizer (item 5 continued)

Implemented manual, foreground-only local file move, rename, and extension-category sort, with a separate user-selected persisted read/write tree and no broad storage permission. Only the Android platform local-storage DocumentsProvider is accepted. Bounded listing, exact parent-scoped document resolution, normalized-name collision detection, 8 MiB file limit, SHA-256 content review, one-time 60-second plan, separate undo review, switch/foreground checks and a private durable intent/move journal (16 entries, uncertain entries never automatically evicted) are implemented. An uncertain provider result blocks subsequent actions until manually inspected and acknowledged. Existing read-only model workspace remains unchanged; no model tool route, broad storage permission, bulk unattended sorting, permanent approval, directory creation, or deletion added. Shared overlapping URI grants can be revoked together; the reader fails closed. Native provider mutation already dispatched cannot be cancelled. SAF has no transactional no-clobber guarantee under external concurrent changes; the UI warns to use disposable copies in an exclusively controlled folder, and the journal retains uncertainty rather than retrying. This is not a general arbitrary write/edit implementation. See ANDROID-PERMISSIONS.md and ANDROID-AGENT-TEST.md.

Added 32 translated messages in every locale (480 keys each); ten preview locales still contain 290 prior fallback keys. Executed 51 Node security/build tests, 7 isolated Node tests, pure JVM OrganizerPolicy tests (fake provider/journal covering validation, expiry/replay, altered content/root, destination collision, persistence failure, move/undo, uncertain-result blocking and recovery), targeted strict TSX with temporary external dependency stubs, TS/TSX syntax check, i18n parity, version check, JS syntax check and git diff --check. Public Android API signature review: https://developer.android.com/reference/android/provider/DocumentsContract (moveDocument API 24, renameDocument API 21, isTreeUri API 21), https://developer.android.com/reference/android/util/AtomicFile (API 17). Actual public android.jar compilation, Android provider behavior, lifecycle, full npm dependency-based lint/typecheck/Vitest/Playwright, Rust/Gradle and Windows/Android builds remain **unverified**. No release or remote main update. The complete nine-item delivery remains incomplete.

```bash
node --test tests/security/*.test.mjs tests/build/*.test.mjs
node --experimental-strip-types --test tests/isolated/*.test.mjs
kotlinc apps/desktop/src-tauri/android-workspace/SafPolicy.kt apps/desktop/src-tauri/android-device/OrganizerPolicy.kt tests/android/OrganizerPolicyTest.kt -include-runtime -d /tmp/forge-organizer-policy.jar
java -jar /tmp/forge-organizer-policy.jar
node scripts/check-i18n.mjs
node scripts/version.mjs check
```

## Explicit Linux agent diagnostics (item 2 continued)

Implemented the separate `--edit-copy-diagnostics` interactive CLI mode, with an actual subprocess tool limited to three fixed OS diagnostics: `/usr/bin/git --version`, `/usr/bin/python3 -I -S --version`, and `/usr/bin/uname -m`. Default read and edit entry points still reject commands. The trusted CLI displays exact executable, arguments, working directory, risk and timeout before asking for approval; the protocol validates the immutable identifier, rejects extra fields, and records requested/approved/denied/failed/completed events. Existing command inspection and permission checks still apply. The runner resolves only system-installed root-owned executables directly under `/usr/bin`, checks ownership and non-group/world-writable modes, runs without a shell or inherited environment, from `/`, with no stdin, a five-second timeout and cancellation, and bounds raw output to 64 KiB and returned text to 4 KiB. Approved output is disclosed to the selected model provider as untrusted data; the audit does not contain output. The host OS/administrator is trusted; this is not a general-purpose OS sandbox or arbitrary command executor. No project code, arbitrary arguments, model-selected cwd, persistent approvals, Windows or Android execution is introduced. Existing private-copy editing remains unchanged. Three new UI strings are translated in all twelve locales (483 keys each); 290 previous fallback keys in each preview remain. Lockfiles and original executable bit unchanged.

Executed: 54 Node security/build tests and 7 isolated Node tests; real subprocess calls for all three diagnostics succeeded; command opt-in, denial, invalid fields, no command escalation, cancellation, bounded output shape and durable audit verified. i18n structural parity, version check, targeted CLI TS syntax transpilation, JS syntax and git diff --check passed. Full dependency-based lint/typecheck/Vitest/Playwright, live provider, arbitrary-command isolation, Windows/Android builds, public android.jar compilation and devices remain **unverified**. No release or remote main update. The complete nine-item delivery remains incomplete.

```bash
node --test tests/security/diagnostic-runner.test.mjs
node --test tests/security/*.test.mjs tests/build/*.test.mjs
node --experimental-strip-types --test tests/isolated/*.test.mjs
node scripts/check-i18n.mjs
node scripts/version.mjs check
# With dependencies and an explicitly configured provider, on Linux:
npm run cli -- --edit-copy-diagnostics /absolute/approved/folder 'Check the host Git version'
```


## Android policy and release transaction regression gates (items 7–9 continued)

Wired all five existing pure JVM Android policy suites into the standard quality job and the release preflight with one compilation per job. Chose explicit Ubuntu 24.04 for those jobs because its runner software manifest lists Kotlin and Java (https://github.com/actions/runner-images/blob/main/images/ubuntu/Ubuntu2404-Readme.md). No native build was added to normal CI. The release publishing script now validates local checksums before mutation, builds notes from real commit subjects since the previous stable tag, checks exact uploaded asset count/name/byte size, and rechecks the tag before making a draft public. Full history is fetched only where needed. Added seven offline Linux tests using a fake gh executable, real temporary Git repositories and dummy artifacts; no actual tag, draft or GitHub release was created. GitHub APIs cannot guarantee atomic multi-operation publication or rollback across network failure, cancellation or external concurrent tag changes; existing documented recovery limitations remain. No permission or dependency changes, no lockfile edits.

Executed: 61 Node security/build tests (including seven new release transactions), seven isolated TypeScript tests, all five pure JVM policy suites (Kotlin 1.9.0/JDK 21), i18n structural parity, version check, YAML parsing, shell syntax and git diff --check. Actual Actions run, Kotlin/Android public android.jar linkage, Rust/native plugin and APK/Windows builds, full dependency-based lint/typecheck/Vitest/Playwright and real devices remain **unverified**. No release or remote main update. The complete nine-item delivery remains incomplete.

```bash
bash scripts/test-android-policies.sh
node --test tests/build/release-transaction.test.mjs
node --test tests/security/*.test.mjs tests/build/*.test.mjs
node --experimental-strip-types --test tests/isolated/*.test.mjs
node scripts/check-i18n.mjs
node scripts/version.mjs check
```

## Explicit opt-in Gemini public-reference caching (item 4 continued)

Added the separate `scripts/gemini-public-cache.mjs` terminal command and dependency-free provider helper. Explicit public-only attestation and fee warning precede every session creation. The user selects a 1–128 KiB UTF-8 file; its bytes are read with a cap, checked for changes and known credential patterns, and the path, model and content digest are displayed. One Google CachedContent resource is created at the official HTTPS origin with a 600-second TTL, then reused for at most 20 independent questions. No workspace/agent/model-selected file, chat history, attachments, Memory, stored keys, or automatic fallback/recreation is connected. The API key is used only as an authentication header; matching credential patterns and the exact key are rejected from both reference and questions. Unknown secrets cannot be reliably detected by heuristics, so public-only user attestation remains mandatory. Responses and prompts are bounded, redirects rejected, no local response cache used. Cleanup attempts deletion even after cancellation, without retries; a lost creation response or failed deletion may leave the cache until expiration. Explicit caching is conservatively limited to Gemini 2.5/3 family names; availability, minimum token count and cost depend on the exact service model/account. No real API call, cost or token savings measured. See TOKENS.md and Google's official caching API reference. Fourteen user-facing messages translated in all 12 dictionaries (497 keys each); ten preview locales retain 290 earlier fallback keys. No dependency, lockfile, permission engine or native code changes.

Executed: 68 Node security/build tests (including seven new mocked cache lifecycle scenarios), seven isolated TypeScript tests, i18n parity, version check, JavaScript syntax and git diff --check. Full dependency-based lint/typecheck/Vitest/Playwright, live Gemini API, Android/Rust/Windows compilation and real device tests are **unverified**. No release or remote main update. The complete nine-item delivery remains incomplete.

```bash
node --test tests/security/gemini-public-cache.test.mjs
node --test tests/security/*.test.mjs tests/build/*.test.mjs
node --experimental-strip-types --test tests/isolated/*.test.mjs
node scripts/check-i18n.mjs
node scripts/version.mjs check
```

## Complete locale dictionaries and stronger i18n gate (item 6 continued)

Replaced the 290 English fallback entries in each of the ten preview locales (2,900 translations total), while retaining English/Persian source coverage, all locale identifiers and RTL for fa/ar/ur. Added the additional plural categories used by Intl/i18next to all dictionaries (16 keys per locale for four counted labels), with language-neutral count wording where appropriate and Russian few/many forms. All twelve dictionaries now have 513 nonempty string keys. Shared brand names, language names and identical valid terms are explicitly recorded in each `review.json`, separately from English fallback keys (zero). The CI parity script now rejects missing or extra locale directories/keys, empty or non-string values, changed interpolation placeholders, missing plural variants, undeclared unchanged source text, and nonempty fallback lists. UI copy continues to mark the ten machine-translated languages with `*` for human review, rather than claiming human-reviewed translations. No new dependencies, permissions, native code or lockfile changes. Translation quality, actual i18next rendering on devices, UI layout and RTL interaction are **unverified**; the checks prove structural coverage, not professional linguistic quality. Older unused phase-specific labels were translated as supplied rather than represented as completed functionality.

Executed: `node scripts/check-i18n.mjs` (all 12 locales, 513 keys, all placeholders and plural forms; no undeclared English fallbacks), JS syntax check, full locally runnable Node security/build and isolated suites (75 total), version synchronization and git diff --check. The complete nine-item delivery remains incomplete, with native/general execution and real release/device verification outstanding. No remote main update or release.


## Version-bound private-copy SAF editing (items 2/3 continued)

The shared edit protocol now requires a SHA-256 expected version and exact UTF-16 offsets wholly inside a complete read result delivered for that version. Truncated/unseen ranges are rejected; successful mutation invalidates observed ranges and permits a fresh read. Text hunks preserve CRLF/BOM and reject malformed Unicode or split-surrogate offsets. CLI and single-file WebView sessions use the existing Ask permission engine, exact action/hunk reviews, bounded reads/search, metadata audit and reverse-order private undo. The portable editor restricts the model to one selected file and synthetic ancestor paths, with no tool for export, commands or undo.

The native SAF bridge reads one verified source snapshot (32 KiB). The original tree remains read-only. A separate system document picker selects a new empty local document; a single-use five-minute ticket and another user confirmation bind destination, source and replacement hashes. The bridge revalidates source identity and digest, destination identity/emptiness, foreground and ticket, checks a non-truncating descriptor size, then writes and reads back the new document. The original source is not intentionally modified. SAF lacks atomic compare-and-swap/no-clobber against concurrent external modifications; use disposable files under exclusive control. A cancelled picker or failed write can leave an empty/partial new document; no auto-delete or retry. This is not a general in-place SAF writer. The general chat-only flag remains until full acceptance. Seventeen new messages and two revised messages cover all twelve machine/human source locales; 530 keys per locale, zero declared fallback. Lockfiles and CLI executable mode unchanged.

Executed: 75 Node security/build tests + seven isolated TypeScript tests (82 total), all six pure Kotlin/JVM policy suites, i18n structural parity/placeholder/plural checks, version synchronization, JavaScript and shell syntax, targeted strict TypeScript check of the new workspace component with external dependency stubs, and git diff --check. Public Android API signatures reviewed against online documentation; actual public android.jar linkage is **unverified** (SDK absent). Full npm dependency-based lint/typecheck/Vitest/Playwright, Rust/native compilation, actual Gradle/Windows release builds, live model calls and device lifecycle/provider behavior remain **unverified**. npm installation and Android SDK metadata retrieval were blocked by network/dependency availability. The complete nine-item delivery remains incomplete; no remote main update or release.

```bash
node --test tests/security/*.test.mjs tests/build/*.test.mjs
node --experimental-strip-types --test tests/isolated/*.test.mjs
bash scripts/test-android-policies.sh
node scripts/check-i18n.mjs
node scripts/version.mjs check
```

## Range-bound cache receipts and optional Linux command sandbox (items 2/4 continued)

The shared agent protocol now accepts `knownHash` only when the exact path, start and count were previously delivered in full at that version in the current run. Unobserved hints are stripped before review; unsolicited unchanged responses fail closed. Truncated text or SAF line arrays, invalid metadata, changed file versions and staged mutations cannot authorize stale receipts. A changed observed file version permits a fresh read without disabling the repeated-action/step limits. The receipt ledger holds only metadata and is bounded by the existing eight tool steps. In the interactive Linux CLI, `/clear-cache` at an action-review prompt invokes the trusted session cache-clear callback, records the cache-clear audit and asks for the original decision again. It does not erase the provider conversation, grant the pending action or change the permission policy. The existing Settings Clear cache control still handles the native Android file/list caches.

Added the separate `--edit-copy-sandbox` mode. It is not enabled by read-only, ordinary edit, Android, remote, or diagnostic entry points. A command requires an exact bounded argv and 1–8 reviewed source paths with already observed SHA-256 versions. The existing permission engine and command scanner still apply, and a user must approve the exact argv, manifest, dangerous risk and fixed limits. The scanner is not an interpreter parser; the OS boundary is the intended containment mechanism. A rootless, system-installed, non-setuid Bubblewrap and prlimit are required, plus system Python 3 for the fixed probe. The host checks ownership and writable-mode bits, and runs an isolation probe before accepting the mode and again before each requested command. The probe checks distinct user/PID/network/mount/IPC/UTS namespaces, zero effective capabilities, no-new-privileges, absence of host home/config/runtime paths and API-key environment, read-only snapshot/root and writable temporary scratch. If the probe fails, there is no host-execution fallback. Only explicit approved version-checked UTF-8 bytes are copied into a fresh private directory; the original workspace is never mounted. The sandbox mounts system `/usr/bin`, `/usr/lib`, `/usr/lib64` (if present) and `/usr/share` read-only, fresh `/proc` and `/dev`, bounded scratch `/tmp`, and the snapshot at `/workspace` read-only. Environment is reset; network, writable original files, home, `/etc`, `/run`, `/sys` and `/usr/local` are not mounted. Child output is capped, stdin ignored, wall time 15 seconds, with process/file/resource limits and parent-death cleanup. Output remains untrusted data and may reach the selected model provider. A nonzero process result is not proof the requested program executed. No general Windows or Android runner, complete project checkout, package installation, network, persistent scratch output, automatic approval or original-file write is provided. Installed OS files and host/kernel/administrator are trusted; this is not a hardened VM, there is no delegated aggregate-memory cgroup or syscall allowlist, and resource exhaustion/kernel vulnerabilities remain possible. A full command acceptance test must pass on the target Linux host before relying on the capability. Bubblewrap options checked against the public Debian manpage: https://manpages.debian.org/bookworm/bubblewrap/bwrap.1.en.html.

Executed: 85 Node security/build tests + seven isolated TypeScript tests (92 total; zero failures/skips), all six pure Kotlin/JVM policy suites, i18n structural parity with 536 keys in each of 12 languages (six added messages, zero declared English fallbacks; machine translations need human review), version synchronization, JavaScript syntax, targeted strict TypeScript for CLI using actual core types/provider interface plus temporary declarations for unavailable package dependencies, and git diff --check. `node tests/manual/sandbox-integration.mjs` stopped with `SANDBOX_UNAVAILABLE` because this container is root and lacks `/usr/bin/bwrap`; package download failed DNS/network access. The actual namespace isolation, subprocess and cancellation acceptance test is **unverified**, not passed. Full dependency-based lint/typecheck/Vitest/Playwright, public android.jar linkage, Rust/native compilation, actual Gradle/Windows release builds, live providers and device lifecycle/provider behavior remain **unverified**. No permission-kernel rules, package dependencies, lockfiles, original executable modes or Android permission/bridge code were changed in this checkpoint. The complete nine-item delivery remains incomplete. No remote main update or release.

```bash
node --test tests/security/*.test.mjs tests/build/*.test.mjs
node --experimental-strip-types --test tests/isolated/*.test.mjs
bash scripts/test-android-policies.sh
node scripts/check-i18n.mjs
node scripts/version.mjs check
# On a normal non-root Linux user with distro-provided non-setuid bubblewrap,
# prlimit, Python 3, supported system library layout and working user namespaces:
node tests/manual/sandbox-integration.mjs
# Only after the real acceptance test succeeds and npm dependencies are installed:
npm run cli -- --edit-copy-sandbox /absolute/approved/folder 'Review and test the selected Python source'
```


## Release artifact integrity and signing configuration (item 9 continued)

The release workflow now creates a canonical SHA256SUMS manifest for a flat directory of nonempty regular native deliverables (exactly one EXE and APK, at most one MSI and AAB). Unsafe names, hidden entries, unsupported files and symlinks are rejected. The publishing script independently recomputes and compares the complete manifest before any remote mutation. It verifies every uploaded asset's name, size, state and server-reported SHA-256 digest, including the checksum manifest itself. Missing or incorrect digests block publication and invoke the existing draft/tag rollback procedure. GitHub documents the asset digest field at https://docs.github.com/en/rest/releases/assets. This check is fail-closed and may reject an otherwise successful upload if GitHub has not populated its digest yet; no extra network retries or actual release are introduced. The release transaction remains subject to GitHub API and cancellation/rollback limitations documented earlier.

Android signing now permits debug signing only when all four signing secrets are absent. A partial set fails without logging values. Gradle properties encode UTF-16 code units using ASCII escapes so leading spaces, special characters, non-ASCII and newlines round-trip through Java Properties. The generated Gradle script avoids duplicate Java imports and closes the properties input stream. An always-run step attempts to remove the temporary keystore and properties file. No permission grants, lockfile changes, native plugin source edits or dependencies were added. Workflow and compiler diagnostics remain developer-facing English, not UI strings.

Executed: 97 Node security/build tests + seven isolated TypeScript tests (104 total, zero failures/skips), all six pure Kotlin/JVM policy suites, i18n structural parity (536 keys in each of 12 languages), version synchronization, and git diff --check. New offline regression cases cover digest/state failure, missing/duplicate/external checksum entries, extra/symlink/hidden/empty assets, partial signing secrets, Java properties escaping and existing Gradle imports. Actual hosted release, server-provided asset digests, native Windows/Android builds and signing, Android SDK linkage, full dependency-based lint/typecheck/Vitest/Playwright, live providers, Bubblewrap isolation and device behavior remain **unverified**. No GitHub publication or main update. The complete nine-item delivery remains incomplete.

```bash
node --test tests/build/release-transaction.test.mjs tests/build/android-signing.test.mjs tests/build/configure-android-project.test.mjs
node --test tests/security/*.test.mjs tests/build/*.test.mjs
node --experimental-strip-types --test tests/isolated/*.test.mjs
bash scripts/test-android-policies.sh
node scripts/check-i18n.mjs
node scripts/version.mjs check
```

## Fail-closed permission and audit integrity (item 2 continued)

The permission evaluator now rejects malformed runtime state, malformed rules, unknown risks and invalid requests; an explicit workspace allow rule or Auto-all no longer suppresses fresh confirmation for dangerous operations. Plan still denies mutations and explicit deny rules retain precedence. This is a conservative correction, not a new execution route or a persistent-rule editor. The Node audit writer serializes concurrent callers by canonical path and acquires a same-directory exclusive lock before appending. It verifies the whole existing SHA-256 chain, rejects incomplete records, malformed records/UTF-8, symlinks, multiply-linked/nonregular files and file identity changes, normalizes redacted event data to its actual stored JSON, and fsyncs each append. Limits are 4 MiB per log and 64 KiB per record. The existing per-session private audit directories remain the intended boundary. A competing writer fails with AUDIT_BUSY; a crash can leave a stale lock, which must not be removed until the operator verifies no writer remains. No automatic repair, deletion or rotation is performed. A damaged or full audit can stop an operation/session; a failure recording a completion cannot roll back an already executed effect. The chain checks semantic JSON integrity, not raw byte equivalence or truncation of a valid suffix; it cannot protect against a hostile local administrator/same-user process or a rewritten chain without a separately trusted anchor. Filesystem identity/locking behavior on Windows and network filesystems is unverified. These are Node-side changes; Android native audit persistence is unchanged. No new UI strings, dependency or lockfile changes.

Executed: 105 Node security/build tests + seven isolated TypeScript tests (112 total, zero failures/skips), all six pure Kotlin/JVM policy suites, i18n structural parity (536 keys each in 12 locales), version synchronization, JavaScript syntax and git diff --check. Eight new tests cover dangerous-rule precedence, malformed state, 32 concurrent appenders, a pre-existing writer lock, corrupted earlier records, incomplete/invalid records, bounded size/UTF-8, symlink/hard-link destinations and a directory destination. Full dependency-based lint/typecheck/Vitest/Playwright, public android.jar linkage, Rust/native compilation, actual Gradle/Windows release builds, live providers, Bubblewrap isolation, and device behavior remain **unverified**. The complete nine-item delivery remains incomplete. No remote main update or release.

```bash
node --test tests/security/audit-integrity.test.mjs
node --test tests/security/*.test.mjs tests/build/*.test.mjs
node --experimental-strip-types --test tests/isolated/*.test.mjs
bash scripts/test-android-policies.sh
node scripts/check-i18n.mjs
node scripts/version.mjs check
```


## Consolidated desktop remote integration and verification

The Settings remote workspace is now available in the native desktop application as well as Android. It uses the existing certificate-verified HTTPS host, short-lived single-use invitation, revocable session and read-only permission policy. The authenticated `/v1/audit` endpoint accepts only fixed tool/status names and an optional exact SHA-256 action hash, at most 256 records per session. Client reports are explicitly prefixed `client_` in the durable host audit and are never interpreted as permission or proof of host execution. The client also validates the audit payload before transmission. Manual reads request audit recording before showing the exact review; denied or failed audit requests do not invoke the read tool. Local approval is tied to the same session generation, origin and expiry, not transferable to a replacement session. Host-side independent review and audit remain mandatory. On desktop the remote agent records client approval events through that endpoint; the Android agent retains the existing private native audit. Closing or cancelling may prevent a final cancellation record from reaching the host. A malicious authorized client could fabricate its own metadata assertions, which are kept distinct from actual host-side reviews. The endpoint provides no read, write, command or permission escalation capability. Both app and server must use the matching candidate protocol. Actual desktop/Android WebView, provider and device behavior remain **unverified**. No new UI strings, dependencies or capability grants were added.

Executed in this checkpoint:
- `node --test tests/security/*.test.mjs tests/build/*.test.mjs`: 107 passed, no skips/failures.
- `node --experimental-strip-types --test tests/isolated/*.test.mjs`: 7 passed, no skips/failures.
- `bash scripts/test-android-policies.sh`: six pure Kotlin/JVM policy suites passed, not an Android SDK compilation.
- `node scripts/check-i18n.mjs`, `node scripts/version.mjs check`, JavaScript syntax, 88 TypeScript/TSX syntax transpilation checks (not dependency-aware typecheck), workflow YAML parsing, shell syntax and `git diff --check` passed.
- `npm ci --offline --no-audit --no-fund`: blocked by uncached `vite-6.4.6.tgz` (`ENOTCACHED`). Direct Git transport failed DNS. Android public android.jar, Rust toolchain, Gradle native project builds, actual OS sandbox isolation and Windows installer were unavailable. Do not interpret these as passing results. Full line-by-line compilation/lint acceptance across all earlier changes is incomplete.

### Reproducible verification by requirement

```bash
# 1: credential backup, pure crypto; real biometric/device tests are in ANDROID-AGENT-TEST.md
node --experimental-strip-types --test tests/isolated/crypto-languages.test.mjs
# 2: agent, permissions, audit, edits, commands (pure and fixture tests)
node --test tests/security/permissions.test.mjs tests/security/agent-session.test.mjs tests/security/audit-integrity.test.mjs tests/security/read-agent.test.mjs tests/security/edit-overlay.test.mjs tests/security/diagnostic-runner.test.mjs tests/security/sandbox-command.test.mjs
# 3: workspace and TLS remote integration
node --test tests/security/read-only-workspace.test.mjs tests/security/single-file-edit.test.mjs tests/security/remote-read-client.test.mjs tests/security/remote-read-server.test.mjs
# 4: token/cache
node --test tests/security/tool-output.test.mjs tests/security/gemini-public-cache.test.mjs
# 5 and 7: native-independent policies and foreground voice logic
bash scripts/test-android-policies.sh
node --experimental-strip-types --test tests/isolated/voice-session.test.mjs
# 6: language dictionaries
node scripts/check-i18n.mjs
# 7–9: all runnable regression/build-script tests and release transactions
node --test tests/security/*.test.mjs tests/build/*.test.mjs
node --experimental-strip-types --test tests/isolated/*.test.mjs
node scripts/version.mjs check
# Full application gates (dependency installation required, not verified here)
npm ci
npm run check
npx playwright install --with-deps chromium
npm run test:e2e
# Target-host Linux namespace acceptance (non-root, configured Bubblewrap)
node tests/manual/sandbox-integration.mjs
# Android, configured SDK/NDK runner; see RELEASING.md for signing and exact release steps
npm run tauri:android:init -w @forge-ai/desktop -- --ci --skip-targets-install
node scripts/configure-android-project.mjs
npm run tauri:android:build -w @forge-ai/desktop -- --apk --debug --ci
# Windows runner
npm run tauri:build -w @forge-ai/desktop -- --bundles nsis,msi
# Archive integrity
git fsck --full
```

The manual and instrumented-device gates in ANDROID-AGENT-TEST.md and ANDROID-PERMISSIONS.md are still required. See PHASE2-REPORT.md for remaining core work, and RELEASING.md for the hosted release workflow and commands. Do not run a real release before all applicable gates pass.

## CI/build handoff candidate

The existing Release workflow now accepts an explicit manual `verify_only=true` input. It runs the same preflight and Windows/Android jobs, then validates and uploads the complete native artifact set and SHA-256 manifest for two days without publishing or mutating tags/releases. The publish script has a second independent build-only refusal guard. The Android job also requires the actual Android 36 SDK jar and runs Gradle lint on the universal debug/release variant (minSdk 24); this is a hosted verification gate, not evidence that native compilation or lint has already succeeded. Ordinary CI remains free of heavy native jobs. All pre-existing test suites and permissions remain intact.

The original uploaded ZIP contained no `.git`; the reconstructed snapshot's tree is `b44e2ba5aebc0c8e7b0a563ec1b5b21b18c2f502`, corresponding to original main `eade6ab8b298da5d009f6f191c3f8aa64781fd76`. The new `scripts/import-candidate.sh` checks the real origin, exact base commit and tree, clean checkouts and linear candidate history, then replays complete trees onto the real main ancestry. It performs only a fast-forward/non-force update and optional normal push. Three disposable local Git fixtures passed (including push to a local bare remote and rejection of changed bases). The script is not a real GitHub push; direct Git transport in this environment fails DNS, and the connector has no whole-working-tree upload operation. The remote main was checked and remains at the original commit. The accumulated candidate history has more than nine commits; it does not meet the one-commit-per-item requirement. It has not been squashed or force-pushed.

Executed in this checkpoint:
- 111 Node security/build tests and seven isolated TS tests (118 total, no failures or skips).
- All six Kotlin/JVM policy suites.
- i18n parity, placeholders and plural validation, 536 keys per locale; ten machine-translated dictionaries require human review.
- Version synchronization, workflow YAML parsing and embedded Bash syntax, changed JavaScript syntax, `git diff --check`, unchanged dependency lockfiles and executable CLI mode.
- A dependency-free TypeScript diagnostic scan found no unused-local/parameter diagnostics. Missing dependency declarations prevented a meaningful full typecheck; this is **not** a lint or typecheck pass.

**Unverified:** full dependency installation, ESLint, full TypeScript, Vitest, Playwright, actual GitHub Actions, Kotlin against public android.jar, Gradle lint and APK/AAB, Rust and Windows MSI/EXE, device tests, real Gemini, Bubblewrap acceptance. The remaining requirements are not resolved by the new build-only workflow: complete local desktop native agent adapter and permissions UI, direct in-place SAF writes with a safe native boundary, general reviewed Android/Windows command runner, complete remote/device-agent execution integration and applicable instrumented-device tests. This is a source candidate for initial CI verification, not a fully implemented or verified release.

```bash
# In the candidate checkout
node --test tests/security/*.test.mjs tests/build/*.test.mjs
node --experimental-strip-types --test tests/isolated/*.test.mjs
bash scripts/test-android-policies.sh
node scripts/check-i18n.mjs
node scripts/version.mjs check
# On a network-enabled build host
npm ci
npm run check
npx playwright install --with-deps chromium
npm run test:e2e
# Once imported into real main (see RELEASING.md)
gh workflow run release.yml --ref main -f version=0.1.0 -f verify_only=true
```

## Main integration checkpoint

The exact 149-path transfer was hash-verified and reconstructed in nine numbered commits on the original main ancestry. The Android size fix from the obsolete branch is retained: optimized release variant, stripped Rust release symbols, and local debug-key signing when release secrets are absent. The native build-only gate is triggered on the initial main push; it does not create tags or publish a release. The one-time CI job attempts deletion of only the explicitly requested obsolete branch using its exact expected head lease. These hosted jobs and physical device checks are not yet verified. Local reruns: 111 Node security/build tests, seven isolated TypeScript tests, six pure JVM Android policy suites, version and locale checks; all passed. The modified Android preparation fixture also passed locally. Full native agent requirements remain incomplete as described in the consolidated table. Do not claim a complete release.

## Android native original-file checkpoint (2026-12-11)

Implemented the optional, separately reviewed in-place overwrite for a single existing local SAF document (UTF-8, max 32 KiB). The original workspace grant remains read-only. The Android system Open Document picker must return the exact existing external-storage provider document ID with read/write flags; a separate one-use foreground commit is required. Native code compares device and inode for both descriptors, requires a regular single-link file and a nonblocking exclusive advisory lock, verifies the exact old and new SHA-256 values, records a private bounded recovery checkpoint before writing, performs positional writes and sync, and verifies the result. No new broad storage permission or direct model-controlled write operation. Existing copy export remains available. Recovery text is read locally on explicit request; exact reviewed restoration and explicit version-checked checkpoint deletion are supported. Unreadable current files require manual recovery from the displayed original text. Checkpoints remain app-private, unencrypted, excluded from device/cloud backup; up to 32 are kept, with no automatic eviction. The direct overwrite is **not atomic** across power failure or uncooperative concurrent external writers; the UI warns before opening the picker and before commit. Unsupported providers, nonregular files, denied grants, stale hashes or failed locks fail closed.

The pure Kotlin exact-byte/checkpoint tests were run locally against Git-blob-identical files; passed. Actual Android framework compilation, lock/grant/provider behavior, interruption recovery and Windows installer are **unverified**. Native build-only verification is enabled for relevant main pushes; it does not create releases or tags. The remaining desktop local agent, command runner, remote execution, permission UI and real device verification are not complete. See acceptance tests below.

## Windows native single-file agent (2026-12-11)

Implemented the Windows Tauri file editor using the OS Open File dialog (no model-supplied absolute paths or filesystem/shell plugin). Only existing local fixed-drive UTF-8 files up to 32 KiB are eligible. The selected file is held by an exclusive Windows handle; the native boundary checks disk file type, single hard link, no reparse point, final resolved path and stable file identity. The shared agent uses the active chat model and requires explicit per-read, action and hunk reviews. A staged native write requires a fresh exact old/new hash and a one-use ticket, followed by separate review. A bounded private recovery checkpoint is synced before writing; restoration and explicit version-checked deletion are supported. Writes are verified but not atomic, and checkpoints are not encrypted. The main chat toolbar now opens workspace tools on Android and Windows. No general native command runner, multi-file Windows workspace, or full remote execution is claimed.

Native Windows tests are wired into the Windows verification build, but Rust compilation, picker behavior, and device-level execution are **unverified** at this commit. Do not treat this partial implementation as a full agent release. Actual Android framework behavior is also unverified. Frontend and security checks previously passed on Android-edit commit ef39e24; native verification failed at its E2E preflight. The separate scrolling regression correction e7b3342 is pending verification.
