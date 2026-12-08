import { create } from 'zustand';
import { createProfile } from '@forge-ai/config';
import { createSession, type Session, type ChatMessage, type RunMode } from '@forge-ai/core';
import { loadSessions, loadSettings, saveSessions, saveSettings, type AppSettings } from '@forge-ai/storage';
import { capabilities } from './capabilities';

const initialProfile = createProfile('openai');
const fallbackSettings: AppSettings = {
  profiles: [initialProfile],
  activeProfileId: initialProfile.id,
  language: typeof navigator !== 'undefined' && navigator.language.toLowerCase().startsWith('fa') ? 'fa' : 'en',
  theme: 'system',
  usePersianDigits: false,
  replyInUiLanguage: true,
};

interface AppState {
  settings: AppSettings;
  sessions: Session[];
  activeSessionId: string;
  searchQuery: string;
  settingsOpen: boolean;
  onboardingOpen: boolean;
  demoActive: boolean;
  sidebarOpen: boolean;
  setSettings: (settings: AppSettings) => void;
  patchSettings: (patch: Partial<AppSettings>) => void;
  upsertProfile: (profile: AppSettings['profiles'][number]) => void;
  removeProfile: (profileId: string) => void;
  setActiveProfile: (profileId: string) => void;
  createNewSession: (mode?: RunMode) => void;
  setActiveSession: (sessionId: string) => void;
  updateSession: (sessionId: string, updater: (session: Session) => Session) => void;
  appendMessage: (sessionId: string, message: ChatMessage) => void;
  updateMessage: (sessionId: string, messageId: string, updater: (message: ChatMessage) => ChatMessage) => void;
  deleteSession: (sessionId: string) => void;
  setSearchQuery: (query: string) => void;
  setSettingsOpen: (open: boolean) => void;
  setOnboardingOpen: (open: boolean) => void;
  setDemoActive: (active: boolean) => void;
  setSidebarOpen: (open: boolean) => void;
}

const loadedSettingsRaw = loadSettings(fallbackSettings);
const loadedSettings = loadedSettingsRaw.profiles.length ? loadedSettingsRaw : { ...loadedSettingsRaw, profiles: [initialProfile], activeProfileId: initialProfile.id };
const loadedSessionsRaw = loadSessions<Session>();
const loadedSessions = capabilities.isAndroid
  ? loadedSessionsRaw.map((session) => ({ ...session, mode: capabilities.runMode }))
  : loadedSessionsRaw;
const firstSession = loadedSessions[0] ?? createSession(loadedSettings.profiles[0] ?? initialProfile);
const initialSessions = loadedSessions.length ? loadedSessions : [firstSession];

export const useAppStore = create<AppState>((set, get) => ({
  settings: loadedSettings,
  sessions: initialSessions,
  activeSessionId: initialSessions[0]!.id,
  searchQuery: '',
  settingsOpen: false,
  onboardingOpen: !localStorage.getItem('forge-ai.onboarding-complete'),
  demoActive: false,
  sidebarOpen: false,
  setSettings(settings) {
    saveSettings(settings);
    set({ settings });
  },
  patchSettings(patch) {
    const settings = { ...get().settings, ...patch };
    saveSettings(settings);
    set({ settings });
  },
  upsertProfile(profile) {
    const current = get().settings;
    const exists = current.profiles.some((item) => item.id === profile.id);
    const profiles = exists ? current.profiles.map((item) => item.id === profile.id ? profile : item) : [...current.profiles, profile];
    const settings = { ...current, profiles, activeProfileId: profile.id };
    const activeSessionId = get().activeSessionId;
    const sessions = get().sessions.map((session) => session.id === activeSessionId && (!exists || session.profileId === profile.id) ? { ...session, profileId: profile.id } : session);
    saveSettings(settings);
    saveSessions(sessions);
    set({ settings, sessions });
  },
  removeProfile(profileId) {
    const current = get().settings;
    if (current.profiles.length <= 1) return;
    const profiles = current.profiles.filter((item) => item.id !== profileId);
    const activeProfileId = current.activeProfileId === profileId ? profiles[0]!.id : current.activeProfileId;
    const settings = { ...current, profiles, activeProfileId };
    const sessions = get().sessions.map((session) => session.profileId === profileId ? { ...session, profileId: activeProfileId } : session);
    saveSettings(settings);
    saveSessions(sessions);
    set({ settings, sessions });
  },
  setActiveProfile(profileId) {
    const settings = { ...get().settings, activeProfileId: profileId };
    saveSettings(settings);
    const activeSessionId = get().activeSessionId;
    const sessions = get().sessions.map((session) => session.id === activeSessionId ? { ...session, profileId, updatedAt: Date.now() } : session);
    saveSessions(sessions);
    set({ settings, sessions });
  },
  createNewSession(mode = 'chat-only') {
    const state = get();
    const profile = state.settings.profiles.find((item) => item.id === state.settings.activeProfileId) ?? state.settings.profiles[0]!;
    const session = createSession(profile, capabilities.isAndroid ? capabilities.runMode : mode);
    const sessions = [session, ...state.sessions];
    saveSessions(sessions);
    set({ sessions, activeSessionId: session.id, demoActive: false });
  },
  setActiveSession(sessionId) {
    const session = get().sessions.find((item) => item.id === sessionId);
    if (!session) return;
    const settings = { ...get().settings, activeProfileId: session.profileId };
    saveSettings(settings);
    set({ activeSessionId: sessionId, demoActive: false, settings });
  },
  updateSession(sessionId, updater) {
    const sessions = get().sessions.map((session) => {
      if (session.id !== sessionId) return session;
      const updated = updater(session);
      return capabilities.isAndroid ? { ...updated, mode: capabilities.runMode } : updated;
    });
    saveSessions(sessions);
    set({ sessions });
  },
  appendMessage(sessionId, message) {
    const sessions = get().sessions.map((session) => session.id === sessionId
      ? { ...session, messages: [...session.messages, message], updatedAt: Date.now() }
      : session);
    saveSessions(sessions);
    set({ sessions });
  },
  updateMessage(sessionId, messageId, updater) {
    const sessions = get().sessions.map((session) => session.id === sessionId
      ? { ...session, messages: session.messages.map((message) => message.id === messageId ? updater(message) : message), updatedAt: Date.now() }
      : session);
    saveSessions(sessions);
    set({ sessions });
  },
  deleteSession(sessionId) {
    let sessions = get().sessions.filter((session) => session.id !== sessionId);
    if (!sessions.length) {
      const profile = get().settings.profiles[0]!;
      sessions = [createSession(profile)];
    }
    saveSessions(sessions);
    const activeSessionId = get().activeSessionId === sessionId ? sessions[0]!.id : get().activeSessionId;
    set({ sessions, activeSessionId });
  },
  setSearchQuery(searchQuery) { set({ searchQuery }); },
  setSettingsOpen(settingsOpen) { set({ settingsOpen }); },
  setOnboardingOpen(onboardingOpen) {
    if (!onboardingOpen) localStorage.setItem('forge-ai.onboarding-complete', '1');
    set({ onboardingOpen });
  },
  setDemoActive(demoActive) { set({ demoActive }); },
  setSidebarOpen(sidebarOpen) { set({ sidebarOpen }); },
}));
