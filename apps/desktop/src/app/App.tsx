import { languageDirection } from '@forge-ai/core';
import { lazy, Suspense, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { createProfile, providerPresets, validateProfile } from '@forge-ai/config';
import type { ProviderKind } from '@forge-ai/core';
import { Sidebar } from '../features/sessions/Sidebar';
import { ChatView } from '../features/chat/ChatView';
const SettingsDialog = lazy(() => import('../features/settings/SettingsDialog').then(module => ({ default: module.SettingsDialog })));
const OnboardingDialog = lazy(() => import('./OnboardingDialog').then(module => ({ default: module.OnboardingDialog })));
import { useAppStore } from '../store';
import { loadNativeConfig } from '../services';
import { safWorkspace } from '../features/workspace/safWorkspace';

export function App() {
  const { i18n, t } = useTranslation();
  const language = useAppStore(state => state.settings.language);
  const theme = useAppStore(state => state.settings.theme);
  const persistenceDegraded = useAppStore(state => state.persistenceDegraded);
  const settingsOpen = useAppStore((state) => state.settingsOpen);
  const onboardingOpen = useAppStore((state) => state.onboardingOpen);
  const sidebarOpen = useAppStore((state) => state.sidebarOpen);
  const setSidebarOpen = useAppStore((state) => state.setSidebarOpen);
  const nativeConfigLoaded = useRef(false);
  const workspaceChecked = useRef(false);

  useEffect(() => {
    if (!workspaceChecked.current && safWorkspace.supported) {
      workspaceChecked.current = true;
      // Startup verifies the persisted grant. The panel rechecks and displays errors.
      void safWorkspace.status().catch(() => undefined);
    }
  }, []);

  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const updateViewportHeight = () => {
      document.documentElement.style.setProperty('--visual-viewport-height', `${viewport.height}px`);
    };
    updateViewportHeight();
    viewport.addEventListener('resize', updateViewportHeight);
    viewport.addEventListener('scroll', updateViewportHeight);
    return () => {
      viewport.removeEventListener('resize', updateViewportHeight);
      viewport.removeEventListener('scroll', updateViewportHeight);
      document.documentElement.style.removeProperty('--visual-viewport-height');
    };
  }, []);

  useEffect(() => {
    if (i18n.language !== language) void i18n.changeLanguage(language);
    document.documentElement.lang = language;
    document.documentElement.dir = languageDirection(language);
    document.title = t('appName');
  }, [i18n, language, t]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  useEffect(() => {
    if (nativeConfigLoaded.current) return;
    nativeConfigLoaded.current = true;
    void loadNativeConfig().then((config) => {
      if (!config) return;
      const supported: ProviderKind[] = ['openai-compatible', 'anthropic', 'gemini', 'ollama'];
      const kind = supported.includes(config.provider as ProviderKind) ? config.provider as ProviderKind : 'openai-compatible';
      const presetId = kind === 'openai-compatible' ? 'openai' : kind;
      const preset = providerPresets.find((item) => item.id === presetId)!;
      const existingEnvironmentProfile = useAppStore.getState().settings.profiles.find((item) => item.id === 'environment-default');
      const secretRef = config.apiKeyAvailable ? 'env:default' : existingEnvironmentProfile?.secretRef !== 'env:default' ? existingEnvironmentProfile?.secretRef : undefined;
      const profile = {
        ...createProfile(presetId), id: 'environment-default', name: t('environmentProfile'), kind,
        baseUrl: config.baseUrl ?? preset.baseUrl, model: config.model ?? preset.model,
        temperature: config.temperature ?? 0.7, maxTokens: config.maxTokens ?? 4096,
        timeoutMs: config.timeoutMs ?? 120000, customHeaders: config.customHeaders,
        secretRef,
      };
      try {
        const store = useAppStore.getState();
        const validated = validateProfile(profile);
        // Refresh the environment profile without forcing an existing chat to switch providers.
        if (existingEnvironmentProfile) store.upsertProfile(validated);
        else if (store.onboardingOpen && store.sessions.every(session => session.messages.length === 0)) {
          store.upsertProfile(validated);
          store.setActiveProfile(validated.id);
        } else store.patchSettings({ profiles: [...store.settings.profiles, validated] });
      } catch { /* Invalid native config is ignored; settings remain editable in the UI. */ }
    });
  }, [t]);

  return (
    <div className="app-shell">
      <Sidebar />
      {sidebarOpen && <button className="mobile-sidebar-scrim" aria-label={t('close')} onClick={() => setSidebarOpen(false)} />}
      <ChatView />
      {persistenceDegraded && <div className="persistence-notice" role="alert">{t('storageDegraded')}</div>}
      <Suspense fallback={null}>{settingsOpen && <SettingsDialog />}{onboardingOpen && <OnboardingDialog />}</Suspense>
    </div>
  );
}
