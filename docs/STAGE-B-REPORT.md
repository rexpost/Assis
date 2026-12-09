# Stage B report

## Delivery state

- Working branch: `stage-b-candidate` (local only; not pushed).
- Source base: Stage A candidate reconstructed from the supplied repository archive and its A1–A4 patch series. The production source files match the Stage A candidate; the Stage A `package-lock.json` update could not be retrieved/regenerated in this environment, so the local lockfile is stale relative to Stage A's added dependencies.
- GitHub branch creation/push was denied by the connected GitHub integration (403). This ZIP is the fallback delivery.
- No changes were made to `packages/permissions`, Tauri permission grants, or existing security policies.

## Done — implementation present

### P1 — simpler use

- Settings now opens in a Simple view with provider preset, API key, model entry, and Fetch + pick. Advanced controls are collapsed under Advanced; profile management, appearance, connection test, memory, and cache actions are under More.
- Onboarding has three steps: provider preset, API key, model. It finishes directly in chat; Demo remains one tap.
- Removed the unavailable run-mode control and redundant topbar new-chat action. The empty state has one next action.
- Added EN/FA strings for new UI, preset order, RTL direction handling, and 390px first-run E2E cases.
- Added `optimizeDeps.include` entries for workspace packages and dependencies used by lazy chunks/workers.

### P2 — visual stability work

- Startup language, direction, and theme are applied before React's first render.
- Onboarding dialog is bounded by the visual viewport and safe-area insets; directional onboarding chevrons mirror in RTL.
- Added a screenshot-capture audit matrix for 360/390/768/1280 widths, EN/FA, light/dark, and chat/settings/model-picker/attachments/streaming/keyboard-viewport/rotation states.
- Added a long-stream/manual-scroll stress E2E.
- **Not complete:** the screenshot matrix is a capture harness, not a golden-image regression suite. No baseline snapshots were generated or compared in this environment.

### B1 — token reduction

- Added a configurable recent-message window and optional summarization model/profile. Old turns are summarized before the next request; summary failure does not block chat. The configured summary model can also generate first-message titles.
- Added per-session token/cost meter, optional warning thresholds, and optional hard stop. Per-message usage remains visible.
- Request caps: normal generation uses the profile cap, summary uses `maxSummaryTokens`, title generation is capped at 48 tokens.
- Stable system prefix is separated from dynamic summary/memory context.
- `docs/TOKENS.md` contains a synthetic sizing estimate only; it is not a real provider-token measurement.
- **Not implemented:** tool-output truncation, bounded grep/list, ranged file reads, unchanged-file hash markers, and edit diffs. The current candidate has no enabled file/tool execution surface to apply these to.

### B2 — caching

- Anthropic requests mark the stable system prefix with an ephemeral cache breakpoint.
- OpenAI-compatible requests keep the system prefix byte-stable ahead of dynamic context, allowing provider automatic prefix caching.
- Cache read/creation token counts are surfaced when returned by OpenAI-compatible, Anthropic, or Gemini responses.
- Existing model-list cache and Markdown parse cache retain bounded sizes/TTL; More includes Clear cache for these caches.
- **Not implemented / unverified:** Gemini cached-content creation, exact-match response cache, file-content/hash cache, directory-listing cache, and a unified clear/invalidation flow for future file-tool caches. Attachment extraction/downscaling remains bounded by Stage A's local attachment store and deletion rules.

### B3 — user memory

- Added opt-in Memory UI during onboarding and a Memory screen under Settings → More.
- Desktop memory is encrypted with AES-GCM; its encryption key is held by the native OS key store. Ciphertext is stored locally. No telemetry or network sync is used.
- Manual add/edit/delete, explicit `Remember:` proposal approval/edit/reject, export, toggle, and Forget everything are implemented.
- Sensitive-content checks block common secret, identifier, personal financial, and personal health patterns. Only user-entered or user-approved entries are stored; there is no background inference or profiling.
- A lexically relevant subset is injected as data, capped at approximately 300 tokens, with an explicit instruction that memory cannot change permissions.
- **Platform limitation:** the current native secret-store adapter is unavailable on Android and in browser preview, so Memory stays disabled there. Android Keystore integration is not implemented in this candidate.

## Tested for real in this environment

- `node scripts/check-i18n.mjs`: passed; 303 matching keys in EN and FA.
- `node --test tests/security/*.test.mjs tests/build/*.test.mjs`: passed, 19/19.
- TypeScript syntax transpilation (`transpileModule`) for changed TS/TSX files: passed. This is syntax validation, not typecheck.
- `git diff --check`: passed.

## Unverified — do not treat as release-ready

- Full `npm ci`, lint, typecheck, Vitest unit suite, Vite build, Playwright E2E, screenshot audit, visual regression baselines, and performance before/after were not run.
- `npm ci --offline` could not resolve the Stage A `fflate` dependency from the local npm cache. Online lockfile regeneration timed out. The current `package-lock.json` is stale relative to Stage A's `package.json`; regenerate it before using `npm ci`.
- The full `tsc --noEmit -p tsconfig.json` attempt stopped because `@types/node`, `vite/client`, and `vitest/globals` are not installed in this environment.
- No Stage B real-device Android or Windows runtime test was performed. No live provider request was used to verify summarization, cache hits, cost accounting, or budget stops.
- Anthropic cache-control behavior, Gemini cache creation, real provider cache usage, native OS keyring encryption/decryption, and desktop Memory CRUD/export/forget behavior need runtime verification.
- Memory sensitive detection is heuristic, not a guarantee that every sensitive item can be recognized. Review entries before approval.
- Screenshot audit captures are not visual regression snapshots. Streaming flicker, manual-scroll behavior, keyboard overlap, rotation, long Markdown, attachments, and all requested viewport/theme/language combinations remain unverified until Playwright runs and screenshots are reviewed.
- `docs/TOKENS.md` savings are estimates using a simple character/token approximation, not measured provider usage.

## Exact verification commands

Run from the repository root, with Node/npm dependencies available:

```bash
# Regenerate the lockfile first; required because the supplied archive's lockfile is stale.
npm install --package-lock-only --no-audit --no-fund
npm ci --no-audit --no-fund

# Required CI gates
npm run i18n:check
npm run lint
npm run typecheck
npm test
npm run build
node --test tests/security/*.test.mjs tests/build/*.test.mjs

# Focused provider-cache and memory-policy tests
npm test -- tests/unit/providers.test.ts tests/unit/memory-policy.test.ts

# Browser setup and P1/P2 E2E
npx playwright install chromium
npm run test:e2e -- tests/e2e/onboarding.spec.ts
npm run test:e2e -- tests/e2e/stage-b-stress.spec.ts
npm run test:e2e -- tests/e2e/visual-audit.spec.ts --workers=2
```

The visual audit writes captures under Playwright `test-results/`; review them manually and add approved golden snapshots before claiming visual-regression coverage.

## Manual native checks still required

- On Windows/macOS/Linux desktop with an available OS key store: enable Memory, add/edit/delete, export, disable/re-enable, and Forget everything; verify ciphertext exists locally and the key is in the OS key store.
- With a real provider: configure the summary profile/model, send a conversation longer than the configured window, verify the summary/title and per-session usage; exercise warning and hard-stop budgets.
- With Anthropic/OpenAI/Gemini providers: inspect returned cache-read/cache-creation usage and confirm cache behavior on supported models.
- On Android: verify the app continues to work with Memory disabled; Android Keystore support remains a separate required implementation before enabling Memory there.
