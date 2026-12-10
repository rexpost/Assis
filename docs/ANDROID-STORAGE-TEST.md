# Android storage manual verification — C0

Status: **unverified on a device**. Use only a disposable test provider credential. Keep the same application ID, signing certificate, and a nondecreasing version code when testing an in-place update. Do not uninstall or clear app data between restart and update tests. Never paste actual credentials into logs, screenshots, issue reports, or exports.

## Build and install

```bash
npm install --package-lock-only --ignore-scripts --no-audit --no-fund
npm ci --no-audit --no-fund
npm run tauri:android:init -w @forge-ai/desktop
node scripts/configure-android-project.mjs
npm run tauri:android:build -w @forge-ai/desktop -- --debug --apk
adb devices
find apps/desktop/src-tauri/gen/android/app/build/outputs/apk -name '*.apk'
adb install -r /path/to/compatible-signed.apk
adb shell am start -n com.forgeai.app/.MainActivity
```

On Windows use PowerShell `Get-ChildItem -Recurse -Filter *.apk` to locate the APK. For a release signed with the same key as the previous build, prefer the existing GitHub Release workflow and its configured signing secrets; a debug APK cannot upgrade a differently signed release.

## Checklist (each item unverified until a physical-device run)

- [ ] Fresh install, select provider A, enter disposable key, fetch models and generate a reply. Add provider B with a distinct key, verify no key is reused for the other endpoint. Set different model overrides per chat, favorites, recents, language FA, theme dark; create chat sessions.
- [ ] `adb shell am force-stop com.forgeai.app`; reopen using the launcher or `adb shell am start -n com.forgeai.app/.MainActivity`. Check both providers' credentials by actual requests, not by the masked field. Verify chat/model overrides, profile selection, favorites/recents, settings and sessions.
- [ ] Repeat after a normal swipe-away and device reboot (`adb reboot`). Repeat with abrupt force-stop immediately after Save and after sending a message. Note whether latest in-flight session changes survive; the session writer is asynchronous and debounced.
- [ ] Install the next version over the first with `adb install -r /path/to/new-compatible-signed.apk`. Confirm the same credentials and data. For an update from Stage B, a volatile credential already lost on process termination cannot be recovered; check the localized re-entry message and save the key again.
- [ ] Settings → More → Require device authentication. Confirm the system prompt. Close/reopen settings and try fetch models, chat, replace and remove a key. Cancel a prompt and ensure no operation is performed. Verify device credential fallback, biometric success, failure and cancellation. Disable the gate only after authentication. Test an API 24–29 device as well as API 30+; unsupported authenticators must fail closed.
- [ ] Change enrolled biometrics and retry. The candidate gate is app-level, not a cryptographically authentication-bound Keystore key; enrollment alone may not invalidate the AES key. Do not mark the invalidation requirement passed on this basis. Test actual missing/invalidated key with a debug-only test harness (not a production command) while retaining ciphertext; verify localized error, no automatic key regeneration on read, explicit API key replacement and subsequent success.
- [ ] Simulate restore onto another device with the platform backup/transfer tools. Verify no secure-store ciphertext or WebView data is restored by system backup rules. A settings file must contain neither credentials nor custom headers; import creates fresh profile IDs and prompts for re-entry. Confirm original profiles and keys remain usable. Verify file picker and export destination on Android.
- [ ] Memory: enable it, add/edit/delete a benign preference, restart, verify persistence. Send a `Remember:` proposal; approve one, reject another, check that only approved entries persist. Export benign entries, toggle off/on, then Forget everything, confirm after restarting that entries are gone. Verify the encryption key is removed; corrupted or missing key must be surfaced, not silently replaced. The Android verification warning must remain until all required checks pass.
- [ ] Use a debug APK and `adb shell run-as com.forgeai.app ls -l no_backup/secure-store-v1` to check ciphertext file presence only (not secret content). `adb logcat -d` must not contain the disposable credential. Inspect exported settings and local WebView data using a debug-only harness, not a production permission grant. Verify repeated writes yield distinct IVs, and inspect StrongBox/fallback on devices that support each. Debug builds only support `run-as`; failure in a release build is not evidence that persistence failed.
- [ ] Corrupt primary settings/session records using a debug-only harness. Check recovery from the last good copy and the localized degraded-storage warning. Test denied `navigator.storage.persist()` and storage quota/full disk. Verify no silent reset on corruption.

Do not remove the verification warning or release this as verified until the APK compiles and these tests pass. The optional passphrase-encrypted export is not implemented.
