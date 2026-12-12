import { detectLanguage } from '@forge-ai/core';
import { create } from 'zustand';
import { createProfile } from '@forge-ai/config';
import { createSession, type Session, type ChatMessage, type RunMode } from '@forge-ai/core';
import { DEFAULT_CONVERSATION_SETTINGS, loadSessions, loadSettings, saveSettings, initializeSettingsPersistence, flushSettingsPersistence, type AppSettings } from '@forge-ai/storage';
import { capabilities } from './capabilities';
import { activeProjectId, GENERAL, useProjects } from './features/projects/projectStore';
import { secretStore } from './services';
import { deleteAttachmentRecords } from './features/attachments/attachmentStore';
import { initializeSessionPersistence, queueSessionPersistence, flushSessionPersistence } from './sessionPersistence';

const initialProfile = createProfile('openai');
const fallbackSettings: AppSettings = {
  profiles: [initialProfile],
  activeProfileId: initialProfile.id,
  language: detectLanguage(typeof navigator !== 'undefined' ? navigator.language : 'en'),
  theme: 'system',
  usePersianDigits: false,
  replyInUiLanguage: true,
  conversation: DEFAULT_CONVERSATION_SETTINGS,
};

interface AppState {
  settings: AppSettings;
  sessions: Session[];
  activeSessionId: string;
  searchQuery: string;
  settingsOpen: boolean;
  /** Section to show when the settings dialog opens; null means the default section. */
  settingsTab: string | null;
  onboardingOpen: boolean;
  demoActive: boolean;
  sidebarOpen: boolean;
  persistenceDegraded: boolean;
  memoryProposal: string | null;
  setSettings: (settings: AppSettings) => void;
  patchSettings: (patch: Partial<AppSettings>) => void;
  upsertProfile: (profile: AppSettings['profiles'][number]) => void;
  removeProfile: (profileId: string) => void;
  setActiveProfile: (profileId: string) => void;
  setDefaultProfile: (profileId: string) => void;
  moveProfile: (profileId: string, offset: -1 | 1) => void;
  createNewSession: (mode?: RunMode) => void;
  setActiveSession: (sessionId: string) => void;
  updateSession: (sessionId: string, updater: (session: Session) => Session) => void;
  appendMessage: (sessionId: string, message: ChatMessage) => void;
  updateMessage: (sessionId: string, messageId: string, updater: (message: ChatMessage) => ChatMessage) => void;
  deleteSession: (sessionId: string) => void;
  setSearchQuery: (query: string) => void;
  setSettingsOpen: (open: boolean, tab?: string | null) => void;
  setOnboardingOpen: (open: boolean) => void;
  setDemoActive: (active: boolean) => void;
  setSidebarOpen: (open: boolean) => void;
  setMemoryProposal: (proposal: string) => void;
  clearMemoryProposal: () => void;
}

const loadedSettingsRaw = loadSettings(fallbackSettings);
const loadedSettings = {
  ...loadedSettingsRaw,
  profiles: loadedSettingsRaw.profiles.length ? loadedSettingsRaw.profiles : [initialProfile],
  activeProfileId: loadedSettingsRaw.profiles.length ? loadedSettingsRaw.activeProfileId : initialProfile.id,
  conversation: { ...DEFAULT_CONVERSATION_SETTINGS, ...loadedSettingsRaw.conversation },
};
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
  settingsTab: null,
  onboardingOpen: !localStorage.getItem('forge-ai.onboarding-complete'),
  demoActive: false,
  sidebarOpen: false,
  persistenceDegraded: false,
  memoryProposal: null,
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
    const settings = { ...current, profiles, activeProfileId: exists ? current.activeProfileId : profile.id };
    const activeSessionId = get().activeSessionId;
    const sessions = get().sessions.map((session) => session.id === activeSessionId && (!exists || session.profileId === profile.id) ? { ...session, profileId: profile.id, modelOverride: session.profileId === profile.id ? session.modelOverride : undefined } : session);
    saveSettings(settings);
    queueSessionPersistence(sessions, get().sessions);
    set({ settings, sessions });
  },
  removeProfile(profileId) {
    const current = get().settings;
    if (current.profiles.length <= 1) return;
    const profiles = current.profiles.filter((item) => item.id !== profileId);
    const activeProfileId = current.activeProfileId === profileId ? profiles[0]!.id : current.activeProfileId;
    const settings = { ...current, profiles, activeProfileId, defaultProfileId: current.defaultProfileId === profileId ? profiles[0]!.id : current.defaultProfileId };
    const sessions = get().sessions.map((session) => session.profileId === profileId ? { ...session, profileId: activeProfileId, modelOverride: undefined } : session);
    saveSettings(settings);
    queueSessionPersistence(sessions, get().sessions);
    set({ settings, sessions });
  },
  setActiveProfile(profileId) {
    const settings = { ...get().settings, activeProfileId: profileId };
    saveSettings(settings);
    const activeSessionId = get().activeSessionId;
    const sessions = get().sessions.map((session) => session.id === activeSessionId ? { ...session, profileId, modelOverride: session.profileId === profileId ? session.modelOverride : undefined, updatedAt: Date.now() } : session);
    queueSessionPersistence(sessions, get().sessions);
    set({ settings, sessions });
  },
  setDefaultProfile(profileId) {
    if (!get().settings.profiles.some(profile => profile.id === profileId)) return;
    get().patchSettings({ defaultProfileId: profileId });
  },
  moveProfile(profileId, offset) {
    const profiles = [...get().settings.profiles];
    const index = profiles.findIndex(profile => profile.id === profileId);
    if (index < 0 || index + offset < 0 || index + offset >= profiles.length) return;
    [profiles[index], profiles[index + offset]] = [profiles[index + offset]!, profiles[index]!];
    get().patchSettings({ profiles });
  },
  createNewSession(mode = 'chat-only') {
    const state = get();
    const profile = state.settings.profiles.find(item => item.id === state.settings.defaultProfileId) ?? state.settings.profiles.find((item) => item.id === state.settings.activeProfileId) ?? state.settings.profiles[0]!;
    const session = { ...createSession(profile, capabilities.isAndroid ? capabilities.runMode : mode), projectId: activeProjectId() };
    const sessions = [session, ...state.sessions];
    queueSessionPersistence(sessions, get().sessions);
    const settings = { ...state.settings, activeProfileId: profile.id };
    saveSettings(settings);
    set({ sessions, settings, activeSessionId: session.id, demoActive: false });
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
    queueSessionPersistence(sessions, get().sessions);
    set({ sessions });
  },
  appendMessage(sessionId, message) {
    const sessions = get().sessions.map((session) => session.id === sessionId
      ? { ...session, messages: [...session.messages, message], updatedAt: Date.now() }
      : session);
    queueSessionPersistence(sessions, get().sessions);
    set({ sessions });
  },
  updateMessage(sessionId, messageId, updater) {
    const sessions = get().sessions.map((session) => session.id === sessionId
      ? { ...session, messages: session.messages.map((message) => message.id === messageId ? updater(message) : message) }
      : session);
    queueSessionPersistence(sessions, get().sessions);
    set({ sessions });
  },
  deleteSession(sessionId) {
    const refs = get().sessions.find(session => session.id === sessionId)?.messages.flatMap(message => message.attachments ?? []) ?? [];
    void deleteAttachmentRecords(refs).catch(() => undefined);
    let sessions = get().sessions.filter((session) => session.id !== sessionId);
    const projectId = activeProjectId();
    if (!sessions.some(session => session.projectId === projectId)) {
      const profile = get().settings.profiles[0]!;
      sessions = [{ ...createSession(profile), projectId }, ...sessions];
    }
    queueSessionPersistence(sessions, get().sessions);
    const activeSessionId = get().activeSessionId === sessionId ? sessions.find(session => session.projectId === projectId)!.id : get().activeSessionId;
    set({ sessions, activeSessionId });
  },
  setSearchQuery(searchQuery) { set({ searchQuery }); },
  setSettingsOpen(settingsOpen, settingsTab = null) { set({ settingsOpen, settingsTab: settingsOpen ? settingsTab : null }); },
  setOnboardingOpen(onboardingOpen) {
    if (!onboardingOpen) localStorage.setItem('forge-ai.onboarding-complete', '1');
    set({ onboardingOpen });
  },
  setDemoActive(demoActive) { set({ demoActive }); },
  setSidebarOpen(sidebarOpen) { set({ sidebarOpen }); },
  setMemoryProposal(memoryProposal) { set({ memoryProposal }); },
  clearMemoryProposal() { set({ memoryProposal: null }); },
}));

/** Hydrate before the UI accepts input; abandoned streams cannot block a reopened chat. */
export async function hydrateSessions() {
  const restoredSettings = await initializeSettingsPersistence(useAppStore.getState().settings, () => useAppStore.setState({ persistenceDegraded: true }), secretStore);
  useAppStore.setState({ settings: restoredSettings });
  // The request is advisory; denied persistence is not proof of data loss.
  if (navigator.storage?.persist) void navigator.storage.persist().catch(() => false);
  const persisted = await initializeSessionPersistence(() => useAppStore.setState({ persistenceDegraded: true }));
  const state = useAppStore.getState();
  const repaired = persisted.map(session => ({ ...session, mode: capabilities.isAndroid ? capabilities.runMode : session.mode, messages: session.messages.map(message => message.status === 'streaming' ? { ...message, status: 'error' as const, errorCode: 'network' as const } : message) }));
  const sessions = (repaired.length ? repaired : state.sessions).map(session => restoredSettings.profiles.some(profile => profile.id === session.profileId) ? session : { ...session, profileId: restoredSettings.activeProfileId, modelOverride: undefined });
  // Reopen inside the space that was last in use.
  const projects = useProjects.getState();
  const current = sessions.find(session => (session.projectId ?? GENERAL) === projects.activeId) ?? sessions[0]!;
  projects.save({ activeId: current.projectId ?? GENERAL });
  useAppStore.setState({ sessions, activeSessionId: current.id });
  queueSessionPersistence(sessions, persisted);
  window.addEventListener('pagehide', () => { void flushSessionPersistence(); void flushSettingsPersistence(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { void flushSessionPersistence(); void flushSettingsPersistence(); } });
}
