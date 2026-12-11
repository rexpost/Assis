# ForgeAI

**English** · [فارسی](./README.fa.md) · [العربية](./README.ar.md)

**An open-source, local-first AI assistant and coding agent for Android and Windows.** Bring your own provider, model and API key. Chat, talk to it by voice, let it manage files on your phone, write code in its own workspace and push that code to your GitHub repositories, all with explicit approval for every sensitive action.

[MIT License](./LICENSE) · TypeScript · React · Tauri 2 · Kotlin (Android plugins)

> **Status:** active development. The Android agent, voice assistant, SAF file tools and secure storage have been tested on device. The code workspace, GitHub tools, multi-model delegation and the quick-settings overlay are new and have been verified by unit/parser tests only; build them with CI and try them on a test repository first.

## Install

1. Open this repository's [**Releases**](../../releases) page and download the Windows `.exe` installer or the Android `.apk`.
2. Windows: run the installer. Android: allow **Install unknown apps** for your browser or file manager, open the `.apk` and confirm.

Installers are built by GitHub Actions; you do not need Rust, Visual Studio, Gradle or Android Studio. Without Android signing secrets the release contains a `debug-signed` APK; a Play Store `.aab` is only produced when all signing secrets are set.

## What it does

### Chat and models
- OpenAI-compatible, Anthropic, Google Gemini and Ollama endpoints; presets for OpenAI, OpenRouter, Anthropic, Gemini, Ollama and any custom OpenAI-compatible URL.
- Streaming, cancellation, timeouts, token/cost usage, per-session token and cost budgets with an optional hard stop.
- Multiple provider profiles, model discovery, connection tests, per-session model override.
- Sessions with search, rename, pin, delete and Markdown/JSON export; attachments (text, Office, PDF, images with vision models); a small memory store.
- Encrypted settings backup, API keys kept in the OS credential store (desktop) or the Android Keystore (phone).

### Assistant on your phone (Android)
- **Agent mode:** the model proposes one action at a time as strict JSON; the app validates it and asks you before anything risky. Tools: list/read/create/copy/move/delete/edit files in a folder you choose (Storage Access Framework), find files, contacts, calls, SMS, open apps, dial.
- **Voice (Siri-style):** a foreground service listens, the model answers and the reply is spoken, also while another app is in front.
- **Quick-settings tile:** pull down the status bar and tap the ForgeAI tile. A chat-and-voice sheet opens **over whatever app you are in**, without switching away. Type or tap the mic; the request goes to the same agent as the in-app chat and the answer appears in the sheet (and is spoken for voice). Add the tile from **Settings → Agent → Add assistant to quick settings** (Android 13+ shows a system prompt; older versions use the quick-settings editor).

### Code workspace and GitHub
- **Private code workspace:** the model creates, reads, edits, moves and deletes files and folders in a virtual project tree (`ws_*` tools) and organizes it by itself. No approval is needed because it never touches the phone or the network. `ws_import` / `ws_export` move files between the workspace and the phone folder you selected.
- **GitHub:** register a personal access token (scope `repo`) and a list of allowed repositories in **Settings → Agent → GitHub account**. The model can list and read repository files, pull them into the workspace, **commit and push** workspace files (one commit through the Git data API; the branch is created if missing) and **open pull requests**. Only the repositories you listed are reachable. Commits and pull requests ask for your approval; the token stays in secure storage, never in settings or chats.
- Code is committed by workspace path, so the model does not resend what it already wrote (no wasted tokens).

### Several models, one job
If you registered more than one provider profile, the agent can hand independent sub-tasks to another model (`delegate`). You approve each hand-off and see which endpoint receives the task; token usage of the sub-agent is added to the session.

### Limits
Nothing is capped that the safety design does not require: up to 60 agent steps per command (30 by default), output per step limited only by the profile's `maxTokens`, and large replies/writes (up to 1 MB) for code.

## Quick start (development)

Requirements: Node.js 22+, npm 10+; for native builds Rust stable and the [Tauri 2 prerequisites](https://v2.tauri.app/start/prerequisites/).

```bash
npm install
npm run dev                          # Tauri desktop app
npm run dev:web -w @forge-ai/desktop # browser preview (keys in memory only)
npm run check                        # i18n, lint, typecheck, unit tests, build
npm run test:host                    # security, Android preparation, release, voice tests
npm run test:e2e                     # Playwright
```

Android builds run in CI (`.github/workflows`): the workflow prepares the generated Tauri Android project with `scripts/configure-android-project.mjs`, which copies the Kotlin plugins and patches the manifest (permissions, voice service, quick-settings tile and overlay activity).

### CLI
```bash
export APP_PROVIDER=openai-compatible APP_BASE_URL=https://api.openai.com/v1 APP_MODEL=gpt-4.1-mini APP_API_KEY=your-key
npm run app -- "Summarize this repository"
```
Non-secret defaults can live in `forge-ai.config.json` (or `APP_CONFIG_FILE`). Never put keys in that file.

## Security model
- A model reply is **data, never authority**. Every proposal is parsed against a strict schema (`packages/permissions/src/foreground-agent.mjs`): exact keys, contained relative paths, size limits, no shell.
- Reads of your files and writes to the phone, contacts, calls, SMS, GitHub commits/PRs and hand-offs to other models require explicit approval or are limited to what you configured.
- File edits are hash-checked, staged through a SAF picker and recoverable; every action is audited.
- Provider requests use the Rust HTTP client; HTTPS only (HTTP only for loopback). Secrets never enter settings JSON, sessions, logs or exports.
- File contents, web pages and repository text are untrusted input and cannot change permissions.
- Not an OS sandbox. Report vulnerabilities privately.

## Architecture
- `packages/core` framework-independent types · `providers` wire formats and streaming · `config` presets · `storage` settings and secret store · `permissions` policy kernel and the agent protocol · `protocol` future remote messages · `i18n` locale files.
- `apps/desktop` React UI plus Tauri (`src-tauri`: Rust commands, `android-device`/`android-secure-store` Kotlin plugins) · `apps/cli` one-shot CLI.
- Agent flow: chat → `runForegroundAgent` (parse → approve → execute → result) → tools in `features/agent/deviceAgent.ts`, `features/workspace`, `features/github`.
- Quick-settings flow: `AssistantTile` → `OverlayActivity` → `OverlayBridge` queue → `useOverlayBridge` in the WebView → the same agent → reply back to the sheet. A silent foreground service keeps the app process alive while another app is in front.

## Languages
English, Persian, Arabic, Turkish, Russian, Chinese (Simplified), Spanish, French, German, Hindi, Urdu and Brazilian Portuguese. English and Persian are reviewed; the rest are machine-translated and need human review. RTL is supported; code, paths and diffs stay LTR. `npm run i18n:check` enforces identical keys and placeholders.

## Contributing
Issues and pull requests are welcome. Keep `packages/core` framework-independent, add tests for provider and security behavior, never persist secrets in ordinary state, and add every user-visible string to all locales. See [AGENTS.md](./AGENTS.md) and [CONTRIBUTING](./CONTRIBUTING.md).

## License
MIT, see [LICENSE](./LICENSE).
