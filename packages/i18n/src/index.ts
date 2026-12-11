import en from '../locales/en/translation.json';
import fa from '../locales/fa/translation.json';

import ar from '../locales/ar/translation.json';
import tr from '../locales/tr/translation.json';
import ru from '../locales/ru/translation.json';
import zhCN from '../locales/zh-CN/translation.json';
import es from '../locales/es/translation.json';
import fr from '../locales/fr/translation.json';
import de from '../locales/de/translation.json';
import hi from '../locales/hi/translation.json';
import ur from '../locales/ur/translation.json';
import ptBR from '../locales/pt-BR/translation.json';

/** Shared, typed locale dictionaries for the desktop and future clients. */
export { en, fa };

export const translations = { en, fa, ar, tr, ru, 'zh-CN': zhCN, es, fr, de, hi, ur, 'pt-BR': ptBR } as const;
export type SupportedLanguage = keyof typeof translations;
