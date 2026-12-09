# Build report

**Date:** 2026-12-08  
**Scope:** Windows and Android GitHub Actions build pipeline.  
**Status:** Workflow and project configuration authored; native builds have not been run in this environment.

## Verified locally

| Check | Result | Evidence |
|---|---|---|
| Node.js availability | Verified: `v22.16.0` | `node --version` |
| npm availability | Verified: `10.9.2` | `npm --version` |
| Java availability | Verified: OpenJDK `21.0.12.1`; not the CI JDK 17 | `java -version` |
| Rust / Cargo | **Unavailable** | `cargo` and `rustc` not on PATH |
| Gradle / Android SDK | **Unavailable** | `gradle` and `sdkmanager` not on PATH |
| GitHub workflow linter | **Unavailable** | `actionlint` not installed |
| PowerShell | **Unavailable** | `pwsh` not installed; Windows artifact collection script not executed locally |
| Security policy tests | **11 passed** | `node --test tests/security/*.test.mjs` |
| Android Gradle preparation tests | **3 passed** | `node --test tests/build/*.test.mjs` |
| Combined direct Node tests | **14 passed** | `node --test tests/build/*.test.mjs tests/security/*.test.mjs` |
| i18n parity | **PASS**: `en` 181 keys, `fa` 181 keys | `node scripts/check-i18n.mjs` |
| JSON config syntax | Verified by JSON parser during edit/check | `tauri.conf.json`, capability, package and locale JSON |
| Workflow YAML syntax | Parsed successfully with PyYAML | `.github/workflows/ci.yml`, `.github/workflows/release.yml`; GitHub Actions semantics still unverified |
| Bash workflow blocks | PASS with `bash -n` | All non-Windows `run` blocks in both workflows |
| Platform capability smoke test | PASS using Node 22 experimental TypeScript stripping | Android is chat-only, tools false, no native Android secret storage |
| `git diff --check` | PASS | No whitespace errors in the working changes |
| Android Gradle patch script | Verified against synthetic Gradle/manifest fixtures, including optional signing config | `tests/build/configure-android-project.test.mjs` |

## Unverified — must run in GitHub Actions

The following have **not** been run here and must be treated as unverified until the corresponding workflow is green:

- `npm ci`, because the supplied repository had no `package-lock.json` and the npm registry could not be reached from this environment. An offline lockfile attempt failed because the package metadata was not cached; the online attempt timed out. The supplied archive had neither `package-lock.json` nor `apps/desktop/src-tauri/Cargo.lock`. CI bootstraps and commits both on a branch push if missing, and generates a temporary npm lockfile before `npm ci` on PRs/first-run checkouts. This bootstrap behavior has not yet been executed on GitHub.
- `npm run lint` was attempted and stopped with `eslint: not found`.
- `npm run typecheck` was attempted and stopped because `@types/node`, `vite/client` and `vitest/globals` definitions are not installed.
- `npm test` was attempted and stopped with `vitest: not found`.
- `npm run build` was attempted and stopped at TypeScript because `vite/client` type definitions are missing; Vite itself is not installed.
- Rust compilation and Tauri Windows build (`tauri build --bundles nsis,msi`); Cargo/Rust are unavailable here.
- Tauri Android project generation (`tauri android init`), Android Gradle configuration against the actual generated template, Android NDK/Rust cross-compilation, APK/AAB assembly and installation on a physical device.
- Release APK/AAB signing with repository secrets, and debug-signed APK installation when secrets are absent.
- GitHub Release creation and checksum attachment.
- Real 380px Android WebView layout and keyboard behavior. Responsive CSS, safe-area handling, a mobile drawer and VisualViewport resizing have been added, but no Android emulator/device test was run.
- GitHub Actions workflow execution and artifact paths on Windows/Ubuntu runners. The YAML parses locally, but `actionlint` and GitHub's workflow evaluator were not available here.

## Implemented pipeline/configuration

- `.github/workflows/ci.yml`: push and pull-request checks using Node 22, npm, Cargo cache, lint, typecheck, unit tests, direct security tests, Android preparation tests, i18n parity and Vite build.
- `.github/workflows/release.yml`: Windows NSIS/MSI, Android APK and signed AAB when all signing secrets exist, fallback debug-signed APK, workflow artifacts for manual runs, SHA-256 checksums and tag-based GitHub Releases.
- `apps/desktop/src-tauri/src/lib.rs` and `Cargo.toml`: Tauri 2 mobile library entry point and shared crate types.
- `apps/desktop/src-tauri/src/main.rs`: desktop binary delegates to the shared library.
- `apps/desktop/src-tauri/tauri.conf.json`: stable app identifier `com.forgeai.app`, Android minSdk 24; Tauri derives Android versionCode from the semantic app version.
- `apps/desktop/src-tauri/capabilities/default.json`: only `core:default`; no filesystem or shell permissions.
- `scripts/configure-android-project.mjs`: CI-time Android Gradle/manifest configuration and optional release signing setup.
- `apps/desktop/src/capabilities.ts`: centralized platform detection. Android is Chat-only and reports no native secret storage.
- Android UI is localized in English and Persian. It displays the Chat-only notice and a warning that API keys are memory-only.
- `src-tauri/gen/android` and signing files are gitignored; Tauri generates the Android project during CI rather than committing generated Gradle files.

## Known limitations and security posture

1. **Android is Chat-only.** Workspace tools, file access, shell execution, Git mutation and the coding-agent loop remain disabled. `workspaceToolsEnabled` is hard-coded false in the central capabilities module. The permissions package and its policy have not been weakened or connected to an executor.
2. **Android Keystore is not implemented.** The current `keyring` dependency is configured for desktop OS backends, not Android. Android therefore uses a volatile in-memory secret store; keys are cleared when the app process exits. The settings UI shows a localized warning. Do not treat API keys as encrypted or persisted on Android.
3. **Target SDK 36 (Android 16).** The CI preparation script sets `compileSdk = 36`, `targetSdk = 36`, `minSdk = 24` and Gradle `ndkVersion = 30.0.16248370`. The Android SDK setup step installs platform `android-36`, Build Tools `36.0.0` and NDK `30.0.16248370` (the NDK r30 LTS release, with 16 KB page-size support). API 36 is the stable Android 16 SDK and meets Google Play's target API requirement effective August 31, 2026. This build intentionally does not request broad local-network access, so Ollama or other LAN-only endpoints may not work on Android. Public HTTPS provider APIs are the intended mobile path.
4. **Signing behavior.** With all four Android signing secrets, the workflow produces a release APK and AAB signed with the configured upload key. If any are absent, it produces only a clearly named debug-signed APK. A debug-signed APK is installable for testing but is not a Play Store upload artifact.
5. **Generated Android project.** The Gradle project is generated in CI and patched by a script that fails closed when expected Gradle blocks are not found. The script passed fixture tests, but the actual generated Tauri template remains unverified until CI runs.
6. **Windows signing.** No Authenticode certificate is configured, so Windows installers are unsigned and may trigger SmartScreen unknown-publisher warnings.
7. **No claim of installability yet.** The workflow is authored, but until both Windows and Android jobs pass and the artifacts are installed/tested, no `.exe`, `.msi`, `.apk` or `.aab` build is claimed to work.

## Relevant upstream references

- Tauri Android prerequisites and mobile targets: https://v2.tauri.app/start/prerequisites/
- Tauri Android build, APK/AAB and versionCode behavior: https://v2.tauri.app/distribute/google-play/
- Tauri Android signing: https://v2.tauri.app/distribute/sign/android/
- Tauri 2.12 Android template update (the release workflow explicitly pins stable API 36 after the API 37 package could not be resolved by sdkmanager in run 48138381940): https://v2.tauri.app/blog/tauri-2.12/
- Android 17 / API 37 and local-network behavior: https://android-developers.googleblog.com/2026/06/Android-17.html
- Android 16 KB native-library alignment and NDK requirements: https://developer.android.com/guide/practices/page-sizes
- GitHub Play target API policy: https://developer.android.com/google/play/requirements/target-sdk

## Follow-up: Release workflow failures (2026-12-08)

GitHub Actions Release run `48138381940` exposed two independent issues:

- Android setup: `sdkmanager` could not resolve `platforms;android-37`. The workflow and Gradle preparation script are being aligned on stable Android 16 / API 36, which satisfies the Google Play target API requirement effective August 31, 2026. NDK r30 remains pinned to the published LTS version.
- Windows security test: the test attempted to create both `Project` and `PROJECT`. On the default case-insensitive Windows filesystem, the second `mkdir` correctly returns `EEXIST`. The test now checks for case-collision rejection on filesystems that can represent both entries, and checks canonical case-insensitive resolution when they cannot.

**Unverified:** these follow-up changes have not yet passed a fresh Windows/Ubuntu GitHub Actions run. Native Windows installers and Android APK/AAB remain unverified until the release workflow succeeds and the artifacts are installed/tested.

## Follow-up: GitHub Actions TypeScript failure (2026-12-08)

The first CI run reported TypeScript errors in `apps/desktop/vite.config.ts`, `apps/desktop/src/i18n/index.ts`, and `apps/desktop/src/hooks/useChat.ts`. The source fixes prepared against the delivered repository snapshot are:

- Normalize the React Vite plugin type at the config boundary with `PluginOption`; this is a type-only assertion and does not change the plugin or runtime behavior.
- Give `@forge-ai/i18n` a conventional package-root export (`./src/index.ts`) that re-exports the English and Persian JSON dictionaries; the desktop app now imports from `@forge-ai/i18n` instead of wildcard JSON subpaths.
- Merge optional token usage with `...(usage ?? {})` so the spread operand is always an object.

Locally re-run and passed: 11 security Node tests, 3 Android preparation Node tests, 181-key English/Persian parity check, static package/JSON checks, and `git diff --check`.

**Still unverified:** the full TypeScript check and Vite build. `npm install` could not complete in this environment because registry access timed out, so the exact GitHub runner toolchain must confirm the fix. The supplied ZIP's Git HEAD is `aab2f76`; the GitHub Actions screenshot refers to commit `5ecfc10`. Apply the patch to that branch only after checking that the three affected files have not materially changed since this snapshot.
