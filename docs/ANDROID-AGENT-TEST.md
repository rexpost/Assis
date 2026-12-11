# Android agent acceptance gates (not yet passed)

The native SAF reader and foreground read assistant now have an opt-in single-file private-copy editor. The original workspace grant remains read-only. A separately reviewed new document export is supported; in-place writes are not. Restricted Termux diagnostics, TLS remote read-only pairing and manual device controls are present in source. None of these native plugins has been compiled against Android SDK or tested on a device here. Keep the general chat-only capability flag until the full native agent is verified. SAF providers do not generally promise atomic replacement or compare-and-swap. A provider-supplied document ID is opaque, not a filesystem path; resolve by enumerating children of the persisted tree, reject duplicate display names and arbitrary URIs, and let the provider enforce the tree grant.

Manual tests required on API 24 and API 36, and on an actual Android phone:

- Pick a tree, cancel the picker, force-stop, restart, revoke the grant and restart. Confirm no fallback to unrestricted storage.
- Read/list/search nested paths with a non-sensitive fixture. Reject `..`, separators used as path components, foreign URIs, duplicate names, virtual files, malformed UTF-8, revoked permissions and files larger than 256 KiB. Percent characters in names are literal names, never decoded into path or URI syntax. Verify directory limit (1,000 scanned rows), 200 displayed entries and 100 search hits.
- Choose another folder and attempt requests using the old root token; reject them. Deny a new picker and retain the prior valid grant. Disconnect and confirm the prior grant and cached text are no longer usable. Verify changes in contents and listings invalidate versioned caches; Clear cache must drop both caches.
- In Settings, the manual reader does not contact a provider. The opt-in assistant shows the provider origin and exact JSON read request; decline and verify no read or follow-up request. Approve an ordinary text read and inspect audit metadata, no file content. Verify prompt injection in a file cannot enable commands, writes or bypass approval. Test stop, closing Settings, switching providers, backgrounding, malformed responses, HTTP redirects and insecure origins. Approved results can be sent in later requests in that session. Native operations already started may finish even after UI cancellation; verify no further model request occurs.
- Test local and cloud DocumentsProviders, revoked grants and activity recreation. Slow or blocked provider queries can delay the serialized worker; no device-side timeout guarantee is claimed.
- Review exact edits per hunk, reject stale files, undo only unchanged results; ensure denied actions and approvals are audited. Verify interrupted writes and recovery on each supported document provider.
- Confirm absent Termux is disabled with a localized status. With Termux installed, verify explicit user setup and confirmation of each exact command; reject shell bypasses and external storage paths. Never execute arbitrary app-data binaries.
- Pair remote clients via TLS, short-lived one-use token and explicit device approval. Reject expired, replayed and revoked tokens, certificate errors and unauthorized reconnects. Test lost network and pending approvals.

These are requirements, not results. No device or SDK was available in this environment.

## Credential and language regression checklist

- Fresh install: set a provider key, restart, verify persistence. Export plain settings and verify the key is absent. Export encrypted settings with the explicit key option, inspect ciphertext, try the wrong passphrase, then import into a new profile and test the connection. Never use real keys in test logs.
- Empty store: enable strong biometric lock; set and retrieve a new key. Cancel the prompt, add/remove biometrics, restart, confirm invalidated keys are not silently replaced. Explicit removal may require an enrolled strong biometric. Attempt mode changes while credentials or Memory exist: must reject without data loss. Legacy gate (mode 1) must not be described as cryptographic binding.
- Android 24, 28, 30 and 36: test authenticator availability, activity recreation, cancellation, no biometric, repeated rapid requests, atomic-file recovery and interrupted writes. Verify all Kotlin calls compile against generated Tauri Android project and android.jar.
- Select every locale, reload, export/import settings, confirm fa/ar/ur RTL while code/URLs stay LTR. Ten additional locales are machine-translated with no declared English fallback; verify all translated labels and obtain human review before claiming translation quality.

### Foreground manual contacts and dialer (native build/device unverified)

- Open Settings > Device tools on a clean install. It must start disabled; opening Settings must not trigger the Android contacts prompt. Enable the switch explicitly, type a synthetic contact query, review the exact text, and deny. No OS prompt, search, or contact result should follow; the private audit should record denial. Approve a second query: READ_CONTACTS may now be requested. Deny/revoke it and verify an honest localized error; grant it and explicitly retry if focus was not restored during the permission callback.
- Verify exact local search, empty search rejection, maximum 30 displayed results / 100 cursor rows, escaped bidi/control characters in names, and no contact data in model requests or audit records. Use a dummy contact with a hostile name. Disable tools or leave the foreground during a slow search; no result should be delivered, and the query receives cancellation (a provider may ignore cancellation).
- Select a dummy contact or enter a synthetic number. The review must identify the name and number and require Allow once. Deny: no dialer. Approve: Android opens ACTION_DIAL, not ACTION_CALL. Do not actually place a call. Verify invalid URI/USSD/post-dial/control strings are rejected, and an unavailable dialer produces a localized error.
- Returning from the dialer should require re-enabling the switch if the Activity stopped. Check local audit `device-tools-audit.jsonl` for approvals, denials, outcomes and switch state, without contact names, search terms or numbers. Verify lifecycle cancellation and a revoked grant on a real device. Native direct calls, Always approval, agent invocation, voice and file organization are not implemented here.

## Foreground voice acceptance (unverified on device)

- Install a fresh APK, leave the device-tools switch off, and verify voice controls cannot record or play. Opening the chat must not show a microphone runtime prompt.
- Enable device tools in Settings, return to chat, choose Dictate message, deny the exact review; there must be no OS permission prompt. Allow once, deny the OS grant; no capture. Allow once again and grant microphone access; if focus has not returned, retry explicitly. Check the visible operation indicator and Android microphone indicator.
- Dictate a Persian phrase in fa UI, then switch to en and repeat in English; confirm the transcript appears in the active draft only and nothing is sent until the user presses Send. Unsupported language, offline/absent service and empty recognition must fail with a localized error.
- Start dictation, cancel, switch conversation, open Settings, press Home, lock the device, or pull the notification shade. Verify the recognizer releases the mic, no result leaks into a different session and no background capture occurs. Wait 30 seconds for timeout; check repeated attempts cannot overlap. Revoke the OS grant and disable the global switch during each stage.
- Generate a short complete reply; choose Read last reply, inspect the exact text, deny (no audio); allow once (installed engine reads the selected text). Check unsupported fa voices and long replies (over 1200 UTF-16 code units) are rejected, cancel during initialization/playback, and verify Home/lock/kill-switch stops sound. No automatic reply playback is expected; hands-free dictation has its own explicit bounded review below.
- Verify metadata-only audit contains approvals/denials, completion/cancellation/errors and no transcript, audio or spoken reply. Verify the voice flow never requests CALL_PHONE or all-files access. Test with actual Android 24+ devices/emulators and a real speech engine; the pure policy JVM test is not a native integration test.

### Direct call acceptance (unverified on hardware)

Use a consenting test recipient and a SIM/device with telephony. Never use an emergency number or an unsolicited recipient.

1. Fresh install: open Settings, enable device tools, search a named contact; ensure direct call starts off and normal dialing opens the system dialer without a CALL_PHONE request.
2. Enable direct calls: ensure this alone requests no OS permission and starts no call. Select a named ordinary-number contact, verify name and full number, then deny; no call or permission request.
3. Approve preparation and deny Android CALL_PHONE. Ensure no call. Retry and grant: ensure no call until the second review. If the permission dialog interrupted focus, repeat the reviewed preparation.
4. In the final review, verify canonical full number and contact name. Deny, wait over 30 seconds, hide the app or disable the feature in separate attempts; none may dispatch a call. Confirm a fresh review exactly once; verify the system initiates a call to the intended recipient. A second submission of the same ticket must fail. Return to the app: both switches must be off after an Activity stop.
5. Revoke CALL_PHONE in Android settings; test repeated approval. Check a device without telephony, short/anonymous numbers, and a malicious-looking contact label; no fallback or model-initiated call. Confirm that audit rows contain only action/outcome/time, no names or numbers.

### Termux diagnostics (manual foreground handoff)

- Without Termux installed, enable device tools: compatible service must be reported missing and there must be no runnable command. Test a compatible official Termux build, not a package impersonator.
- Set `allow-external-apps=true` in `~/.termux/termux.properties`, restart Termux, request its `com.termux.permission.RUN_COMMAND` permission only after pressing the permission button. Deny it and verify no launch. Grant it (in Android settings under additional permissions if required), return and verify a new explicit review is still mandatory.
- Review and deny `pwd`; no service starts. Review and approve it; inspect Termux, not ForgeAI, for the working directory. Repeat for installed Git/Node/npm/Python; missing commands may be rejected by Termux. ForgeAI reports dispatch only, not success.
- Disable the global switch, leave foreground, revoke permission, or uninstall Termux; no subsequent command dispatch. Already handed-off processes are owned by Termux and are not cancellable by ForgeAI. Check audit for approval/denial/dispatch without any command output. Arbitrary paths, shell syntax and model-generated command execution are deliberately unsupported in this checkpoint.

### Remote workspace client (Android WebView unverified)

- Run the foreground Linux host with a non-sensitive fixture folder, a valid certificate and a private authenticated route. Use an invitation before its two-minute expiry; do not copy it to logs. Confirm exact host origin on Android and approve pairing on the host. A declined, expired, malformed or replayed invitation must fail; no silent reconnect.
- Use Settings > Remote workspace. Verify the last-known connection status, exact read/list/search approval on the phone and separate approval on the host. Deny a read at either end. Reject traversal, write/command requests, redirects, untrusted certificates, oversized replies and expired/revoked credentials. Verify no remote call happens merely by opening the panel. Manual reads must not contact the model.
- Optional QR: on the host with `qrencode` installed, set `FORGEAI_PAIR_QR=1`; use a privately selected small PNG/JPEG image if BarcodeDetector supports QR on the phone. The decoded text must not trigger pairing. Multiple/invalid codes must fail. If unsupported, paste the invitation manually. Never save or share a live invitation image.
- Start the remote read-only assistant: confirm provider origin and exact remote request separately, then approve on the host. Inspect metadata audits on both sides. A hostile file cannot authorize more actions, writes, commands or permission changes. Deny a model action, cancel while the host is reviewing, close Settings or press Home; verify no subsequent reads or provider requests. Already sent reads may finish on the host; local results must be discarded.
- Press Disconnect while idle and verify host revocation. Test loss of connection, session expiry, app background and forced close. Local credentials and results must clear when leaving the panel; this is not guaranteed remote revocation. Stop the host to revoke any remaining session. Confirm Android WebView TLS and CORS on each supported OS. Host server tests use real HTTPS; no actual Android test was run here.

### Push-to-talk and bounded hands-free dictation (unverified on device)

- With device tools enabled but microphone access missing, review push-to-talk and hold: it must fail closed without starting audio. Use reviewed single dictation to obtain the OS grant, then retry push-to-talk.
- Deny push-to-talk review; there must be no capture. Review again, hold the button or Space/Enter and speak, release, and check that recognition completes and adds only that phrase to the draft. The installed recognizer can finish earlier on silence. Do not expect capture after release. Test a rapid press/release, pointer cancellation, lost pointer capture, long hold, keyboard focus loss and rapid consecutive attempts. Late release must never stop a new recognition. A screen-reader user can choose the single-dictation alternative.
- Review hands-free mode in fa and en. The review must describe three recordings of at most 30 seconds each and the installed-service privacy risk. Deny; no capture. Allow once and speak several short phrases. No more than three native captures may start; Stop must preserve already accepted phrases and reject late results. Silence, error, timeout, OS revocation, kill switch, changing language, opening Settings/model picker, switching conversation, locking, Home and notification shade must stop the session, with no background restart. On initial permission prompt the hands-free review can be cancelled by focus loss; retry explicitly after granting. Verify audit distinguishes voice_hands_free and voice_push_to_talk and contains no spoken text or audio. Send and TTS remain manual.

### Writable SAF organizer (device; unverified)

Use a disposable local folder with existing Images/Documents/Audio/Video/Archives/Other subdirectories. Keep other apps from changing it during tests.

- Verify global device-tools switch off prevents organizer operations. Choose the writable tree explicitly; cancel the picker, choose an unsupported provider, revoke grant in system settings, restart and verify failures are closed. Verify clearing a shared overlapping read grant may require reselecting the read workspace.
- List nested folders. Reject absolute/traversal paths, duplicate normalized names, folder mutations, case-only rename, combined move+rename, missing destination parent, destination collision and files above 8 MiB. Check dry run does not mutate and shows exact paths, SHA-256, byte count and risk warning.
- Deny, blur, expire after 60 seconds and disable device tools during review; verify no change. Approve a rename, move, and extension sort separately. Check hashes, paths and private move history. Review Undo separately; reject changed contents and an occupied original path. Compare actual file hashes after Undo.
- On disposable copies simulate interrupted provider operation or concurrent modification. The APIs cannot guarantee no-clobber under external races. Inspect both paths, verify uncertain history blocks further operations and explicit recovery acknowledgement never retries. Test app restart with pending journal. Confirm no model action can directly invoke organizer, no broad storage grant and no background action.

Pure JVM test (not Android compilation):

```bash
kotlinc apps/desktop/src-tauri/android-workspace/SafPolicy.kt apps/desktop/src-tauri/android-device/OrganizerPolicy.kt tests/android/OrganizerPolicyTest.kt -include-runtime -d /tmp/forge-organizer-policy.jar
java -jar /tmp/forge-organizer-policy.jar
```

## JVM policy regression gate

Run `bash scripts/test-android-policies.sh` on a host with Kotlin and Java. This compiles the six existing pure-policy suites together and runs each entry point. The same script is now required in CI and release preflight on the Ubuntu 24.04 runner. This checks policy logic only, not Android framework linkage, native plugins, hardware or lifecycle.


### SAF private-copy edit and export (device unverified)

- Use a disposable UTF-8 fixture, including BOM, CRLF and non-BMP characters, at most 32 KiB. Select the read-only tree and one file. Deny provider consent and verify no request. Allow consent and review exact action JSON; reject reads outside the chosen file, stale hashes, edits outside a complete delivered read range, and malformed or split-surrogate hunks. Approve only one of multiple hunks and confirm exact preview. Undo the latest staged change, discard the preview, and verify source bytes are unchanged.
- Edit a fresh fixture. Review preview and both hashes; change source externally before choosing a destination or before confirming export, and expect rejection. Cancel the system picker, confirm no bytes are written, and note the picker may leave an empty document. Select a different provider, nonempty target, old ticket, or expired ticket; all must fail closed. Choose a new empty local document and separately approve exact destination, source and replacement hashes. Check source and exported bytes independently, including BOM/CRLF and emoji; compare hashes. Never test concurrent mutations on irreplaceable files: SAF does not guarantee atomic compare-and-swap or no-clobber against an external writer.
- Deny export, leave the panel, revoke the tree, background the app and recreate the activity; verify pending reviews cannot silently write. A previously dispatched provider write may finish; inspect any new partial file manually, never auto-retry or delete it. Confirm audit has action metadata/hashes rather than file text. Test native API 24/36 and actual WebView lifecycle, including the document picker and biometric prompt. Local policy tests are not device results.


### Desktop and Android remote manual review follow-up (WebView unverified)

Use the matching candidate host and native application. Open Settings > Remote workspace on Windows or Android. Pair with a disposable fixture over valid TLS. Verify manual list/read/search first record a client request, show the exact review, record denial without contacting the tool endpoint, or record approval before invoking the host's independent review. An invalid or full audit endpoint must block reads. Inspect host audit for distinct `client_` and `remote_` events, and verify no paths, file contents, invitation or session token enter client event payloads. Re-pair, expire or disconnect during review; no stale approval may carry over. Native desktop remote agent uses the host client-metadata audit, while Android's agent still uses native private audit. Close Settings, lock/background and check local credentials clear and no subsequent tools run. Cancellation may prevent a final audit event from arriving. No remote writes or commands are enabled.

## Reviewed local original-file overwrite (native acceptance pending)

- Use a disposable UTF-8 test file under a local Android external-storage provider. Confirm the read-only folder selection itself still does not obtain a write grant. Propose a small change, deny the hunk and verify the original remains unchanged. Approve an edit and choose a new copy; verify original unchanged.
- Choose overwrite original, select another file, a nonlocal provider, or cancel the picker: no write should occur. Select the same original, verify the displayed location and hash, then deny the second approval: no write should occur. Select again and approve; verify exact bytes and SHA-256 externally.
- Change the source between preview, picker and commit; stale content must be refused. Test app backgrounding/rotation and expired/reused tickets. Test unsupported locking, a multi-link document if available, and provider permission revocation. No blind retries.
- View the recovery checkpoint after a successful overwrite; confirm exact original BOM/CRLF and text. A second different overwrite must be refused while the checkpoint is retained. Restore it using the same original document picker and distinct commit review. Verify bytes and checkpoint consumption. Confirm deleting a checkpoint requires a separate explicit review and the displayed hash still matches.
- Simulate interruption, disk full and external edits on disposable files only. The recovery copy must remain available if a write is uncertain. If current text cannot be decoded, manually recover using the exact-text field. The operation is deliberately non-atomic and advisory locks do not prevent arbitrary external writers. No production files until this test passes on a real device.
