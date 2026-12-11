import { validateProfile } from '@forge-ai/config';
import type { AppSettings } from '@forge-ai/storage';
import { isSupportedLanguage, type ProviderProfile } from '@forge-ai/core';

// Custom headers may contain credentials under names we cannot recognize. Never export them.
function withoutCredentials(profile: ProviderProfile): ProviderProfile {
  const safe = validateProfile({ ...profile, secretRef: undefined, customHeaders: {} });
  return { ...safe, secretRef: undefined, customHeaders: {} };
}
export function exportSettings(settings: AppSettings): string {
  return JSON.stringify({ version: 1, profiles: settings.profiles.map(withoutCredentials),
    activeProfileId: settings.activeProfileId, defaultProfileId: settings.defaultProfileId,
    language: settings.language, theme: settings.theme, usePersianDigits: settings.usePersianDigits,
    replyInUiLanguage: settings.replyInUiLanguage, modelPreferences: settings.modelPreferences,
    conversation: settings.conversation }, null, 2);
}
export function importSettings(raw: string, current: AppSettings): AppSettings {
  if (raw.length > 1024 * 1024) throw new Error('invalidSettings');
  const data = JSON.parse(raw) as Partial<AppSettings> & { version?: number };
  if (data.version !== 1 || !Array.isArray(data.profiles) || !data.profiles.length || data.profiles.length > 100 ||
      !isSupportedLanguage(data.language) || !['light', 'dark', 'system'].includes(data.theme ?? '')) throw new Error('invalidSettings');
  const idMap = new Map<string, string>();
  const profiles = data.profiles.map(profile => {
    if (idMap.has(profile.id)) throw new Error('invalidSettings');
    const safe = withoutCredentials(profile);
    const id = crypto.randomUUID(); idMap.set(safe.id, id);
    return { ...safe, id };
  });
  const modelPreferences = { ...current.modelPreferences };
  for (const [old, id] of idMap) {
    const pref = data.modelPreferences?.[old];
    if (pref && Array.isArray(pref.favorites) && Array.isArray(pref.recents)) {
      const models = (items: unknown[]) => items.filter((item): item is string => typeof item === 'string' && item.length <= 512).slice(0, 100);
      modelPreferences[id] = { favorites: models(pref.favorites), recents: models(pref.recents) };
    }
  }
  const c = data.conversation;
  const conversation = c && typeof c.summaryEnabled === 'boolean' && Number.isFinite(c.windowMessages) && Number.isFinite(c.maxSummaryTokens) && Number.isFinite(c.warningPercent) && typeof c.hardStop === 'boolean' ? {
    summaryEnabled: c.summaryEnabled, summaryProfileId: idMap.get(c.summaryProfileId ?? ''),
    summaryModel: typeof c.summaryModel === 'string' ? c.summaryModel.slice(0, 512) : undefined,
    windowMessages: Math.min(200, Math.max(6, c.windowMessages)), maxSummaryTokens: Math.min(2048, Math.max(64, c.maxSummaryTokens)),
    warningPercent: Math.min(100, Math.max(50, c.warningPercent)), hardStop: c.hardStop,
    sessionTokenBudget: typeof c.sessionTokenBudget === 'number' && c.sessionTokenBudget >= 0 ? c.sessionTokenBudget : undefined,
    sessionCostBudget: typeof c.sessionCostBudget === 'number' && c.sessionCostBudget >= 0 ? c.sessionCostBudget : undefined,
  } : current.conversation;
  // New IDs cannot accidentally use an existing provider's credential. Keep current
  // active chat/profile and Memory setting; imported profiles can be selected explicitly.
  return { ...current, profiles: [...current.profiles, ...profiles], modelPreferences, conversation,
    defaultProfileId: idMap.get(data.defaultProfileId ?? '') ?? current.defaultProfileId,
    language: data.language!, theme: data.theme!, usePersianDigits: data.usePersianDigits === true,
    replyInUiLanguage: data.replyInUiLanguage !== false };
}
