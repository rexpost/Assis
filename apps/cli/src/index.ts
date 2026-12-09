#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { getProvider } from '@forge-ai/providers';
import { validateProfile } from '@forge-ai/config';
import type { ProviderKind, ProviderProfile } from '@forge-ai/core';

interface CliConfig {
  provider?: ProviderKind;
  baseUrl?: string;
  model?: string;
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  customHeaders?: Record<string, string>;
}

const prompt = process.argv.slice(2).join(' ').trim();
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
} catch (error) {
  const message = error instanceof Error ? error.message : 'Unknown provider error';
  process.stderr.write(`ForgeAI: ${message}\n`);
  process.exitCode = 1;
}
