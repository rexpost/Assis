# ForgeAI

**A local-first, open-source AI coding workspace.** Bring your own provider, model and API key. Chat first; safely review real workspace changes before any agent tool is enabled.

[MIT License](./LICENSE) · TypeScript · Tauri 2 · React

> **Status:** Phase 1 verification is incomplete. A partial Phase 2 security-policy kernel is included, but no real workspace write, shell, Git-mutation or agent execution capability is enabled. See `docs/PHASE1-VERIFICATION.md` and `docs/PHASE2-REPORT.md`.

## Install

1. Open this repository's [**Releases**](../../releases) page and download the latest Windows `.exe` installer or Android `.apk`.
2. On Windows, run the `.exe` and follow the installer. On Android, allow **Install unknown apps** for the browser or file manager you used, then open the downloaded `.apk` and confirm installation.

GitHub Actions builds these installers. End users do not need Rust, Visual Studio, Gradle or Android Studio to install ForgeAI.

If Android release-signing secrets are not configured, Releases contain an installable **debug-signed APK** (clearly named `debug-signed`). A Play Store `.aab` is produced only when all Android signing secrets are configured.

### نصب (فارسی)

۱. وارد صفحه [**Releases**](../../releases) همین مخزن شوید و فایل نصب ویندوز با پسوند `.exe` یا فایل اندروید با پسوند `.apk` را دریافت کنید.

۲. در ویندوز فایل `.exe` را اجرا و مراحل نصب را دنبال کنید. در اندروید، برای مرورگر یا فایل‌منیجری که فایل را دریافت کرده‌اید مجوز **Install unknown apps / نصب برنامه‌های ناشناس** را فعال کنید؛ سپس فایل `.apk` را باز کرده و نصب را تأیید کنید.

فایل‌های نصب توسط GitHub Actions ساخته می‌شوند؛ برای نصب ForgeAI نیازی به Rust، Visual Studio، Gradle یا Android Studio ندارید.

اگر کلیدهای امضای اندروید در مخزن GitHub تنظیم نشده باشند، نسخه قابل نصب اندروید با نام مشخص `debug-signed.apk` منتشر می‌شود. فایل `.aab` مخصوص انتشار در Google Play فقط در صورت تنظیم همه کلیدهای امضا ساخته می‌شود.

## What is included now

- Cross-platform desktop shell built with Tauri 2, React and TypeScript.
- Shared TypeScript domain and provider packages.
- OpenAI-compatible Chat Completions, Anthropic Messages, Gemini streaming and Ollama-compatible endpoints.
- SSE streaming, cancellation, timeout handling and normalized token usage.
- Provider profiles, custom headers, model discovery and connection tests.
- OS credential storage for API keys in native desktop builds; volatile-only secrets in browser preview and Android mobile builds.
- Multiple chat sessions, search, rename, pin, delete and Markdown/JSON export.
- English and Persian locale resources, runtime language switching and an RTL foundation.
- Simulated permission/diff demo that never changes real files.
- Partial standalone permission-policy kernel in `packages/permissions` (not wired to native execution).
- One-shot CLI command using `APP_API_KEY`, `APP_BASE_URL`, `APP_MODEL` and `APP_PROVIDER`.

## Screenshots

The Phase 1 interface is still being validated across desktop and phone-sized layouts. Product screenshots will be added to `docs/screenshots/` after native builds are available; the onboarding demo can be used to explore the simulated agent flow in the meantime.

## Quick start

### Requirements

- Node.js 22+
- npm 10+
- For native desktop builds: Rust stable and the [Tauri 2 platform prerequisites](https://v2.tauri.app/start/prerequisites/)

### Install and run

```bash
npm install
npm run dev
```

This launches the Tauri desktop development app. To work on the React UI in a browser without compiling Rust:

```bash
npm run dev:web -w @forge-ai/desktop
```

Browser preview is not a secure production environment: API keys are held in memory only. Use the native desktop app to store credentials in the operating system credential service.

### Build

```bash
npm run check
npm run build:desktop
```

`npm run build` builds the frontend. `npm run build:desktop` invokes the Tauri bundler for the current host platform. Cross-platform Windows and Android packaging is performed by the manually dispatched Release workflow. Build-only verification is the default; see [Releasing](./docs/RELEASING.md).

## Configure a provider

Open **Settings → Add provider**, choose a preset, enter your API key, then use **Fetch models** or **Test connection**. Provider keys are not written into the ordinary settings file or chat exports.

| Preset | Protocol | Default endpoint |
|---|---|---|
| OpenAI | OpenAI-compatible Chat Completions | `https://api.openai.com/v1` |
| OpenRouter | OpenAI-compatible Chat Completions | `https://openrouter.ai/api/v1` |
| Anthropic | Messages API | `https://api.anthropic.com` |
| Google Gemini | Gemini generate-content streaming | `https://generativelanguage.googleapis.com` |
| Ollama | OpenAI-compatible endpoint | `http://localhost:11434/v1` |
| Custom | OpenAI-compatible Chat Completions | User supplied |

Native Tauri builds use the Rust-backed HTTP client for provider requests, avoiding WebView CORS restrictions. Browser preview still uses browser fetch and may require CORS. HTTPS provider endpoints are supported; unencrypted HTTP is limited to loopback local-model endpoints. Custom headers are for non-secret metadata only; authentication secrets belong in the API key field. Do not expose a provider endpoint or API key on an untrusted network.

### CLI

Set environment variables and pass a one-shot prompt:

```bash
export APP_PROVIDER=openai-compatible
export APP_BASE_URL=https://api.openai.com/v1
export APP_MODEL=gpt-4.1-mini
export APP_API_KEY=your-key
npm run app -- "Summarize this repository"
```

You can also put non-secret defaults in `forge-ai.config.json` in the current directory, or set `APP_CONFIG_FILE` to its path (the desktop app reads this file at startup too):

```json
{
  "provider": "openai-compatible",
  "baseUrl": "https://api.openai.com/v1",
  "model": "gpt-4.1-mini",
  "temperature": 0.3,
  "maxTokens": 4096,
  "timeoutMs": 120000,
  "customHeaders": {}
}
```

Do not put API keys in this file. `APP_API_KEY` takes precedence and is read from the process environment; the desktop app imports it directly into the OS credential store without returning the secret to the webview. Optional environment overrides include `APP_TEMPERATURE`, `APP_MAX_TOKENS` and `APP_TIMEOUT_MS`. The desktop app and CLI also accept `APP_CONFIG_FILE` to select the non-secret JSON config file.

## Run modes and roadmap

| Mode | Phase 1 | Planned capability |
|---|---|---|
| Chat-only | Available | No workspace tools |
| Local | Disabled | Device-local tools behind the permission engine (Phase 2); Android SAF/Termux bridge later |
| Remote | Disabled | Token-paired WebSocket client/server (Phase 3) |

See [ROADMAP](./docs/ROADMAP.md) for phase details, the [Phase 1 report](./docs/PHASE1_REPORT.md) for verification status, and [DECISIONS](./docs/DECISIONS.md) for the architecture rationale, including the Android Tauri 2 decision.

## Architecture

- `packages/core`: framework-independent session and domain types.
- `packages/providers`: provider protocols, SSE decoding and normalized streaming.
- `packages/config`: provider presets, validation and environment config helpers.
- `packages/storage`: non-secret settings/session persistence and secret-store interface.
- `packages/protocol`: versioned future remote-client messages.
- `packages/i18n`: locale JSON resources.
- `apps/desktop`: React/Tauri desktop application.
- `apps/cli`: one-shot CLI.

Read [ARCHITECTURE](./docs/ARCHITECTURE.md), [SECURITY](./docs/SECURITY.md), [provider setup](./docs/PROVIDERS.md), [remote-mode design](./docs/REMOTE_MODE.md) and the [FAQ](./docs/FAQ.md) before extending the product.

## Security model

Android is currently chat-only. Workspace tools and the agent are not enabled on mobile. Android API keys are memory-only in this build; Android Keystore integration is not yet included. The project is designed around explicit user authority. Phase 1 has no real file or command tools. Phase 2 must ship canonical workspace containment, symlink checks, approval-gated diffs, command restrictions, snapshots and audit events before any write/command capability is enabled. Files and web content will be treated as untrusted input. Remote mode will require authenticated pairing and server-side authorization.

Read the full [security model](./docs/SECURITY.md), [Phase 1 verification](./docs/PHASE1-VERIFICATION.md) and [Phase 2 delivery report](./docs/PHASE2-REPORT.md). The current policy kernel is not an OS sandbox and does not make Phase 2 release-ready. Report vulnerabilities privately to the maintainers rather than opening a public issue with an exploit.

## Quality checks

See [Phase 3 verification](./docs/PHASE3-REPORT.md) for the latest results and remaining native/device checks. The host suite includes security, encrypted backup, Android preparation, release transaction, locale and voice tests.

```bash
npm run i18n:check
npm run test:host
npm run lint
npm run typecheck
npm test
npm run build
npm run test:e2e
# Optional full screenshot matrix:
npm run test:visual
```

CI runs the locale check, TypeScript checks, unit tests and frontend build. Native Tauri builds require the platform toolchains and are run on matching OS runners.

## Internationalization

English (`en`) and Persian (`fa`) are the Phase 1 locales. Persian enables RTL layout and uses Vazirmatn. Code blocks, commands, URLs and diffs remain LTR. See [CONTRIBUTING](./CONTRIBUTING.md) for the translation workflow and required checks. The remaining requested launch languages are scheduled for Phase 4.

## Contributing

Issues and pull requests are welcome. Keep the shared core framework-independent, add tests for provider and security behavior, and never persist secrets in ordinary app state. See [CONTRIBUTING](./CONTRIBUTING.md).
