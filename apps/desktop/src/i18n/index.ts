import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { translations } from '@forge-ai/i18n';
import { detectLanguage, SUPPORTED_LANGUAGES } from '@forge-ai/core';

void i18n.use(initReactI18next).init({
  resources: Object.fromEntries(Object.entries(translations).map(([code, translation]) => [code, { translation }])),
  lng: detectLanguage(typeof navigator !== 'undefined' ? navigator.language : 'en'),
  fallbackLng: 'en',
  supportedLngs: SUPPORTED_LANGUAGES,
  interpolation: { escapeValue: false },
  returnNull: false,
});
export default i18n;
