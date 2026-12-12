import { lazy, Suspense, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Plus, X, Trash2, Copy, ChevronUp, ChevronDown, CheckCircle2, AlertCircle, RefreshCw, Cpu, Code2, ShieldCheck, Mic, FolderOpen, Brain, Palette, SlidersHorizontal, MessagesSquare, Bot, KeyRound } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { createProfile, providerPresets, validateProfile } from '@forge-ai/config';
import { getProvider } from '@forge-ai/providers';
import { ProviderError, LANGUAGE_NAMES, SUPPORTED_LANGUAGES, isSupportedLanguage, type ModelInfo, type ProviderProfile } from '@forge-ai/core';
import { DEFAULT_CONVERSATION_SETTINGS, secretErrorKey } from '@forge-ai/storage';
import { secretStore, androidSecretAuthentication } from '../../services';
import { useAppStore } from '../../store';
import { capabilities } from '../../capabilities';
import { DeviceToolsPanel } from '../device/DeviceToolsPanel';
import { PermissionsPanel } from '../permissions/PermissionsPanel';
import { resetStyle, setStyleLearning, styleLearningOn } from '../memory/userStyle';
import { AgentSettingsPanel } from '../agent/AgentSettingsPanel';
import { agentSupported } from '../agent/deviceAgent';
import { SafWorkspacePanel } from '../workspace/SafWorkspacePanel';
import { DesktopWorkspacePanel } from '../workspace/DesktopWorkspacePanel';
import { RemoteWorkspacePanel } from '../workspace/RemoteWorkspacePanel';
import { safWorkspace } from '../workspace/safWorkspace';
import { exportSettings, importSettings } from './settingsBackup';
import { exportWithCredentials, importDecryptedSettings } from './credentialBackup';
import { decryptBackup, encryptBackup, ENCRYPTED_BACKUP_FORMAT, EncryptedBackupError } from './encryptedBackup';
import { providerErrorKey } from './profileErrors';
import { modelCache } from '../models/modelCache';
import { fetchSavedModels } from '../models/modelService';
const MemoryDialog = lazy(() => import('../memory/MemoryDialog').then(module => ({ default: module.MemoryDialog })));

const sections = [
  { id: 'connection', label: 'settingsAiModels', desc: 'descConnection', icon: Cpu, group: 'ai' },
  { id: 'chat', label: 'settingsChat', desc: 'descChat', icon: MessagesSquare, group: 'ai' },
  { id: 'memory', label: 'settingsMemory', desc: 'descMemory', icon: Brain, group: 'ai' },
  { id: 'voice', label: 'settingsVoice', desc: 'descVoice', icon: Mic, group: 'ai' },
  { id: 'permissions', label: 'settingsPermissions', desc: 'descPermissions', icon: KeyRound, group: 'agent' },
  { id: 'agent', label: 'agentMode', desc: 'descAgent', icon: Bot, group: 'agent' },
  { id: 'coding', label: 'settingsCoding', desc: 'descCoding', icon: Code2, group: 'agent' },
  { id: 'tools', label: 'settingsDevice', desc: 'descTools', icon: ShieldCheck, group: 'agent' },
  { id: 'more', label: 'settingsAppearance', desc: 'descAppearance', icon: Palette, group: 'app' },
  { id: 'files', label: 'settingsFiles', desc: 'descFiles', icon: FolderOpen, group: 'app' },
  { id: 'advanced', label: 'advanced', desc: 'descAdvanced', icon: SlidersHorizontal, group: 'app' },
] as const;
const sectionGroups = [
  { id: 'ai', label: 'settingsGroupAi' },
  { id: 'agent', label: 'settingsGroupAgent' },
  { id: 'app', label: 'settingsGroupApp' },
] as const;
type SettingsSection = typeof sections[number]['id'];

const presetOrder = ['openai', 'anthropic', 'gemini', 'openrouter', 'ollama', 'custom'];

function sameEndpoint(a: ProviderProfile, b: ProviderProfile) {
  return a.kind === b.kind && a.baseUrl.trim().replace(/\/+$/, '') === b.baseUrl.trim().replace(/\/+$/, '');
}
export function SettingsDialog() {
  const { t, i18n } = useTranslation();
  const dialogRef = useRef<HTMLElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement;
    dialogRef.current?.focus();
    return () => { if (previous instanceof HTMLElement && previous.isConnected) previous.focus(); };
  }, []);
  const settings = useAppStore(state => state.settings);
  const patchSettings = useAppStore(state => state.patchSettings);
  const upsertProfile = useAppStore(state => state.upsertProfile);
  const removeProfile = useAppStore(state => state.removeProfile);
  const setDefault = useAppStore(state => state.setDefaultProfile);
  const moveProfile = useAppStore(state => state.moveProfile);
  const setOpen = useAppStore(state => state.setSettingsOpen);
  const first = settings.profiles.find(item => item.id === settings.activeProfileId) ?? settings.profiles[0]!;
  const [draft, setDraft] = useState<ProviderProfile>(() => ({ ...first }));
  const saved = settings.profiles.find(item => item.id === draft.id);
  const [headersText, setHeadersText] = useState(() => JSON.stringify(first.customHeaders, null, 2));
  const [apiKey, setApiKey] = useState('');
  const [hasKey, setHasKey] = useState(false);
  const [replaceKey, setReplaceKey] = useState(false);
  const [removeKey, setRemoveKey] = useState(false);
  const [models, setModels] = useState<ModelInfo[]>(() => modelCache.get(first) ?? []);
  const [modelQuery, setModelQuery] = useState('');
  const [status, setStatus] = useState<{ kind: 'success' | 'error' | 'busy'; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const requestedTab = useAppStore(state => state.settingsTab);
  const [tab, setTab] = useState<SettingsSection>(() => sections.some(item => item.id === requestedTab && ((item.id !== 'agent' && item.id !== 'permissions') || agentSupported)) ? requestedTab as SettingsSection : 'connection');
  const [memoryOpen, setMemoryOpen] = useState(false);
  const [authEnabled, setAuthEnabled] = useState<boolean | null>(null);
  useEffect(() => {
    if (androidSecretAuthentication.supported) void androidSecretAuthentication.get().then(setAuthEnabled).catch(() => setAuthEnabled(null));
  }, []);
  const toggleAuthentication = async (enabled: boolean) => {
    setBusy(true);
    try { await androidSecretAuthentication.set(enabled); setAuthEnabled(enabled); }
    catch (error) { setStatus({ kind: 'error', message: t(secretErrorKey(error, 'secretAuthenticationFailed')) }); }
    finally { setBusy(false); }
  };
  const [keyLoading, setKeyLoading] = useState(true);
  const operation = useRef<AbortController | null>(null);
  const operationLock = useRef(false);
  const conversation = settings.conversation ?? DEFAULT_CONVERSATION_SETTINGS;
  const updateConversation = (patch: Partial<typeof conversation>) => patchSettings({ conversation: { ...conversation, ...patch } });
  const keyRef = saved?.secretRef ?? (saved ? `provider:${saved.id}` : undefined);
  const dirty = !saved || JSON.stringify(draft) !== JSON.stringify(saved) || headersText !== JSON.stringify(saved.customHeaders, null, 2) || Boolean(apiKey.trim()) || removeKey;
  useEffect(() => {
    let active = true;
    setKeyLoading(true); setHasKey(false);
    void (keyRef ? secretStore.has(keyRef) : Promise.resolve(false)).then(key => { if (active) { setHasKey(key); if (!key && saved?.secretRef) setStatus({ kind: 'error', message: t('secretKeyInvalidated') }); } }).catch(error => {
      if (active) setStatus({ kind: 'error', message: t(secretErrorKey(error, 'keyReadFailed')) });
    }).finally(() => { if (active) setKeyLoading(false); });
    return () => { active = false; };
  }, [keyRef, saved?.secretRef, t]);
  useEffect(() => () => operation.current?.abort(), []);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  const mayDiscard = () => !busy && (!dirty || window.confirm(t('unsavedProfileConfirm')));
  const close = () => { if (mayDiscard()) setOpen(false); };
  const loadDraft = (profile: ProviderProfile) => {
    if (profile.id !== draft.id) { setHasKey(false); setKeyLoading(Boolean(settings.profiles.some(item => item.id === profile.id))); }
    setDraft({ ...profile }); setHeadersText(JSON.stringify(profile.customHeaders, null, 2));
    setApiKey(''); setReplaceKey(false); setRemoveKey(false); setModels(modelCache.get(profile) ?? []); setModelQuery(''); setStatus(null);
  };
  const select = (profile: ProviderProfile) => { if (profile.id !== draft.id && mayDiscard()) loadDraft(profile); };
  const presetLabel = (id: string) => t(({ openai: 'presetOpenAI', openrouter: 'presetOpenRouter', anthropic: 'presetAnthropic', gemini: 'presetGemini', ollama: 'presetOllama', custom: 'presetCustom' } as Record<string, string>)[id] ?? 'presetCustom');
  const orderedPresets = [...providerPresets].sort((a, b) => presetOrder.indexOf(a.id) - presetOrder.indexOf(b.id));
  const updateDraft = <K extends keyof ProviderProfile,>(key: K, value: ProviderProfile[K]) => { setDraft(current => ({ ...current, [key]: value })); setStatus(null); if (key === 'kind' || key === 'baseUrl') setModels([]); };
  const choosePreset = (id: string) => {
    const preset = providerPresets.find(item => item.id === id);
    if (preset) { setDraft(current => ({ ...current, name: presetLabel(id), kind: preset.kind, baseUrl: preset.baseUrl, model: preset.model, reasoningEffort: undefined })); setModels([]); setStatus(null); }
  };
  const validateDraft = (): ProviderProfile | null => {
    let parsed: unknown;
    try { parsed = JSON.parse(headersText); } catch { setStatus({ kind: 'error', message: t('invalidHeaders') }); return null; }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || Object.values(parsed).some(value => typeof value !== 'string')) {
      setStatus({ kind: 'error', message: t('invalidHeaders') }); return null;
    }
    try {
      const profile = validateProfile({ ...draft, customHeaders: parsed as Record<string, string> });
      if (apiKey.trim() && new URL(profile.baseUrl).protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(new URL(profile.baseUrl).hostname)) {
        setStatus({ kind: 'error', message: t('insecureKeyBlocked') }); return null;
      }
      if (saved && !sameEndpoint(saved, profile) && (hasKey || Boolean(saved.secretRef)) && !apiKey.trim() && !removeKey) {
        setStatus({ kind: 'error', message: t('endpointKeyChange') }); return null;
      }
      if (replaceKey && !apiKey.trim()) { setStatus({ kind: 'error', message: t('apiKeyRequired') }); return null; }
      return profile;
    } catch (error) {
      const key = error instanceof Error && error.message === 'SENSITIVE_HEADER' ? 'sensitiveHeaderNotAllowed' : error instanceof Error && error.message === 'INVALID_HEADERS' ? 'invalidHeaders' : error instanceof Error && error.message === 'INVALID_URL' ? 'invalidBaseUrl' : 'invalidProfileFields';
      setStatus({ kind: 'error', message: t(key) }); return null;
    }
  };
  const getKey = async (profile: ProviderProfile) => {
    const key = apiKey.trim() || (!removeKey && keyRef ? await secretStore.get(keyRef) : null) || undefined;
    if (key && !apiKey.trim() && saved && !sameEndpoint(saved, profile)) throw new ProviderError('invalid_request', 'endpoint changed');
    if (key && new URL(profile.baseUrl).protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(new URL(profile.baseUrl).hostname)) throw new ProviderError('invalid_request', 'insecure endpoint');
    return key;
  };
  const run = async (kind: 'test' | 'models') => {
    if (operationLock.current || keyLoading) return;
    const profile = validateDraft(); if (!profile) return;
    operationLock.current = true; setBusy(true);
    const controller = new AbortController(); operation.current = controller;
    setStatus({ kind: 'busy', message: t(kind === 'test' ? 'connectionTesting' : 'fetchingModels') });
    try {
      const key = await getKey(profile);
      if (controller.signal.aborted) return;
      const provider = getProvider(profile.kind);
      if (kind === 'models') {
        const items = saved && !dirty ? await fetchSavedModels(saved, true, controller.signal) : await provider.listModels(profile, key, controller.signal);
        if (!controller.signal.aborted) { setModels(items); setStatus({ kind: 'success', message: t('modelsFound', { count: items.length }) }); }
      } else {
        // Unlike GET /models, this verifies the selected model can generate text.
        let received = false;
        for await (const chunk of provider.streamChat({ profile: { ...profile, maxTokens: Math.min(profile.maxTokens, 256) }, apiKey: key, signal: controller.signal, messages: [{ role: 'user', content: 'Reply with OK.' }] })) {
          if (chunk.type === 'text' && chunk.text?.trim()) received = true;
        }
        if (!received) throw new ProviderError('malformed_response', 'empty response');
        if (!controller.signal.aborted) setStatus({ kind: 'success', message: t('chatConnectionOk') });
      }
    } catch (error) { if (!controller.signal.aborted) setStatus({ kind: 'error', message: t(secretErrorKey(error, providerErrorKey(error, kind === 'models'))) }); }
    finally { if (controller.signal.aborted) setStatus(null); operationLock.current = false; operation.current = null; setBusy(false); }
  };
  const save = async () => {
    if (operationLock.current || keyLoading) return;
    const profile = validateDraft(); if (!profile) return;
    operationLock.current = true; setBusy(true);
    try {
      if (apiKey.trim()) { profile.secretRef = `provider:${profile.id}`; await secretStore.set(profile.secretRef, apiKey.trim()); }
      else if (removeKey) { if (keyRef) await secretStore.delete(keyRef); profile.secretRef = undefined; }
      else profile.secretRef = saved?.secretRef;
      modelCache.invalidate(profile.id);
      upsertProfile(profile);
      loadDraft(profile);
      setHasKey(Boolean(apiKey.trim()) || (!removeKey && hasKey));
      setStatus({ kind: 'success', message: t(apiKey.trim() ? (secretStore.protection === 'native' ? 'apiKeyStored' : 'browserKeyStored') : 'profileSaved') });
    } catch (error) { setStatus({ kind: 'error', message: t(secretErrorKey(error, 'saveKeyFailed')) }); }
    finally { setBusy(false); operationLock.current = false; }
  };
  const remove = async () => {
    if (!saved || settings.profiles.length <= 1 || !mayDiscard() || !window.confirm(t('deleteProfileConfirm'))) return;
    if (operationLock.current) return;
    operationLock.current = true; setBusy(true);
    try {
      if (keyRef) await secretStore.delete(keyRef);
      modelCache.invalidate(saved.id);
      removeProfile(saved.id);
      const next = useAppStore.getState().settings.profiles[0]!; loadDraft(next);
    } catch (error) { setStatus({ kind: 'error', message: t(secretErrorKey(error, 'keyDeleteFailed')) }); }
    finally { setBusy(false); operationLock.current = false; }
  };
  const backupInput = useRef<HTMLInputElement>(null);
  const [backupPassphrase, setBackupPassphrase] = useState('');
  const [backupIncludeKeys, setBackupIncludeKeys] = useState(false);
  const [encryptedImport, setEncryptedImport] = useState<string | null>(null);
  const exportBackup = async () => {
    if (busy || (backupIncludeKeys && (!backupPassphrase || !window.confirm(t('backupIncludeKeysConfirm'))))) return;
    if (backupPassphrase && backupPassphrase.length < 12) { setStatus({ kind: 'error', message: t('backupPassphraseTooShort') }); return; }
    setBusy(true);
    try {
      const plain = backupIncludeKeys ? await exportWithCredentials(settings, secretStore) : exportSettings(settings);
      let content = plain;
      let name = 'forgeai-settings.json';
      if (backupPassphrase) {
        content = await encryptBackup(plain, backupPassphrase);
        name = 'forgeai-settings.encrypted.json';
      }
      const url = URL.createObjectURL(new Blob([content], { type: 'application/json' }));
      const anchor = document.createElement('a'); anchor.href = url; anchor.download = name; anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setBackupPassphrase('');
      setBackupIncludeKeys(false);
    } catch (error) {
      setStatus({ kind: 'error', message: t(error instanceof EncryptedBackupError && error.code === 'passphraseTooShort' ? 'backupPassphraseTooShort' : secretErrorKey(error, 'settingsBackupFailed')) });
    } finally { setBusy(false); }
  };
  const applyImport = async (raw: string, decrypted = false) => {
    setBusy(true);
    try {
      const current = useAppStore.getState().settings;
      const next = decrypted ? await importDecryptedSettings(raw, current, secretStore) : importSettings(raw, current);
      useAppStore.getState().setSettings(next);
      const active = next.profiles.find(item => item.id === next.activeProfileId) ?? next.profiles[0];
      if (active) loadDraft(active);
      await i18n.changeLanguage(next.language);
      setStatus({ kind: 'success', message: t('settingsBackupSuccess') });
    } catch (error) { setStatus({ kind: 'error', message: t(secretErrorKey(error, 'settingsBackupError')) }); }
    finally { setBusy(false); }
  };
  const importBackup = async (file: File) => {
    if (file.size > 2 * 1024 * 1024) { setStatus({ kind: 'error', message: t('settingsBackupError') }); return; }
    if (!mayDiscard() || !window.confirm(t('settingsBackupConfirm'))) return;
    setBusy(true);
    try {
      const raw = await file.text();
      const parsed = JSON.parse(raw) as { format?: unknown } | null;
      if (parsed?.format === ENCRYPTED_BACKUP_FORMAT) { setEncryptedImport(raw); return; }
      setEncryptedImport(null);
      await applyImport(raw);
    } catch { setStatus({ kind: 'error', message: t('settingsBackupError') }); }
    finally { setBusy(false); }
  };
  const decryptImport = async () => {
    if (!encryptedImport || !backupPassphrase || !mayDiscard()) return;
    setBusy(true);
    try {
      const plain = await decryptBackup(encryptedImport, backupPassphrase);
      setBackupPassphrase('');
      setEncryptedImport(null);
      setBusy(false);
      await applyImport(plain, true);
    } catch (error) {
      setBusy(false);
      setStatus({ kind: 'error', message: t(error instanceof EncryptedBackupError && error.code === 'wrongPassphrase' ? 'backupWrongPassphrase' : 'settingsBackupError') });
    }
  };
  const duplicate = () => {
    if (!saved || !mayDiscard()) return;
    loadDraft({ ...saved, id: crypto.randomUUID(), name: t('profileCopyName', { name: saved.name }), secretRef: undefined, customHeaders: { ...saved.customHeaders } });
  };
  const selectedSection = sections.find(item => item.id === tab)!;
  const SectionIcon = selectedSection.icon;
  const androidTools = capabilities.isAndroid && capabilities.isTauri;
  const providerSection = tab === 'connection' || tab === 'advanced';
  const changeSection = (next: SettingsSection) => {
    if (!busy) { setTab(next); contentRef.current?.scrollTo({ top: 0 }); }
  };
  const handleDialogKey = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Escape') { event.preventDefault(); close(); return; }
    if (event.key !== 'Tab' || memoryOpen) return;
    const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled):not([type="hidden"]), select:not(:disabled), textarea:not(:disabled), summary, a[href], [tabindex="0"]')).filter(element => element.getClientRects().length > 0);
    const first = controls[0], last = controls[controls.length - 1];
    if (!first || !last) return;
    const active = document.activeElement;
    if (event.shiftKey && (active === first || active === event.currentTarget)) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && (active === last || active === event.currentTarget)) { event.preventDefault(); first.focus(); }
  };
  return <div className="modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) close(); }}>
    <section ref={dialogRef} tabIndex={-1} className="settings-modal settings-center" role="dialog" aria-modal="true" aria-label={t('settings')} onKeyDown={handleDialogKey}>
      <header className="modal-header"><div><h2>{t('settings')}</h2><p>{t('networkHint')}</p></div><button className="icon-button" onClick={close} disabled={busy} aria-label={t('close')}><X size={20} /></button></header>
      <div className="settings-layout">
        <nav className="settings-category-nav" aria-label={t('settings')}>
          {sectionGroups.map(group => <div key={group.id} className="settings-nav-group" role="group" aria-label={t(group.label)}>
            <span className="settings-nav-group-label" aria-hidden="true">{t(group.label)}</span>
            {sections.filter(item => item.group === group.id && ((item.id !== 'agent' && item.id !== 'permissions') || agentSupported)).map(({ id, label, icon: Icon }) => <button key={id} type="button" data-testid={`tab-${id}`} aria-current={tab === id ? 'page' : undefined} disabled={busy} onClick={() => changeSection(id)}><Icon size={19} aria-hidden="true" /><span>{t(label)}</span></button>)}
          </div>)}
        </nav>
        <div className="settings-main">
          <div className="settings-page-heading"><SectionIcon size={23} aria-hidden="true" /><h3>{t(selectedSection.label)}</h3></div><p className="section-desc">{t(selectedSection.desc)}</p>
          <div ref={contentRef} className="settings-page-scroll">
            {providerSection && <div className="settings-card provider-card">
              <details className="provider-management">
                <summary><span>{t('profiles')}</span><bdi>{draft.name}</bdi></summary>
                <div className="provider-management-body">
                {settings.profiles.map((profile, index) => <div className="profile-row" key={profile.id}>
                  <button disabled={busy} className={`profile-nav-item ${draft.id === profile.id ? 'selected' : ''}`} onClick={() => select(profile)}><span className="profile-nav-copy"><strong>{profile.name}</strong><small dir="ltr">{profile.model}</small>{settings.defaultProfileId === profile.id && <small>{t('defaultProfile')}</small>}</span></button>
                  <button className="icon-button" aria-label={t('moveProfileUp', { name: profile.name })} disabled={busy || index === 0} onClick={() => moveProfile(profile.id, -1)}><ChevronUp size={17} /></button>
                  <button className="icon-button" aria-label={t('moveProfileDown', { name: profile.name })} disabled={busy || index === settings.profiles.length - 1} onClick={() => moveProfile(profile.id, 1)}><ChevronDown size={17} /></button>
                </div>)}
                <button className="add-profile-button" disabled={busy} onClick={() => { if (mayDiscard()) loadDraft({ ...createProfile('custom'), name: t('presetCustom') }); }}><Plus size={16} />{t('addProvider')}</button>
                  <div className="profile-actions">
                {saved && <><button className="secondary-button" disabled={busy} onClick={duplicate}><Copy size={15} />{t('duplicateProfile')}</button><button className="secondary-button" disabled={busy || settings.defaultProfileId === saved.id} onClick={() => setDefault(saved.id)}>{t('setDefaultProfile')}</button></>}
                {saved && settings.profiles.length > 1 && <button className="danger-ghost" disabled={busy} onClick={() => void remove()}><Trash2 size={15} />{t('deleteProfile')}</button>}
                  </div>
                </div>
              </details>
          <div className="settings-section-heading"><div><h3>{saved ? t('editProvider') : t('newProvider')}</h3><p>{dirty ? t('unsavedChanges') : t('profileSaved')}</p></div></div>
          <fieldset className="profile-fieldset" disabled={busy}>
            <div className="form-grid">
              <label className="form-field full"><span>{t('selectPreset')}</span><select value={providerPresets.find(preset => preset.kind === draft.kind && preset.baseUrl === draft.baseUrl)?.id ?? 'custom'} onChange={event => choosePreset(event.target.value)}>{orderedPresets.map(preset => <option key={preset.id} value={preset.id}>{presetLabel(preset.id)}</option>)}</select></label>
              <div className="form-field full"><span>{t('apiKey')}</span>
                {(hasKey || Boolean(saved?.secretRef)) && !replaceKey && !removeKey ? <div className="secret-input"><input dir="ltr" type="password" readOnly value="••••••••" aria-label={t('apiKey')} /><button type="button" onClick={() => setReplaceKey(true)}>{t('replaceKey')}</button><button type="button" onClick={() => setRemoveKey(true)}>{t('removeKey')}</button></div>
                  : removeKey ? <div className="profile-actions"><span>{t('keyWillBeRemoved')}</span><button className="secondary-button" onClick={() => setRemoveKey(false)}>{t('cancel')}</button></div>
                  : <div className="secret-input"><input dir="ltr" aria-label={t('apiKey')} type="password" value={apiKey} onChange={event => setApiKey(event.target.value)} autoComplete="new-password" placeholder={t('optional')} />{replaceKey && <button type="button" onClick={() => { setReplaceKey(false); setApiKey(''); }}>{t('cancel')}</button>}</div>}
                <small>{secretStore.protection === 'native' ? t('apiKeyHint') : t('keyStorageWarning')}</small>
              </div>
              <label className="form-field full"><span>{t('modelName')}</span><input dir="ltr" value={draft.model} onChange={event => updateDraft('model', event.target.value)} list="model-options" /><datalist id="model-options">{models.map(model => <option key={model.id} value={model.id}>{model.name}</option>)}</datalist></label>
              <div className="settings-simple-models form-field full">
                <div className="settings-simple-model-actions"><button className="secondary-button" disabled={busy || keyLoading} onClick={() => void run('models')}><RefreshCw size={15} />{t('fetchModels')}</button><button className="secondary-button" disabled={busy || keyLoading} onClick={() => void run('test')}>{t('testConnection')}</button>{models.length > 0 && <span className="muted">{t('modelsFound', { count: models.length })}</span>}</div>
                {models.length > 0 && <><label className="form-field"><span>{t('searchModels')}</span><input value={modelQuery} onChange={event => setModelQuery(event.target.value)} /></label><label className="form-field"><span>{t('chooseModel')}</span><select dir="ltr" value={models.some(model => model.id === draft.model) ? draft.model : ''} onChange={event => updateDraft('model', event.target.value)}><option value="">{t('chooseModel')}</option>{models.filter(model => `${model.id} ${model.name}`.toLowerCase().includes(modelQuery.toLowerCase())).map(model => <option key={model.id} value={model.id}>{model.name} · {model.id}</option>)}</select></label></>}
              </div>
            </div>
          </fieldset>

              <div className="settings-advanced" hidden={tab !== 'advanced'}>
                <fieldset className="profile-fieldset" disabled={busy}><div className="form-grid">
                <label className="form-field"><span>{t('profileName')}</span><input value={draft.name} onChange={event => updateDraft('name', event.target.value)} /></label>
                <label className="form-field"><span>{t('providerType')}</span><select value={draft.kind} onChange={event => { updateDraft('kind', event.target.value as ProviderProfile['kind']); updateDraft('reasoningEffort', undefined); }}><option value="openai-compatible">{t('providerOpenAI')}</option><option value="anthropic">{t('providerAnthropic')}</option><option value="gemini">{t('providerGemini')}</option><option value="ollama">{t('providerOllama')}</option></select></label>
                <label className="form-field full"><span>{t('baseUrl')}</span><input dir="ltr" value={draft.baseUrl} onChange={event => updateDraft('baseUrl', event.target.value)} /></label>
                <label className="form-field"><span>{t('maxTokens')}</span><input dir="ltr" type="number" min="1" value={draft.maxTokens} onChange={event => updateDraft('maxTokens', Number(event.target.value))} /></label>
                <label className="form-field"><span>{t('temperature')} · {draft.temperature.toFixed(1)}</span><input dir="ltr" type="range" min="0" max="2" step="0.1" value={draft.temperature} onChange={event => updateDraft('temperature', Number(event.target.value))} /></label>
                <label className="form-field"><span>{t('timeout')}</span><input dir="ltr" type="number" min="1" max="600" value={draft.timeoutMs / 1000} onChange={event => updateDraft('timeoutMs', Number(event.target.value) * 1000)} /></label>
                <label className="form-field"><span>{t('reasoning')}</span><select disabled={draft.kind === 'anthropic' || draft.kind === 'gemini'} value={draft.reasoningEffort ?? ''} onChange={event => updateDraft('reasoningEffort', (event.target.value || undefined) as ProviderProfile['reasoningEffort'])}><option value="">{t('providerDefault')}</option><option value="low">{t('low')}</option><option value="medium">{t('medium')}</option><option value="high">{t('high')}</option></select></label>
                <label className="form-field full"><span>{t('customHeaders')}</span><textarea dir="ltr" rows={3} value={headersText} onChange={event => setHeadersText(event.target.value)} spellCheck={false} /></label>
                </div></fieldset>
              </div>
              {tab === 'connection' && <button className="secondary-button" type="button" disabled={busy} onClick={() => changeSection('advanced')}><SlidersHorizontal size={16} />{t('advanced')}</button>}
          {capabilities.isAndroid && <p className="warning-note">{t('androidKeyStorageWarning')}</p>}
          {draft.baseUrl.startsWith('http://') && <p className="warning-note">{t('insecureHttpWarning')}</p>}
            </div>}
            {tab === 'coding' && <div className="settings-tools">
              {safWorkspace.supported && <SafWorkspacePanel />}
              {safWorkspace.desktopSupported && <DesktopWorkspacePanel />}
              {capabilities.supportsNativeSecretStorage && <RemoteWorkspacePanel />}
              {!capabilities.supportsNativeSecretStorage && <p className="settings-card muted">{t('settingsNativeUnavailable')}</p>}
            </div>}
            {tab === 'tools' && <div className="settings-tools">
              {androidTools ? <DeviceToolsPanel key="device" /> : <p className="settings-card muted">{t('settingsNativeUnavailable')}</p>}
              {androidSecretAuthentication.supported && <div className="settings-card">
                <label className="check-setting"><input type="checkbox" checked={authEnabled === true} disabled={busy || authEnabled === null} onChange={event => void toggleAuthentication(event.target.checked)} />{t('secretAuthenticationToggle')}</label>
              </div>}
            </div>}
            {tab === 'permissions' && <PermissionsPanel />}
            {tab === 'agent' && <AgentSettingsPanel />}
            {tab === 'chat' && <>
              <div className="settings-card"><h4>{t('conversationEfficiency')}</h4><div className="form-grid">
                <label className="check-setting form-field full"><input type="checkbox" checked={conversation.summaryEnabled} onChange={event => updateConversation({ summaryEnabled: event.target.checked })} />{t('autoSummarize')}</label>
                <label className="form-field"><span>{t('summaryProfile')}</span><select value={conversation.summaryProfileId ?? ''} onChange={event => updateConversation({ summaryProfileId: event.target.value || undefined })}><option value="">{t('providerDefault')}</option>{settings.profiles.map(profile => <option key={profile.id} value={profile.id}>{profile.name}</option>)}</select></label>
                <label className="form-field"><span>{t('summaryModel')}</span><input dir="ltr" value={conversation.summaryModel ?? ''} onChange={event => updateConversation({ summaryModel: event.target.value || undefined })} /></label>
                <label className="form-field"><span>{t('windowMessages')}</span><input dir="ltr" type="number" min="6" value={conversation.windowMessages} onChange={event => updateConversation({ windowMessages: Math.max(6, Number(event.target.value) || 6) })} /></label>
                <label className="form-field"><span>{t('summaryTokenLimit')}</span><input dir="ltr" type="number" min="64" value={conversation.maxSummaryTokens} onChange={event => updateConversation({ maxSummaryTokens: Math.max(64, Number(event.target.value) || 64) })} /></label>
              </div></div>
              <div className="settings-card"><h4>{t('sessionLimitsTitle')}</h4><div className="form-grid">
                <label className="form-field"><span>{t('sessionTokenBudget')}</span><input dir="ltr" type="number" min="0" max="100000000" value={conversation.sessionTokenBudget ?? ''} onChange={event => updateConversation({ sessionTokenBudget: event.target.value === '' ? undefined : Math.max(0, Number(event.target.value)) })} /></label>
                <label className="form-field"><span>{t('sessionCostBudget')}</span><input dir="ltr" type="number" min="0" step="0.01" value={conversation.sessionCostBudget ?? ''} onChange={event => updateConversation({ sessionCostBudget: event.target.value === '' ? undefined : Math.max(0, Number(event.target.value)) })} /></label>
                <label className="form-field"><span>{t('budgetWarningAt')}</span><input dir="ltr" type="number" min="50" max="100" value={conversation.warningPercent} onChange={event => updateConversation({ warningPercent: Math.min(100, Math.max(50, Number(event.target.value) || 80)) })} /></label>
                <label className="check-setting form-field full"><input type="checkbox" checked={conversation.hardStop} onChange={event => updateConversation({ hardStop: event.target.checked })} />{t('budgetHardStop')}</label>
              </div></div>
            </>}
            {tab === 'voice' && <>
              <div className="settings-card"><h4>{t('voiceChatSettingsTitle')}</h4>
                <p className="muted">{androidTools ? t('voiceChatSettingsBody') : t('settingsNativeUnavailable')}</p>
              </div>
              <div className="settings-card"><h4>{t('voiceTitle')}</h4>
                <p className="muted">{t(androidTools ? 'voiceEnableHint' : 'settingsNativeUnavailable')}</p>
                {androidTools && <div className="profile-actions"><button className="secondary-button" onClick={() => changeSection('tools')}>{t('settingsDevice')}</button><button className="secondary-button" onClick={close}>{t('close')}</button></div>}
              </div>
            </>}
            {tab === 'files' && <>
              {androidTools && <DeviceToolsPanel key="files" section="files" />}
              <div className="settings-card settings-backup"><h4>{t('settingsBackupTitle')}</h4>
                <button className="secondary-button" type="button" disabled={busy} onClick={() => void exportBackup()}>{t('settingsBackupExport')}</button>
                <button className="secondary-button" type="button" disabled={busy} onClick={() => backupInput.current?.click()}>{t('settingsBackupImport')}</button>
                <label className="setting-label" htmlFor="backup-passphrase">{t('backupPassphrase')}</label>
                <input id="backup-passphrase" type="password" autoComplete="new-password" value={backupPassphrase} disabled={busy} onChange={event => { setBackupPassphrase(event.target.value); if (!event.target.value) setBackupIncludeKeys(false); }} />
                <p className="muted">{t('backupPassphraseHint')}</p>
                <label className="check-setting"><input type="checkbox" checked={backupIncludeKeys} disabled={busy || !backupPassphrase} onChange={event => setBackupIncludeKeys(event.target.checked)} />{t('backupIncludeKeys')}</label>
                {encryptedImport && <button className="secondary-button" type="button" disabled={busy || !backupPassphrase} onClick={() => void decryptImport()}>{t('backupDecryptImport')}</button>}
                <input ref={backupInput} type="file" accept="application/json,.json" hidden onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void importBackup(file); }} />
              </div>
            </>}
            {tab === 'memory' && <><div className="settings-card"><label className="check-setting"><input type="checkbox" defaultChecked={styleLearningOn()} onChange={event => setStyleLearning(event.target.checked)} />{t('styleLearning')}</label><button className="secondary-button" type="button" onClick={resetStyle}>{t('styleReset')}</button></div><div className="settings-card"><h4>{t('memoryTitle')}</h4><button className="secondary-button" type="button" onClick={() => setMemoryOpen(true)}><Brain size={17} />{t('memoryTitle')}</button></div></>}
            {tab === 'more' && <div className="settings-card settings-appearance">
                <label className="setting-label">{t('theme')}</label><select aria-label={t('theme')} value={settings.theme} onChange={event => patchSettings({ theme: event.target.value as 'system' | 'light' | 'dark' })}><option value="system">{t('themeSystem')}</option><option value="light">{t('themeLight')}</option><option value="dark">{t('themeDark')}</option></select>
                <label className="setting-label">{t('language')}</label><select aria-label={t('language')} value={settings.language} onChange={event => { const language = event.target.value; if (isSupportedLanguage(language)) { patchSettings({ language }); void i18n.changeLanguage(language); } }}>{SUPPORTED_LANGUAGES.map(code => <option key={code} value={code}>{LANGUAGE_NAMES[code]}{code !== 'en' && code !== 'fa' ? ' *' : ''}</option>)}</select><small>{t('languagePreview')}</small>
                <label className="check-setting"><input type="checkbox" checked={settings.replyInUiLanguage} onChange={event => patchSettings({ replyInUiLanguage: event.target.checked })} />{t('replyLanguage')}</label>
                {settings.language === 'fa' && <label className="check-setting"><input type="checkbox" checked={settings.usePersianDigits} onChange={event => patchSettings({ usePersianDigits: event.target.checked })} />{t('persianDigits')}</label>}
            </div>}
            {tab === 'advanced' && <div className="settings-card">
                <button className="secondary-button" type="button" onClick={() => { modelCache.clear(); setModels([]); void Promise.all([import('../chat/MarkdownBody').then(module => module.clearMarkdownCache()), safWorkspace.supported ? safWorkspace.clearCache() : Promise.resolve()]).then(() => setStatus({ kind: 'success', message: t('cacheCleared') })).catch(() => setStatus({ kind: 'error', message: t('safUnavailable') })); }}>{t('clearCache')}</button>
            </div>}
          </div>
          <footer className="settings-footer">
            {status && <div role="status" className={`settings-status status-${status.kind}`}>{status.kind === 'busy' ? <RefreshCw className="spin" size={15} /> : status.kind === 'success' ? <CheckCircle2 size={15} /> : <AlertCircle size={15} />}<span>{status.message}</span></div>}
            {(providerSection || dirty || busy) && <div className="settings-actions">
              {dirty && <span className="muted">{t('unsavedChanges')}</span>}
              {busy && operation.current && <button className="secondary-button" onClick={() => operation.current?.abort()}>{t('stop')}</button>}
              {(providerSection || dirty) && <button className="primary-button" disabled={busy || keyLoading} onClick={() => void save()}>{t('saveProvider')}</button>}
            </div>}
          </footer>
        </div>
      </div>
    </section>
    <Suspense fallback={null}>{memoryOpen && <MemoryDialog onClose={() => setMemoryOpen(false)} />}</Suspense>
  </div>;
}
