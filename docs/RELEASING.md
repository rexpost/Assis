# Releasing ForgeAI

**Candidate only.** This pipeline is designed to build native Windows and Android packages on GitHub Actions, but the updated workflow and native source are unverified until the corresponding CI run succeeds. The native agent/device features described in the roadmap are not release-ready; see `STAGE-C-REPORT.md`.

## Version and release commands

Root `package.json` is the release version source. The offline version script synchronizes the desktop package, Tauri config, npm lockfile's app version metadata, and Cargo manifest/lockfile metadata. No dependency versions are changed. Android uses Tauri's documented `versionName` and `versionCode = major*1000000 + minor*1000 + patch`; the release job inspects the actual APK with `aapt` to confirm both. Stable versions only, with each release higher than existing stable tags; Windows MSI's major/minor bounds are also checked.

From the real repository on `main`, after merging and verifying the candidate:

```bash
git pull --ff-only origin main
node scripts/version.mjs check
node scripts/version.mjs bump 0.1.1  # example only; choose a NEW higher version
node scripts/version.mjs check 0.1.1
git add package.json package-lock.json apps/desktop/package.json apps/desktop/src-tauri/tauri.conf.json apps/desktop/src-tauri/Cargo.toml apps/desktop/src-tauri/Cargo.lock
git commit -m "chore: release 0.1.1"
git push origin main
gh run list --workflow ci.yml --branch main --limit 3
```

Once CI is green, manually run a build-only verification first. Publication is a separate explicit choice:

```bash
# No new tag before dispatch. Build-only is the default.
gh workflow run release.yml --ref main -f version=0.1.1 -f verify_only=true
# Only after native/device acceptance and review:
gh workflow run release.yml --ref main -f version=0.1.1 -f verify_only=false
```

Release is now `workflow_dispatch` only. Main pushes and tag pushes no longer launch native builds. Manual dispatch requires the version already committed to main and creates its tag only after both native builds pass. The publish script refuses to overwrite an existing release or tag. No scheduled or post-release run deletion is performed; Actions artifacts expire according to their two-day retention. If a job is cancelled, GitHub is unreachable or tag protection blocks deletion, automatic rollback may not finish; check `gh release list` and `git ls-remote --tags origin` before retrying. Do not delete an existing published release or reuse its version.

## Android signing (optional)

Configure all four repository secrets for release APK and AAB signing. Only when all four are absent does the workflow build a clearly named debug-signed APK for sideloading, not Play Store submission. Partial configuration fails closed; the logs identify missing secret names, never values. The Android job attempts to remove its temporary signing files even if a build fails.

| Secret | Value |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | Base64-encoded upload keystore |
| `ANDROID_KEYSTORE_PASSWORD` | Keystore password |
| `ANDROID_KEY_ALIAS` | Upload key alias |
| `ANDROID_KEY_PASSWORD` | Upload key password |

Generate and store signing keys securely; never commit them. Example in PowerShell:

```powershell
keytool -genkey -v -keystore "$env:USERPROFILE\forgeai-upload.jks" -storetype JKS -keyalg RSA -keysize 2048 -validity 10000 -alias forgeai-upload
[Convert]::ToBase64String([IO.File]::ReadAllBytes("$env:USERPROFILE\forgeai-upload.jks")) | gh secret set ANDROID_KEYSTORE_BASE64
gh secret set ANDROID_KEYSTORE_PASSWORD
"forgeai-upload" | gh secret set ANDROID_KEY_ALIAS
gh secret set ANDROID_KEY_PASSWORD
```

Debug APKs use the runner's debug key; different runs may not support in-place upgrades unless signed with the same key. Back up data before uninstalling. Windows installers are not Authenticode-signed unless a separate signing setup is added.

## Build and verification

A preflight checks the source, monotonic version, unused release tag, frontend quality, security tests and one functional E2E run (the optional visual matrix can be requested separately in CI). Windows and Android build separately, only in release. Windows requires NSIS `.exe` and MSI `.msi`; Android requires an APK, verifies its signature and version with build tools, and requires a signed AAB if all secrets are configured. The generated Android project is ignored by Git; the preparation script enforces app ID `com.forgeai.app`, minSdk 24, compileSdk/targetSdk 36, Build Tools 36.0.0 and NDK 30.0.16248370. No native filesystem/shell capability grants have been added.

After both builds pass, the publish job generates and recomputes a canonical SHA256SUMS manifest covering every nonempty regular installer/package, rejecting duplicate or unexpected entries and unsafe filenames. It creates a new draft with commit-subject notes from the previous stable tag (or the full history for the first release), verifies exact uploaded asset count, names, byte sizes, uploaded state and server-reported SHA-256 digests (including SHA256SUMS.txt), rechecks the tag, and publishes it. A missing or mismatched server digest fails closed instead of publishing. The REST release asset schema documents the digest field: https://docs.github.com/en/rest/releases/assets. The failure handler removes its own unpublished draft and manual tag if possible; the historical pushed-tag rollback utility is retained but no longer automatically invoked. No cleanup workflow deletes runs or release assets; temporary Actions artifacts expire automatically.

```bash
gh run list --workflow release.yml --limit 5
gh run view <RUN_ID> --log-failed
gh release view v0.1.1
gh release download v0.1.1 --dir release-download
cd release-download
sha256sum -c SHA256SUMS.txt
```

Install the `.exe` on Windows and the APK on a physical Android device; confirm storage, biometric prompt, provider connection and locale behavior using `ANDROID-AGENT-TEST.md`. Never mark a build verified from workflow syntax or a successful archive alone.

## Troubleshooting

- Missing/stale lockfiles: update them intentionally on a trusted Node/Rust environment; do not let CI push autogenerated commits. `npm ci` must pass with the tracked lockfile.
- Rate-limit/download errors: npm fetch retries, Cargo network retries, and a bounded retry wrapper on the Tauri build are configured. Inspect compilation failures instead of repeatedly rebuilding.
- Signature or version check fails: do not publish; inspect actual APK metadata/signature, generated Gradle project and Tauri config. Increment version before any new published release.
- Tag rollback fails: verify the release does not exist and the remote tag has not changed; remove only the intended unpublished tag manually, then retry with a valid new tag.

The offline regression suite `node --test tests/build/release-transaction.test.mjs` uses a fake `gh` executable and disposable local repositories to test success, existing tag/release rejection, checksum mismatch, incomplete/duplicate manifests, unexpected/symlink assets, upload/size/digest/state failure, moved-tag protection and rollback. It makes no GitHub API calls. The actual hosted release and cancellation/network-failure cases remain unverified.

## Build-only verification before publication

Once the candidate is present on the real `main`, run the existing Release workflow in its default, non-publishing mode. It uses the same Windows and Android build jobs, signature/version checks, full preflight and native Android SDK/lint gate as a real release. It does not create, change or remove tags or releases. It accepts the current synchronized version even if that version was previously published. The combined `verified-native-installers` Actions artifact contains the installers and `SHA256SUMS.txt` for two days.

```bash
version=$(node -p 'require("./package.json").version')
gh workflow run release.yml --ref main -f version="$version" -f verify_only=true
gh run list --workflow release.yml --limit 3
# After that run finishes successfully:
gh run download RUN_ID -n verified-native-installers -D verified-installers
(cd verified-installers && sha256sum -c SHA256SUMS.txt)
```

The native Android job additionally invokes the universal variant's Gradle lint against the actual installed Android 36 SDK and minSdk 24, failing on Android lint errors rather than treating JVM-only policy tests as a device build. The hosted job itself remains unverified until run.

### Importing the complete source ZIP if direct push is unavailable

The current Phase 3 source ZIP has no `.git`, because the Phase 2 input contained none. Import the source changes using a clean clone of the real repository and review the diff before committing. Do not force-push. The following historical helper is only for a separately supplied candidate with reconstructed Git history; it is not directly usable with this source-only ZIP. The included `scripts/import-candidate.sh` checks that the original real `main` commit is unchanged, that its tree exactly matches the source snapshot, and that both checkouts are clean. It replays the candidate's linear tree history onto that real commit, verifies the final tree, and fast-forwards local `main`. With `--push` it performs a normal non-force push; a changed remote main is refused. It never creates a new branch. Use a clean authenticated clone, not the extracted candidate as the destination.

```bash
# From the extracted candidate folder, using an existing clean real checkout:
bash scripts/import-candidate.sh /absolute/path/to/real/Assis --push
```

## CI layout

- `ci.yml`: PRs and main pushes run frontend checks, the Node host suite, JVM Android policies and browser regressions. Manual dispatch with `visual_audit=true` captures the visual matrix.
- `release.yml`: manual dispatch on main only. `verify_only=true` (default) builds and checks installers without publishing; `verify_only=false` publishes. Native lint, Rust Windows tests, signing, version checks and asset digests are kept.
- No cleanup workflow and no `actions: write` permission; artifacts expire after two days.
