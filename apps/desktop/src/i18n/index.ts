import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from '@forge-ai/i18n/locales/en/translation.json';
import fa from '@forge-ai/i18n/locales/fa/translation.json';

const supported = ['en', 'fa'] as const;
const detected = typeof navigator !== 'undefined' && navigator.language.toLowerCase().startsWith('fa') ? 'fa' : 'en';

void i18n.use(initReactI18next).init({
  resources: { en: { translation: en }, fa: { translation: fa } },
  lng: detected,
  fallbackLng: 'en',
  supportedLngs: [...supported],
  interpolation: { escapeValue: false },
  returnNull: false,
});

export default i18n;
