import { lazy, Suspense, useMemo, useRef, useState } from 'react';
import { Bot, ChevronDown, Menu, MessageSquarePlus, Play, Send, Settings2, Square, Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { RunMode } from '@forge-ai/core';
import { ChatTimeline } from './ChatTimeline';
import { AttachmentControls, useAttachmentDraft, attachmentErrorKey } from '../attachments/AttachmentControls';
import { storeAttachments, deleteAttachmentRecords } from '../attachments/attachmentStore';
import { modelCache } from '../models/modelCache';
const ModelPicker = lazy(() => import('../models/ModelPicker').then(module => ({ default: module.ModelPicker })));
const DemoPanel = lazy(() => import('./DemoPanel').then(module => ({ default: module.DemoPanel })));
import { useAppStore } from '../../store';
import { useChat } from '../../hooks/useChat';
import { capabilities } from '../../capabilities';

export function ChatView() {
  const sessionId = useAppStore(state => state.activeSessionId);
  return <ChatViewBody key={sessionId} />;
}
function ChatViewBody() {
  const { t } = useTranslation();
  const [input, setInput] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);
  const settings = useAppStore((state) => state.settings);
  const session = useAppStore((state) => state.sessions.find((item) => item.id === state.activeSessionId));
  const updateSession = useAppStore((state) => state.updateSession);
  const createNewSession = useAppStore(state => state.createNewSession);
  const setSettingsOpen = useAppStore((state) => state.setSettingsOpen);
  const setDemoActive = useAppStore((state) => state.setDemoActive);
  const setSidebarOpen = useAppStore((state) => state.setSidebarOpen);
  const demoActive = useAppStore((state) => state.demoActive);
  const { send, stop, retry } = useChat();
  const activeProfile = settings.profiles.find((item) => item.id === session?.profileId) ?? settings.profiles.find((item) => item.id === settings.activeProfileId);
  const isGenerating = Boolean(session?.messages.some((message) => message.role === 'assistant' && message.status === 'streaming'));
  const hasMessages = Boolean(session?.messages.length);
  const selectedModel = session?.modelOverride ?? activeProfile?.model;
  const visionSupported = Boolean(activeProfile && modelCache.get(activeProfile)?.find(model => model.id === selectedModel)?.supportsVision === true);
  const draft = useAttachmentDraft(session?.id ?? '', visionSupported);
  const [savingFiles, setSavingFiles] = useState(false);
  const savingLock = useRef(false);

  const submit = async () => {
    if ((!input.trim() && !draft.records.length) || isGenerating || draft.busy || savingLock.current || !session) return;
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
      void send(content, false, refs, sessionId).then(accepted => { if (!accepted) void deleteAttachmentRecords(refs).catch(() => undefined); });
    } catch (error) { draft.setError(error instanceof Error && error.message === 'attachmentStorageLimit' ? attachmentErrorKey(error) : 'attachmentStorageError'); }
    finally { savingLock.current = false; setSavingFiles(false); }
  };

  const changeProfile = (profileId: string) => {
    const profile = settings.profiles.find((item) => item.id === profileId);
    if (!profile || !session) return;
    useAppStore.getState().setActiveProfile(profileId);
  };

  const changeMode = (mode: RunMode) => {
    if (session) updateSession(session.id, (current) => ({ ...current, mode }));
  };

  const suggestions = useMemo(() => ['welcomePrompt1', 'welcomePrompt2', 'welcomePrompt3', 'welcomePrompt4'], []);

  return (
    <main className="chat-main">
      <header className="chat-topbar">
        <div className="topbar-left"><button className="mobile-menu-button" onClick={() => setSidebarOpen(true)} aria-label={t('session')}><Menu size={18} /></button><button className="icon-button topbar-new-chat" onClick={() => { createNewSession(); setInput(''); }} aria-label={t('newChat')} title={t('newChat')}><MessageSquarePlus size={19} /></button><div className="mobile-brand"><div className="brand-mark"><Bot size={18} /></div><strong>{t('appName')}</strong></div><div className="topbar-session-title">{session?.title ?? t('newChat')}</div></div>
        <div className="topbar-controls">
          <label className="topbar-select-wrap"><span>{t('provider')}</span><select value={activeProfile?.id ?? ''} disabled={isGenerating || savingFiles} onChange={(event) => changeProfile(event.target.value)} aria-label={t('provider')}>{settings.profiles.map((profile) => <option key={profile.id} value={profile.id}>{profile.name}</option>)}</select><ChevronDown size={13} /></label>
          <button className="topbar-model-button" disabled={isGenerating || savingFiles || !activeProfile} onClick={() => setPickerOpen(true)} aria-label={t('model')}><span>{t('model')}</span><strong>{session?.modelOverride ?? activeProfile?.model ?? t('selectModel')}</strong><ChevronDown size={13} /></button>
          {capabilities.isAndroid
            ? <div className="topbar-select-wrap mode-select mode-readonly"><span>{t('runMode')}</span><strong>{t('chatOnly')}</strong></div>
            : <label className="topbar-select-wrap mode-select"><span>{t('runMode')}</span><select value={session?.mode ?? 'chat-only'} onChange={(event) => changeMode(event.target.value as RunMode)} aria-label={t('runMode')}><option value="chat-only">{t('chatOnly')}</option><option value="local" disabled>{t('localMode')} · {t('comingSoon')}</option><option value="remote" disabled>{t('remoteMode')} · {t('comingSoon')}</option></select><ChevronDown size={13} /></label>}
          <button className="icon-button topbar-settings" disabled={savingFiles || isGenerating} onClick={() => setSettingsOpen(true)} aria-label={t('settings')}><Settings2 size={17} /></button>
        </div>
      </header>
      {capabilities.isAndroid && <div className="android-mode-notice" role="status">{t('androidChatOnlyNotice')}</div>}
      <div className="chat-scroll-area">
        {hasMessages && !demoActive && session ? <ChatTimeline key={session.id} messages={session.messages} retry={retry} /> : <div className="chat-content">
          {!hasMessages && !demoActive && (
            <div className="welcome-state">
              <div className="welcome-icon"><Sparkles size={25} /></div>
              <h1>{t('emptyTitle')}</h1>
              <p>{t('emptyBody')}</p>
              <div className="suggestion-grid">{suggestions.map((key) => <button key={key} onClick={() => setInput(t(key))}><span>{t(key)}</span><span className="suggestion-arrow">↗</span></button>)}</div>
              <button className="demo-launch-button" onClick={() => setDemoActive(true)}><Play size={15} />{t('firstRunDemo')}</button>
            </div>
          )}
          {demoActive && <Suspense fallback={null}><DemoPanel /></Suspense>}
        </div>}
      </div>
      <div className="composer-area">
        <div className="composer-box" onDragOver={event => { if (event.dataTransfer.types.includes('Files')) event.preventDefault(); }} onDrop={event => { if (event.dataTransfer.files.length) { event.preventDefault(); if (!isGenerating && !savingFiles) void draft.addFiles(Array.from(event.dataTransfer.files)); } }} onPaste={event => { const files = Array.from(event.clipboardData.files); if (files.length && !isGenerating && !savingFiles) { event.preventDefault(); void draft.addFiles(files); } }}>
          <AttachmentControls records={draft.records} busy={draft.busy || savingFiles} error={draft.error} disabled={isGenerating} mobile={capabilities.isAndroid} onAdd={files => void draft.addFiles(files)} onRemove={draft.remove} />
          <textarea disabled={savingFiles} value={input} onChange={(event) => setInput(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void submit(); } }} placeholder={t('placeholder')} rows={2} aria-label={t('placeholder')} />
          <div className="composer-footer"><span>{t('chatInputHint')}</span><div className="composer-actions">{demoActive && <button className="demo-active-button" onClick={() => setDemoActive(false)}><Square size={13} />{t('close')}</button>}{isGenerating ? <button className="send-button stop-button" onClick={stop} aria-label={t('stopGenerating')}><Square size={15} />{t('stop')}</button> : <button className="send-button" onClick={() => void submit()} disabled={(!input.trim() && !draft.records.length) || draft.busy || savingFiles} aria-label={t('send')}><Send size={15} />{t('send')}</button>}</div></div>
        </div>
        <div className="composer-disclaimer">{t('networkHint')}</div>
      </div>
      {pickerOpen && activeProfile && session && <Suspense fallback={null}><ModelPicker key={`${session.id}:${activeProfile.id}`} profile={activeProfile} sessionId={session.id} currentModel={session.modelOverride ?? activeProfile.model} onClose={() => setPickerOpen(false)} /></Suspense>}
    </main>
  );
}
