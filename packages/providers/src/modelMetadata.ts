import type { ModelInfo, ProviderKind } from '@forge-ai/core';

const record = (value: unknown): Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
const text = (value: unknown) => typeof value === 'string' && value.trim() && value.length <= 512 ? value : undefined;
const positive = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : undefined;
const boolean = (value: unknown) => typeof value === 'boolean' ? value : undefined;
const contains = (list: unknown, key: string) => Array.isArray(list) && list.every(item => typeof item === 'string') ? list.includes(key) : undefined;

/** Only report capabilities explicitly supplied by a provider. Unknown is not false. */
export function normalizeModelMetadata(raw: unknown, kind: ProviderKind): ModelInfo | undefined {
  const model = record(raw);
  const id = text(kind === 'gemini' ? model.name : model.id)?.replace(kind === 'gemini' ? /^models\// : /$^/, '');
  if (!id) return undefined;
  if (kind === 'gemini' && Array.isArray(model.supportedGenerationMethods) && !model.supportedGenerationMethods.includes('generateContent')) return undefined;
  const caps = record(model.capabilities);
  const architecture = record(model.architecture);
  return {
    id,
    name: text(kind === 'gemini' ? model.displayName : kind === 'anthropic' ? model.display_name : model.name) ?? id,
    contextLength: positive(model.context_length) ?? positive(model.max_input_tokens) ?? positive(model.inputTokenLimit),
    supportsVision: boolean(model.supports_vision) ?? boolean(caps.vision) ?? boolean(record(caps.image_input).supported) ?? contains(architecture.input_modalities, 'image'),
    supportsTools: boolean(model.supports_tools) ?? boolean(caps.tools) ?? boolean(record(caps.tool_use).supported) ?? contains(model.supported_parameters, 'tools'),
  };
}
