# FAQ

## Does ForgeAI provide an AI model or API key?

No. You connect your own provider and pay that provider directly. ForgeAI does not require a hosted account.

## Are my API keys stored in chat history?

No. Native desktop builds store API keys in the operating system credential store. Browser preview keeps keys in memory only. Authentication-like custom headers are rejected so they are not saved in ordinary settings.

## Can the agent edit files in Phase 1?

No. Phase 1 is chat-only. The demo displays a simulated diff and approval prompt but does not touch the filesystem. Real workspace tools will not be enabled until the Phase 2 sandbox and permission engine are implemented and tested.

## Why does a provider work in curl but not in ForgeAI?

Phase 1 sends HTTP from the desktop webview. A custom provider may reject cross-origin requests through CORS. Check provider CORS settings; do not disable browser security globally. A local broker remains an architectural option if testing demonstrates it is needed.

## Can I use Ollama on another machine?

Yes, if its OpenAI-compatible endpoint is reachable from the desktop and accepts the connection. Use a LAN address and review firewall settings. Plain HTTP is not encrypted.

## Is Android available now?

Not in Phase 1. The selected direction is Tauri 2 mobile with native SAF and Keystore adapters. Android local and remote modes are planned for Phases 3 and 4.

## Does ForgeAI collect telemetry?

No telemetry or analytics SDK is included by default.
