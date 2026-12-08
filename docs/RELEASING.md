# Releasing ForgeAI

ForgeAI Windows and Android packages are built on GitHub-hosted runners. You do not need Rust, Visual Studio, Gradle, the Android SDK or Android Studio on your own computer.

## 1. Create the GitHub repository

Install Git and GitHub CLI, then authenticate:

```powershell
gh auth login
```

From the ForgeAI repository root, create a private repository and push the current branch:

```powershell
gh repo create forge-ai --private --source . --remote origin --push
```

If the GitHub repository already exists, add it as the remote and push:

```powershell
git remote add origin https://github.com/<OWNER>/forge-ai.git
git push -u origin HEAD
```

The CI workflow creates and commits `package-lock.json` and `apps/desktop/src-tauri/Cargo.lock` on the first branch push if they are missing. For pull requests or first-run race conditions it creates a temporary npm lockfile before `npm ci`. If branch protection prevents the bot from pushing the generated lockfiles, allow the GitHub Actions bot to update lockfiles or use a trusted GitHub Codespace/runner with Node 22 and Rust stable to generate them. The commands are:

```bash
npm install --package-lock-only
cargo generate-lockfile --manifest-path apps/desktop/src-tauri/Cargo.toml
git add package-lock.json apps/desktop/src-tauri/Cargo.lock
git commit -m "build: add dependency lockfiles"
git push
```

You do not need to install Rust on your own computer; run the Cargo command on the GitHub runner/Codespace if required.

## 2. Configure Android release signing (optional, recommended for Play Store)

A release APK/AAB is signed with your upload keystore only when **all four** repository secrets exist. If any secret is missing, the workflow still creates a debug-signed APK that can be installed directly on a phone, but it does not create a Play Store AAB.

Generate a keystore with JDK `keytool` (PowerShell):

```powershell
keytool -genkey -v -keystore "$env:USERPROFILE\forgeai-upload.jks" -storetype JKS -keyalg RSA -keysize 2048 -validity 10000 -alias forgeai-upload
```

Keep the `.jks` file and passwords private. Do not commit the keystore or Gradle signing properties.

Encode the keystore as Base64 on Windows PowerShell:

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("$env:USERPROFILE\forgeai-upload.jks")) | Set-Content -NoNewline "$env:USERPROFILE\forgeai-upload.jks.base64"
```

Add these exact secrets under **GitHub repository → Settings → Secrets and variables → Actions → New repository secret**:

| Secret name | Value |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | Entire contents of `forgeai-upload.jks.base64` |
| `ANDROID_KEYSTORE_PASSWORD` | Keystore password entered in `keytool` |
| `ANDROID_KEY_ALIAS` | `forgeai-upload` |
| `ANDROID_KEY_PASSWORD` | Key password entered in `keytool` |

You can also add them using GitHub CLI:

```powershell
Get-Content -Raw "$env:USERPROFILE\forgeai-upload.jks.base64" | gh secret set ANDROID_KEYSTORE_BASE64
gh secret set ANDROID_KEYSTORE_PASSWORD
"forgeai-upload" | gh secret set ANDROID_KEY_ALIAS
gh secret set ANDROID_KEY_PASSWORD
```

The password commands prompt for the value when run without piped input. Never paste secrets into source files, workflow YAML, issues or commits.

## 3. Create a release

Before each release, update the semantic version to the same value in the root `package.json`, `apps/desktop/package.json`, and `apps/desktop/src-tauri/tauri.conf.json`. Commit and push that version bump, then wait for CI to pass. Tauri derives Android `versionCode` from `tauri.conf.json > version`, so each Play Store update must use a higher semantic version.

Create and push the version tag:

```bash
git tag v0.1.0 && git push --tags
```

The `Release` workflow then:

- Builds Windows NSIS `.exe` and MSI `.msi` installers on `windows-latest`.
- Generates the Tauri Android project in CI, configures Android SDK/NDK and builds an APK.
- Builds a signed release APK and `.aab` when all four signing secrets are present; otherwise it builds a debug-signed APK and labels it accordingly.
- Collects all artifacts, generates `SHA256SUMS.txt`, and attaches the files to the GitHub Release.

You can also start **Actions → Release → Run workflow** manually. Manual runs upload a combined `forgeai-release-assets` workflow artifact; they do not create a GitHub Release unless the run is triggered by a version tag.

## 4. Android target and generated project

The Android Gradle project is generated in CI using `tauri android init`; `src-tauri/gen/android` is intentionally ignored by Git. This keeps generated Gradle files and local signing properties out of the source tree. The CI preparation script then enforces:

- Application ID: `com.forgeai.app`
- `minSdk`: 24
- `compileSdk` and `targetSdk`: 37 (Android 17)
- Android Build Tools installed by the runner: `36.0.0`.
- Android `versionCode` is derived from the app's semantic version by Tauri; increment the tag/version for each Play Store update.
- NDK `30.0.16248370` for 16 KB-aligned native libraries.
- `android.permission.INTERNET` for HTTPS provider API calls

The Tauri capability grants only `core:default`; no filesystem or shell plugin permissions are added. Network access is provided by Android's INTERNET manifest permission and the existing Content Security Policy, not by granting file or shell capabilities.

## 5. Troubleshooting

- **`npm ci` says the lockfile is missing:** allow the first-push bootstrap job to generate and commit it. If branch protection blocks the bot, run the lockfile commands in section 1 and push the commit.
- **Windows NSIS/MSI bundle missing:** inspect the Tauri build log and confirm both bundle targets remain enabled in `tauri.conf.json`. Do not rename or fabricate an installer if the build did not produce it.
- **Windows SmartScreen warning:** Windows installers are not Authenticode-signed in this pipeline because no Windows signing certificate was requested/configured. Users may see an unknown-publisher warning until a code-signing certificate is added.
- **Android SDK package not found:** check that `platforms;android-37`, `build-tools;36.0.0` and `ndk;30.0.16248370` remain available from the Android SDK repository and match the versions in `.github/workflows/release.yml`.
- **Android Gradle project preparation fails:** inspect `apps/desktop/src-tauri/gen/android/app/build.gradle.kts` in the failed runner logs/artifacts. The preparation script fails closed if the generated Gradle DSL no longer matches the expected Tauri template.
- **Only a `debug-signed.apk` is published:** at least one of the four signing secrets is missing or empty. Add all four secrets and rerun the tag workflow. A debug-signed APK is for direct device installation/testing, not Play Store submission.
- **A signed APK will not update an existing installation:** Android requires updates to be signed by the same signing key. Uninstalling the old app removes its local data; back up chats first.
- **Play Store rejects the AAB because the version was already used:** bump the version in the root package manifest, desktop package manifest and `tauri.conf.json`, then create a new tag. Tauri derives Android `versionCode` from the Tauri app version.
- **Play Store rejects the AAB:** confirm the release job used the upload keystore and that the package ID is `com.forgeai.app`. The first Play Store upload and Play App Signing enrollment still require manual setup in Play Console.
- **Ollama or a provider on a local LAN cannot connect on Android:** Android 17 (target SDK 37) restricts local-network access by default. This build intentionally does not request broad local-network access or opt into cleartext HTTP. Use a public HTTPS provider endpoint for now; local Ollama/LAN and plain-HTTP endpoints may not work.
- **API key warning on Android:** API keys are held only in volatile app memory in this build and are cleared when the app process exits. Android Keystore integration is not included yet. Do not store long-lived sensitive keys in this Android build.

## 6. What is not included

Android is Chat-only. Workspace tools, shell commands, Git mutation, the coding-agent loop and native file access remain disabled. The Windows build also does not enable these capabilities. This release pipeline only packages the current app; it does not make the partial Phase 2 policy kernel an executable coding agent.
