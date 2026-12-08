import en from '../locales/en/translation.json';
import fa from '../locales/fa/translation.json';

/** Shared, typed locale dictionaries for the desktop and future clients. */
export { en, fa };

export const translations = { en, fa } as const;
export type SupportedLanguage = keyof typeof translations;
