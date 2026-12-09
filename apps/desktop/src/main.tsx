import React from 'react';
import ReactDOM from 'react-dom/client';
import '@fontsource-variable/vazirmatn';
import 'highlight.js/styles/github-dark.css';
import i18n from './i18n';
import './styles.css';
import { App } from './app/App';
import { hydrateSessions, useAppStore } from './store';

// Apply persisted presentation preferences before React paints to avoid a theme/RTL flash.
const initialSettings = useAppStore.getState().settings;
document.documentElement.dataset.theme = initialSettings.theme;
document.documentElement.lang = initialSettings.language;
document.documentElement.dir = initialSettings.language === 'fa' ? 'rtl' : 'ltr';
if (i18n.language !== initialSettings.language) void i18n.changeLanguage(initialSettings.language);

void hydrateSessions().catch(() => { useAppStore.setState({ persistenceDegraded: true }); }).then(() => ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
));
