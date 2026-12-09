import React from 'react';
import ReactDOM from 'react-dom/client';
import '@fontsource-variable/vazirmatn';
import 'highlight.js/styles/github-dark.css';
import './i18n';
import './styles.css';
import { App } from './app/App';
import { hydrateSessions, useAppStore } from './store';

void hydrateSessions().catch(() => { useAppStore.setState({ persistenceDegraded: true }); }).then(() => ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
));
