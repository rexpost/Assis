export const LANGUAGE_NAMES = {
  en: 'English', fa: 'فارسی', ar: 'العربية', tr: 'Türkçe', ru: 'Русский',
  'zh-CN': '简体中文', es: 'Español', fr: 'Français', de: 'Deutsch', hi: 'हिन्दी', ur: 'اردو', 'pt-BR': 'Português (Brasil)',
} as const;
export type SupportedLanguage = keyof typeof LANGUAGE_NAMES;
export const SUPPORTED_LANGUAGES = Object.keys(LANGUAGE_NAMES) as SupportedLanguage[];
export function isSupportedLanguage(value: unknown): value is SupportedLanguage {
  return typeof value === 'string' && Object.hasOwn(LANGUAGE_NAMES, value);
}
export function languageDirection(language: SupportedLanguage): 'rtl' | 'ltr' {
  return language === 'fa' || language === 'ar' || language === 'ur' ? 'rtl' : 'ltr';
}
export function detectLanguage(locale: string): SupportedLanguage {
  const lower = locale.toLowerCase();
  return SUPPORTED_LANGUAGES.find(code => code.toLowerCase() === lower) ?? SUPPORTED_LANGUAGES.find(code => code.split('-')[0] === lower.split('-')[0]) ?? 'en';
}
