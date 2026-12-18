import { LogoA } from '../../components/LogoA';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Bot, ChevronDown, FolderOpen, Menu, Send, Settings2, Square } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { DEFAULT_CONVERSATION_SETTINGS } from '@forge-ai/storage';
import { ChatTimeline } from './ChatTimeline';
import { AttachmentControls, useAttachmentDraft, attachmentErrorKey } from '../attachments/AttachmentControls';
import { storeAttachments, deleteAttachmentRecords } from '../attachments/attachmentStore';
import { modelCache } from '../models/modelCache';
const ModelPicker = lazy(() => import('../models/ModelPicker').then(module => ({ default: module.ModelPicker })));
const DemoPanel = lazy(() => import('./DemoPanel').then(module => ({ default: module.DemoPanel })));
import { useAppStore } from '../../store';
import { useChat } from '../../hooks/useChat';
import { capabilities } from '../../capabilities';
import { VoiceControls } from '../device/VoiceControls';
import { VoiceChatButton, VoiceChatPanel, useVoiceChat } from '../device/VoiceChat';
import { useOverlayBridge } from '../device/useOverlayBridge';
import { agentSupported, useAgentMode } from '../agent/deviceAgent';
const WorkspaceDialog = lazy(() => import('../workspace/WorkspaceDialog').then(module => ({ default: module.WorkspaceDialog })));

export function ChatView() {
  const sessionId = useAppStore(state => state.activeSessionId);
  return <ChatViewBody key={sessionId} />;
}
function ChatViewBody() {
  const { t } = useTranslation();
  const [input, setInput] = useState('');
  const agentMode = useAgentMode();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [workspaceOpen, setWorkspaceOpen] = useState(false);
  const settings = useAppStore((state) => state.settings);
  const session = useAppStore((state) => state.sessions.find((item) => item.id === state.activeSessionId));
  const setSettingsOpen = useAppStore((state) => state.setSettingsOpen);
  const setDemoActive = useAppStore((state) => state.setDemoActive);
  const setSidebarOpen = useAppStore((state) => state.setSidebarOpen);
  const demoActive = useAppStore((state) => state.demoActive);
  const { send, stop, retry } = useChat();
  const activeProfile = settings.profiles.find((item) => item.id === session?.profileId) ?? settings.profiles.find((item) => item.id === settings.activeProfileId);
  const lastReply = session?.messages.filter(message => message.role === 'assistant' && message.status === 'complete').at(-1)?.content ?? '';
  const settingsOpen = useAppStore(state => state.settingsOpen);
  const isGenerating = Boolean(session?.messages.some((message) => message.role === 'assistant' && message.status === 'streaming'));
  const hasMessages = Boolean(session?.messages.length);
  const updateSession = useAppStore(state => state.updateSession);
  // Editing a message drops it and everything after it, then resends the new text.
  const editMessage = (messageId: string, text: string) => {
    if (!session || isGenerating || budgetHardStop) return;
    const index = session.messages.findIndex(item => item.id === messageId);
    if (index < 0) return;
    const refs = session.messages[index]!.attachments ?? [];
    updateSession(session.id, current => ({ ...current, messages: current.messages.slice(0, index) }));
    void send(text, false, refs, session.id, agentMode && agentSupported && !refs.length);
  };
  const deleteMessage = (messageId: string) => {
    if (!session || isGenerating) return;
    updateSession(session.id, current => ({ ...current, messages: current.messages.filter(item => item.id !== messageId) }));
  };
  const conversation = settings.conversation ?? DEFAULT_CONVERSATION_SETTINGS;
  const usage = session ? session.messages.reduce((total, message) => ({
    tokens: total.tokens + (message.usage?.totalTokens ?? ((message.usage?.inputTokens ?? 0) + (message.usage?.outputTokens ?? 0))),
    cost: total.cost + (message.usage?.cost ?? 0),
    currency: message.usage?.currency ?? total.currency,
  }), { tokens: session.summaryUsage?.totalTokens ?? ((session.summaryUsage?.inputTokens ?? 0) + (session.summaryUsage?.outputTokens ?? 0)), cost: session.summaryUsage?.cost ?? 0, currency: session.summaryUsage?.currency }) : { tokens: 0, cost: 0, currency: undefined as string | undefined };
  const tokenBudgetReached = Boolean(conversation.sessionTokenBudget && usage.tokens >= conversation.sessionTokenBudget);
  const costBudgetReached = Boolean(conversation.sessionCostBudget && usage.cost >= conversation.sessionCostBudget);
  const budgetReached = tokenBudgetReached || costBudgetReached;
  const budgetWarning = Boolean((conversation.sessionTokenBudget && usage.tokens >= conversation.sessionTokenBudget * conversation.warningPercent / 100) || (conversation.sessionCostBudget && usage.cost >= conversation.sessionCostBudget * conversation.warningPercent / 100));
  const budgetHardStop = conversation.hardStop && budgetReached;
  const selectedModel = session?.modelOverride ?? activeProfile?.model;
  const visionSupported = Boolean(activeProfile && modelCache.get(activeProfile)?.find(model => model.id === selectedModel)?.supportsVision === true);
  const draft = useAttachmentDraft(session?.id ?? '', visionSupported);
  const [savingFiles, setSavingFiles] = useState(false);
  const savingLock = useRef(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  // Opening the app (for example from the quick-settings tile) lands on the composer.
  useEffect(() => {
    const focus = () => { if (document.visibilityState === 'visible' && !useAppStore.getState().settingsOpen) inputRef.current?.focus(); };
    document.addEventListener('visibilitychange', focus);
    return () => document.removeEventListener('visibilitychange', focus);
  }, []);
  const voiceChatAvailable = capabilities.isAndroid && capabilities.isTauri;
  const sendSpoken = async (text: string): Promise<string | null> => {
    if (!session || budgetHardStop) return null;
    const accepted = await send(text, false, [], session.id, agentSupported);
    if (!accepted) return null;
    const last = useAppStore.getState().sessions.find(item => item.id === session.id)?.messages.at(-1);
    return last?.role === 'assistant' && last.status === 'complete' ? last.content : null;
  };
  const voiceChatBusy = isGenerating || savingFiles || draft.busy;
  const voiceChat = useVoiceChat({ language: settings.language, blocked: settingsOpen || pickerOpen || workspaceOpen || savingFiles, busy: voiceChatBusy, send: sendSpoken, abort: stop });
  useOverlayBridge({ enabled: voiceChatAvailable, send: sendSpoken, voice: { request: voiceChat.request, stop: voiceChat.stop } });

  const submit = async () => {
    if ((!input.trim() && !draft.records.length) || (agentMode && agentSupported && draft.records.length > 0) || isGenerating || draft.busy || savingLock.current || !session || budgetHardStop) return;
    if (draft.records.some(item => item.ref.kind === 'image') && !visionSupported) { draft.setError('visionRequired'); return; }
    const sessionId = session.id;
    const content = input;
    savingLock.current = true; setSavingFiles(true);
    try {
      const refs = await storeAttachments(draft.records);
      const current = useAppStore.getState();
      const currentSession = current.sessions.find(item => item.id === sessionId);
      const currentProfile = current.settings.profiles.find(item => item.id === currentSession?.profileId);
      if (current.activeSessionId !== sessionId || !currentSession || currentProfile !== activeProfile || (currentSession.modelOverride ?? currentProfile?.model) !== selectedModel) { await deleteAttachmentRecords(refs); return; }
      setInput(''); draft.clear();
      void send(content, false, refs, sessionId, agentMode && agentSupported).then(accepted => { if (!accepted) void deleteAttachmentRecords(refs).catch(() => undefined); });
    } catch (error) { draft.setError(error instanceof Error && error.message === 'attachmentStorageLimit' ? attachmentErrorKey(error) : 'attachmentStorageError'); }
    finally { savingLock.current = false; setSavingFiles(false); }
  };

  const changeProfile = (profileId: string) => {
    const profile = settings.profiles.find((item) => item.id === profileId);
    if (!profile || !session) return;
    useAppStore.getState().setActiveProfile(profileId);
  };

  return (
    <main className="chat-main">
      <header className="chat-topbar">
        <div className="topbar-left"><button className="mobile-menu-button" onClick={() => setSidebarOpen(true)} aria-label={t('session')}><Menu size={18} /></button><div className="mobile-brand"><div className="brand-mark"><LogoA size={18} /></div><strong>{t('appName')}</strong></div><div className="topbar-session-title">{session?.title ?? t('newChat')}</div></div>
        <div className="topbar-controls">
          <label className="topbar-select-wrap"><span>{t('provider')}</span><select value={activeProfile?.id ?? ''} disabled={isGenerating || savingFiles} onChange={(event) => changeProfile(event.target.value)} aria-label={t('provider')}>{settings.profiles.map((profile) => <option key={profile.id} value={profile.id}>{profile.name}</option>)}</select><ChevronDown size={13} /></label>
          <button className="topbar-model-button" disabled={isGenerating || savingFiles || !activeProfile} onClick={() => setPickerOpen(true)} aria-label={t('model')}><span>{t('model')}</span><strong>{session?.modelOverride ?? activeProfile?.model ?? t('selectModel')}</strong><ChevronDown size={13} /></button>
          {capabilities.isTauri && (capabilities.isAndroid || capabilities.platform === 'windows') && <button type="button" className="icon-button" disabled={savingFiles || isGenerating || settingsOpen} onClick={() => setWorkspaceOpen(true)} aria-label={t(capabilities.isAndroid ? 'safTitle' : 'desktopEditorTitle')}><FolderOpen size={17} /></button>}
          <button className="icon-button topbar-settings" disabled={savingFiles || isGenerating} onClick={() => setSettingsOpen(true)} aria-label={t('settings')}><Settings2 size={17} /></button>
        </div>
      </header>
      <div className="chat-scroll-area">
        {hasMessages && !demoActive && session ? <ChatTimeline key={session.id} messages={session.messages} retry={retry} onEdit={isGenerating ? undefined : editMessage} onDelete={isGenerating ? undefined : deleteMessage} /> : <div className="chat-content">
          {!hasMessages && !demoActive && (
            <div className="welcome-state">
              <div className="welcome-icon"><LogoA size={25} /></div>
              <h1>{t('emptyTitle')}</h1>
              <p>{t('emptyBody')}</p>
            </div>
          )}
          {demoActive && <Suspense fallback={null}><DemoPanel /></Suspense>}
        </div>}
      </div>
      <div className="composer-area">
        {agentMode && agentSupported && draft.records.length > 0 && <p className="warning-note">{t('agentNoAttachments')}</p>}
        <div className="composer-box" onDragOver={event => { if (event.dataTransfer.types.includes('Files')) event.preventDefault(); }} onDrop={event => { if (event.dataTransfer.files.length) { event.preventDefault(); if (!isGenerating && !savingFiles) void draft.addFiles(Array.from(event.dataTransfer.files)); } }} onPaste={event => { const files = Array.from(event.clipboardData.files); if (files.length && !isGenerating && !savingFiles) { event.preventDefault(); void draft.addFiles(files); } }}>
          <AttachmentControls records={draft.records} busy={draft.busy || savingFiles} error={draft.error} disabled={isGenerating} mobile={capabilities.isAndroid} onAdd={files => void draft.addFiles(files)} onRemove={draft.remove} />
          <textarea ref={inputRef} disabled={savingFiles} value={input} onChange={(event) => setInput(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey && !capabilities.isAndroid && !event.nativeEvent.isComposing) { event.preventDefault(); void submit(); } }} placeholder={t('placeholder')} rows={1} aria-label={t('placeholder')} />
          <div className="composer-footer"><span>{t('chatInputHint')}</span><div className="composer-actions">{agentMode && agentSupported && <button type="button" className="agent-chip" onClick={() => setSettingsOpen(true, 'agent')} aria-label={`${t('agentMode')} · ${t('settings')}`} title={t('agentChipHint')}><Bot size={12} />{t('agentMode')}</button>}{voiceChatAvailable && <VoiceChatButton chat={voiceChat} disabled={voiceChatBusy || budgetHardStop || !session} />}{demoActive && <button className="demo-active-button" onClick={() => setDemoActive(false)}><Square size={13} />{t('close')}</button>}{isGenerating ? <button className="send-button stop-button" onClick={stop} aria-label={t('stopGenerating')}><Square size={15} />{t('stop')}</button> : <button className="send-button" onClick={() => void submit()} disabled={(!input.trim() && !draft.records.length) || (agentMode && agentSupported && draft.records.length > 0) || draft.busy || savingFiles || budgetHardStop} aria-label={t('send')}><Send size={15} />{t('send')}</button>}</div></div>
        </div>
        {voiceChatAvailable && <VoiceChatPanel chat={voiceChat} language={settings.language} />}
        {voiceChatAvailable && session && <details className="voice-tools"><summary>{t('voiceToolsSummary')}</summary><VoiceControls language={settings.language} reply={lastReply} disabled={settingsOpen || pickerOpen || workspaceOpen || isGenerating || savingFiles || voiceChat.active} onTranscript={text => { if (agentMode && agentSupported && !draft.records.length && !input.trim() && !budgetHardStop) { void send(text, false, [], session.id, true).then(accepted => { if (!accepted) setInput(previous => previous.trim() ? `${previous} ${text}` : text); }); } else setInput(previous => previous.trim() ? `${previous} ${text}` : text); }} /></details>}
        {budgetHardStop && <p className="warning-note session-budget-note">{t('sessionBudgetReached')}</p>}{!budgetHardStop && budgetWarning && <p className="warning-note session-budget-note">{t('sessionBudgetWarning')}</p>}
        <div className="composer-disclaimer"><span>{t('networkHint')}</span><span className="session-usage-meter" dir="ltr">{t('sessionUsageMeter', { tokens: usage.tokens })}{usage.cost > 0 ? ` · ${usage.currency && /^[A-Z]{3}$/.test(usage.currency) ? new Intl.NumberFormat(undefined, { style: 'currency', currency: usage.currency }).format(usage.cost) : `${usage.cost.toFixed(4)} ${usage.currency ?? ''}`}` : ''}</span></div>
      </div>
      {workspaceOpen && <Suspense fallback={null}><WorkspaceDialog onClose={() => setWorkspaceOpen(false)} /></Suspense>}
      {pickerOpen && activeProfile && session && <Suspense fallback={null}><ModelPicker key={`${session.id}:${activeProfile.id}`} profile={activeProfile} sessionId={session.id} currentModel={session.modelOverride ?? activeProfile.model} onClose={() => setPickerOpen(false)} /></Suspense>}
    </main>
  );
}
