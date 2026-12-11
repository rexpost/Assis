#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { getProvider } from '@forge-ai/providers';
import { validateProfile } from '@forge-ai/config';
import type { ProviderKind, ProviderProfile } from '@forge-ai/core';
import { diagnosticSpec } from '../../../packages/permissions/src/diagnostic-spec.mjs';
import { sandboxReview } from '../../../packages/permissions/src/sandbox-command.mjs';
import { runLocalEditAgent, type EditAction } from '../../../packages/permissions/src/local-edit-agent.mjs';
import { runLocalReadAgent, terminalSafe, type ReadAgentRequest } from '../../../packages/permissions/src/read-agent.mjs';

interface CliConfig {
  provider?: ProviderKind;
  baseUrl?: string;
  model?: string;
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  customHeaders?: Record<string, string>;
}

const args = process.argv.slice(2);
const diagnostics = args[0] === '--edit-copy-diagnostics';
const sandbox = args[0] === '--edit-copy-sandbox';
const editRequested = args[0] === '--edit-copy' || diagnostics || sandbox;
const workspaceRequested = args[0] === '--workspace' || editRequested;
const workspaceRoot = workspaceRequested ? args[1] : undefined;
const prompt = args.slice(workspaceRequested ? 2 : 0).join(' ').trim();
const localeHint = (process.env.LC_ALL ?? process.env.LC_MESSAGES ?? process.env.LANG ?? 'en').split('.')[0].replaceAll('_', '-').toLowerCase();
const locales = ['en', 'fa', 'ar', 'tr', 'ru', 'zh-CN', 'es', 'fr', 'de', 'hi', 'ur', 'pt-BR'];
const language = locales.find(code => code.toLowerCase() === localeHint) ?? locales.find(code => code.toLowerCase().split('-')[0] === localeHint.split('-')[0]) ?? 'en';
async function readLocale(code: string): Promise<Record<string, string>> {
  return JSON.parse(await readFile(new URL(`../../../packages/i18n/locales/${code}/translation.json`, import.meta.url), 'utf8')) as Record<string, string>;
}
const locale = workspaceRequested ? await readLocale(language).catch(() => readLocale('en')) : {};
const t = (key: string) => locale[key] ?? key;
if (workspaceRequested && (!workspaceRoot || !prompt)) {
  process.stderr.write(`${t(sandbox ? 'cliSandboxUsage' : diagnostics ? 'cliDiagnosticUsage' : editRequested ? 'cliEditUsage' : 'cliWorkspaceUsage')}\n`);
  process.exit(2);
}
if (!prompt) {
  process.stderr.write('Usage: forge-ai "summarize this repo"\n');
  process.exit(2);
}

let fileConfig: CliConfig = {};
try { fileConfig = JSON.parse(await readFile(process.env.APP_CONFIG_FILE ?? resolve(process.cwd(), 'forge-ai.config.json'), 'utf8')) as CliConfig; }
catch (error) {
  if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
}

const rawKind = process.env.APP_PROVIDER ?? fileConfig.provider ?? 'openai-compatible';
const supportedKinds: ProviderKind[] = ['openai-compatible', 'anthropic', 'gemini', 'ollama'];
if (!supportedKinds.includes(rawKind as ProviderKind)) {
  process.stderr.write('ForgeAI: APP_PROVIDER must be openai-compatible, anthropic, gemini or ollama.\n');
  process.exit(2);
}
const kind = rawKind as ProviderKind;
const defaults: Record<ProviderKind, { baseUrl: string; model: string }> = {
  'openai-compatible': { baseUrl: 'https://api.openai.com/v1', model: 'gpt-4.1-mini' },
  anthropic: { baseUrl: 'https://api.anthropic.com', model: 'claude-3-7-sonnet-latest' },
  gemini: { baseUrl: 'https://generativelanguage.googleapis.com', model: 'gemini-2.0-flash' },
  ollama: { baseUrl: 'http://localhost:11434/v1', model: 'qwen2.5-coder:7b' },
};
const numberOr = (raw: string | number | undefined, fallback: number) => {
  const parsed = Number(raw ?? fallback);
  return Number.isFinite(parsed) ? parsed : fallback;
};
let profile: ProviderProfile;
try {
  profile = validateProfile({
    id: 'cli', name: 'CLI', kind,
    baseUrl: process.env.APP_BASE_URL ?? fileConfig.baseUrl ?? defaults[kind].baseUrl,
    model: process.env.APP_MODEL ?? fileConfig.model ?? defaults[kind].model,
    customHeaders: fileConfig.customHeaders ?? {},
    temperature: numberOr(process.env.APP_TEMPERATURE ?? fileConfig.temperature, 0.3),
    maxTokens: numberOr(process.env.APP_MAX_TOKENS ?? fileConfig.maxTokens, 4096),
    timeoutMs: numberOr(process.env.APP_TIMEOUT_MS ?? fileConfig.timeoutMs, 120000),
  });
} catch {
  process.stderr.write('ForgeAI: Invalid provider configuration. Check your base URL, model, token limits and custom headers.\n');
  process.exit(2);
}
const apiKey = process.env.APP_API_KEY;
const provider = getProvider(kind);
const abort = new AbortController();
process.on('SIGINT', () => abort.abort());

try {
  if (workspaceRequested && workspaceRoot) {
    if (process.platform !== 'linux' || !process.stdin.isTTY || !process.stderr.isTTY) {
      process.stderr.write(`${t(editRequested ? 'cliEditUnavailable' : 'cliWorkspaceUnavailable')}\n`);
      process.exitCode = 2;
    } else {
      const endpoint = new URL(profile.baseUrl);
      if (endpoint.protocol !== 'https:' && !(endpoint.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(endpoint.hostname))) {
        process.stderr.write(`${t('cliWorkspaceInsecure')}\n`);
        process.exitCode = 2;
      } else {
        const rl = createInterface({ input: process.stdin, output: process.stderr, terminal: true });
        rl.on('SIGINT', () => abort.abort());
        const confirm = async (clearCache?: () => Promise<void>) => {
          while (true) {
            if (clearCache) process.stderr.write(`${t('cliClearCacheHint')}\n`);
            const response = (await rl.question(`${t('cliWorkspaceConfirm')} `, { signal: abort.signal })).trim().toLowerCase();
            if (!clearCache || response !== '/clear-cache') return response === 'y';
            abort.signal.throwIfAborted();
            await clearCache();
            process.stderr.write(`${t('cliCacheCleared')}\n`);
            // Clearing a cache is never an approval of the pending action.
          }
        };
        try {
          const common = {
            root: resolve(workspaceRoot), prompt, signal: abort.signal,
            auditReady: (path: string) => process.stderr.write(`${t('cliWorkspaceAudit')}\n${terminalSafe(path)}\n`),
            confirmWorkspace: async (actualRoot: string) => {
              process.stderr.write(`${t(sandbox ? 'cliSandboxWarning' : diagnostics ? 'cliDiagnosticWarning' : editRequested ? 'cliEditWarning' : 'cliWorkspaceWarning')}\n${terminalSafe(actualRoot)}\n${terminalSafe(endpoint.origin)}\n`);
              return confirm();
            },
            approve: async (action: EditAction, clearCache: () => Promise<void>) => {
              if (action.tool === 'run_command') {
                if ('argv' in action) {
                  if (!sandbox) return false;
                  process.stderr.write(`${t('cliSandboxAction')}\n${terminalSafe(JSON.stringify(sandboxReview(action)))}\n`);
                } else {
                  if (!diagnostics) return false;
                  process.stderr.write(`${t('cliDiagnosticAction')}\n${terminalSafe(JSON.stringify(diagnosticSpec(action.diagnostic)))}\n`);
                }
              } else process.stderr.write(`${t(action.tool === 'stage_edit' ? 'cliEditAction' : 'cliWorkspaceAction')}\n${terminalSafe(JSON.stringify(action))}\n`);
              return confirm(clearCache);
            },
            request: async (request: ReadAgentRequest) => {
              let content = '';
              let bytes = 0;
              for await (const chunk of provider.streamChat({ profile, apiKey, ...request, rejectRedirects: true })) {
                if (chunk.type === 'text' && chunk.text) {
                  bytes += Buffer.byteLength(chunk.text);
                  if (bytes > 32768) throw new Error('AGENT_RESPONSE_LIMIT');
                  content += chunk.text;
                }
              }
              return content;
            },
          };
          if (editRequested) {
            const result = await runLocalEditAgent({
              ...common,
              diagnostics, sandbox,
              reviewHunk: async hunk => {
                process.stderr.write(`${t('cliEditHunk')}\n${terminalSafe(JSON.stringify(hunk))}\n`);
                return confirm();
              },
              reviewUndo: async checkpoint => {
                process.stderr.write(`${t('cliEditUndo')}\n${terminalSafe(JSON.stringify(checkpoint))}\n`);
                return confirm();
              },
              confirmExport: async changes => {
                process.stderr.write(`${t('cliEditExport')}\n${terminalSafe(JSON.stringify(changes))}\n`);
                return confirm();
              },
            });
            process.stdout.write(`${terminalSafe(result.answer, true)}\n`);
            process.stderr.write(`${t(result.exported ? 'cliEditExported' : 'cliEditNoExport')}\n${result.exported ? `${terminalSafe(result.exported)}\n` : ''}`);
          } else {
            const answer = await runLocalReadAgent(common);
            process.stdout.write(`${terminalSafe(answer, true)}\n`);
          }
        } finally { rl.close(); }
      }
    }
  } else {
    const stream = provider.streamChat({
      profile,
      apiKey,
      signal: abort.signal,
      messages: [{ role: 'user', content: prompt }],
      systemPrompt: 'You are ForgeAI, a concise software engineering assistant. Be honest about actions you have not performed.',
    });
    for await (const chunk of stream) {
      if (chunk.type === 'text' && chunk.text) process.stdout.write(chunk.text);
    }
    process.stdout.write('\n');
  }
} catch (error) {
  const message = error instanceof Error ? error.message : 'Unknown provider error';
  if (workspaceRequested) {
    const key = message === 'SANDBOX_UNAVAILABLE' ? 'cliSandboxUnavailable' : message === 'AGENT_ACTION_DENIED' ? 'cliWorkspaceDenied' : abort.signal.aborted ? 'cliWorkspaceCancelled' : editRequested ? 'cliEditFailed' : 'cliWorkspaceFailed';
    process.stderr.write(`${t(key)}\n`);
  } else process.stderr.write(`ForgeAI: ${message}\n`);
  process.exitCode = 1;
}
