# Contributing

Thanks for helping improve ForgeAI. The project is MIT-licensed and welcomes bug reports, tests, translations and code contributions.

## Development setup

- Node.js 22 or later
- npm 10 or later
- Rust stable and the platform prerequisites required by Tauri 2 for desktop builds

```bash
npm install
npm run i18n:check
npm run typecheck
npm test
npm run dev
```

For browser-only UI work use `npm run dev:web`. The browser preview does not persist API keys; use a native Tauri build for OS credential storage.

## Project rules

- Keep `packages/core` independent of React, Tauri and browser globals.
- Put provider-specific protocol logic in `packages/providers` and normalize it to the shared provider contract.
- Never add a provider secret to localStorage, session exports, logs, test snapshots or telemetry.
- Do not enable a tool until its sandbox and permission tests exist.
- Add tests for cancellation, malformed provider responses and error mapping.
- Keep user-visible text in locale JSON files. Do not hard-code interface copy in JSX or Rust error surfaces.
- Preserve LTR direction for code, paths, commands, diffs and URLs in RTL locales.

## Adding a language

1. Create `packages/i18n/locales/<locale>/translation.json` by copying the English key structure.
2. Translate naturally for the target region; do not translate product names, API fields, code, paths or provider identifiers.
3. Preserve interpolation placeholders exactly (for example `{{count}}`).
4. Run `npm run i18n:check`; it fails when any locale has a missing or extra key.
5. Test the locale in both light and dark themes. For RTL languages, check navigation order, input alignment, punctuation/bidi behavior, and ensure code/diffs remain LTR.
6. Include a native-speaker review for Persian and English copy changes that affect onboarding, permissions or errors.

## Pull requests

Describe the user impact, threat-model impact and tests run. Security-sensitive changes require a clear explanation of trust boundaries and failure behavior.
