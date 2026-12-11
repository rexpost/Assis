# Stage C — status

**Status: PARTIAL, NOT RELEASE-READY.** Source candidate only; nothing was built natively, released or pushed to `main`.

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

## Known gaps

- No native in-place agent edits beyond single-file SAF/Windows editors, no general command runner, no persistent scoped permission editor.
- Ten locales are machine-translated and need human review (`packages/i18n/locales/*/review.json`).
- Unverified: full `npm run check`, Playwright, Kotlin against `android.jar`, Rust/Tauri builds, Windows installer, real devices, hosted CI/release, real Gemini/Bubblewrap.

## Verification

```bash
# No dependencies needed
node --test tests/security/*.test.mjs tests/build/*.test.mjs
node --experimental-strip-types --test tests/isolated/*.test.mjs
bash scripts/test-android-policies.sh
node scripts/check-i18n.mjs
node scripts/version.mjs check
# Linux, non-root, bubblewrap installed
node tests/manual/sandbox-integration.mjs
# With dependencies and network
npm ci
npm run check
npx playwright install --with-deps chromium
npm run test:e2e
# Native builds: see RELEASING.md
```

Manual device gates: `ANDROID-AGENT-TEST.md`, `ANDROID-STORAGE-TEST.md`, `ANDROID-PERMISSIONS.md`.
