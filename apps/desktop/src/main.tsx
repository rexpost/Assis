import { languageDirection } from '@forge-ai/core';
import React from 'react';
import ReactDOM from 'react-dom/client';
import '@fontsource-variable/vazirmatn';
import 'highlight.js/styles/github-dark.css';
import i18n from './i18n';
import './styles.css';
import { App } from './app/App';
import { hydrateSessions, useAppStore } from './store';

// Apply persisted presentation preferences before React paints to avoid a theme/RTL flash.
function applyPresentation() {
  const settings = useAppStore.getState().settings;
  document.documentElement.dataset.theme = settings.theme;
  document.documentElement.lang = settings.language;
  document.documentElement.dir = languageDirection(settings.language);
  if (i18n.language !== settings.language) void i18n.changeLanguage(settings.language);
}
applyPresentation();

void hydrateSessions().catch(() => { useAppStore.setState({ persistenceDegraded: true }); }).then(() => { applyPresentation(); ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
); });
