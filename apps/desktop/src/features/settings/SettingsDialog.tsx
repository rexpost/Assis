import { useEffect, useMemo, useState } from 'react';
import { Plus, ShieldCheck, X, Trash2, CheckCircle2, AlertCircle, RefreshCw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { createProfile, providerPresets, validateProfile } from '@forge-ai/config';
import { getProvider, safeProviderErrorDetail } from '@forge-ai/providers';
import { ProviderError, type ProviderProfile } from '@forge-ai/core';
import { secretStore } from '../../services';
import { useAppStore } from '../../store';
import { capabilities } from '../../capabilities';

export function SettingsDialog() {
  const { t, i18n } = useTranslation();
  const settings = useAppStore((state) => state.settings);
  const patchSettings = useAppStore((state) => state.patchSettings);
  const upsertProfile = useAppStore((state) => state.upsertProfile);
  const removeProfile = useAppStore((state) => state.removeProfile);
  const setOpen = useAppStore((state) => state.setSettingsOpen);
  const [selectedId, setSelectedId] = useState(settings.activeProfileId);
  const [draft, setDraft] = useState<ProviderProfile>(settings.profiles.find((item) => item.id === settings.activeProfileId)!);
  const [apiKey, setApiKey] = useState('');
  const [headersText, setHeadersText] = useState('{}');
  const [models, setModels] = useState<{ id: string; name: string }[]>([]);
  const [status, setStatus] = useState<{ kind: 'success' | 'error' | 'busy'; message: string } | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [showKey, setShowKey] = useState(false);

  const selectedProfile = useMemo(() => settings.profiles.find((item) => item.id === selectedId), [settings.profiles, selectedId]);

  useEffect(() => {
    if (!selectedProfile) return;
    setDraft({ ...selectedProfile });
    setHeadersText(JSON.stringify(selectedProfile.customHeaders, null, 2));
    setApiKey('');
    setModels([]);
    setStatus(null);
    setIsNew(false);
    void secretStore.get(selectedProfile.secretRef ?? `provider:${selectedProfile.id}`).then((key) => {
      if (key) setStatus({ kind: 'success', message: secretStore.persistent ? t('apiKeyStored') : t('apiKeyMemoryOnly') });
    });
  }, [selectedId, selectedProfile, t]);

  const presetLabel = (presetId: string) => ({
    openai: t('presetOpenAI'), openrouter: t('presetOpenRouter'), anthropic: t('presetAnthropic'),
    gemini: t('presetGemini'), ollama: t('presetOllama'), custom: t('presetCustom'),
  }[presetId] ?? presetId);

  const updateDraft = <K extends keyof ProviderProfile,>(key: K, value: ProviderProfile[K]) => {
    setDraft((current) => ({ ...current, [key]: value }));
  };

  const choosePreset = (presetId: string) => {
    const preset = providerPresets.find((item) => item.id === presetId);
    if (!preset) return;
    setDraft((current) => ({ ...current, name: presetLabel(preset.id), kind: preset.kind, baseUrl: preset.baseUrl, model: preset.model }));
    setModels([]);
    setStatus(null);
  };

  const getKey = async () => apiKey.trim() || (draft.secretRef ? await secretStore.get(draft.secretRef) : await secretStore.get(`provider:${draft.id}`)) || undefined;

  const testConnection = async () => {
    setStatus({ kind: 'busy', message: t('connectionTesting') });
    try {
      const key = await getKey();
      await getProvider(draft.kind).testConnection(draft, key);
      setStatus({ kind: 'success', message: t('connectionOk') });
    } catch (error) {
      setStatus({ kind: 'error', message: providerErrorMessage(error) });
    }
  };

  const fetchModels = async () => {
    setStatus({ kind: 'busy', message: t('fetchingModels') });
    try {
      const key = await getKey();
      const items = await getProvider(draft.kind).listModels(draft, key);
      setModels(items);
      setStatus({ kind: 'success', message: `${items.length} · ${t('fetchModels')}` });
    } catch (error) {
      setStatus({ kind: 'error', message: providerErrorMessage(error) });
    }
  };

  const save = async () => {
    let parsedHeaders: unknown;
    try { parsedHeaders = JSON.parse(headersText) as unknown; }
    catch { setStatus({ kind: 'error', message: t('invalidHeaders') }); return; }
    if (!parsedHeaders || typeof parsedHeaders !== 'object' || Array.isArray(parsedHeaders) || Object.values(parsedHeaders).some((value) => typeof value !== 'string')) {
      setStatus({ kind: 'error', message: t('invalidHeaders') });
      return;
    }
    let profile: ProviderProfile;
    try {
      profile = validateProfile({ ...draft, customHeaders: parsedHeaders as Record<string, string>, secretRef: `provider:${draft.id}` });
    } catch (error) {
      setStatus({ kind: 'error', message: error instanceof Error && error.message === 'SENSITIVE_HEADER' ? t('sensitiveHeaderNotAllowed') : t('invalidBaseUrl') });
      return;
    }
    if (apiKey.trim()) {
      try { await secretStore.set(profile.secretRef!, apiKey.trim()); }
      catch { setStatus({ kind: 'error', message: t('saveKeyFailed') }); return; }
    }
    upsertProfile(profile);
    setSelectedId(profile.id);
    setStatus({ kind: 'success', message: apiKey.trim() ? (secretStore.persistent ? t('apiKeyStored') : t('apiKeyMemoryOnly')) : t('profileSaved') });
    setApiKey('');
    setIsNew(false);
  };

  const addProfile = () => {
    const profile = { ...createProfile('custom'), name: t('presetCustom') };
    setDraft(profile);
    setSelectedId(profile.id);
    setApiKey('');
    setHeadersText('{}');
    setModels([]);
    setStatus(null);
    setIsNew(true);
  };

  const deleteProfile = async () => {
    if (settings.profiles.length <= 1) return;
    const ref = selectedProfile?.secretRef ?? `provider:${selectedId}`;
    await secretStore.delete(ref).catch(() => undefined);
    removeProfile(selectedId);
    const next = settings.profiles.find((item) => item.id !== selectedId && item.id !== settings.activeProfileId) ?? settings.profiles.find((item) => item.id !== selectedId);
    if (next) setSelectedId(next.id);
  };

  const providerErrorMessage = (error: unknown) => {
    const detail = safeProviderErrorDetail(error);
    if (!(error instanceof ProviderError)) return detail ? `${t('connectionFailed')} — ${detail}` : t('connectionFailed');
    const keys: Record<string, string> = { network: 'errorNetwork', timeout: 'errorTimeout', unauthorized: 'errorUnauthorized', rate_limit: 'errorRateLimit', invalid_request: 'errorInvalidRequest', http_error: 'errorHttp', malformed_response: 'errorMalformed', unsupported: 'errorUnsupported' };
    const summary = t(keys[error.code] ?? 'connectionFailed');
    return detail ? `${summary} — ${detail}` : summary;
  };

  const providerTypeLabel = (kind: ProviderProfile['kind']) => ({
    'openai-compatible': t('providerOpenAI'), anthropic: t('providerAnthropic'), gemini: t('providerGemini'), ollama: t('providerOllama'),
  })[kind];

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setOpen(false); }}>
      <section className="settings-modal" role="dialog" aria-modal="true" aria-label={t('settings')}>
        <header className="modal-header">
          <div><h2>{t('settings')}</h2><p>{t('networkHint')}</p></div>
          <button className="icon-button" onClick={() => setOpen(false)} aria-label={t('close')}><X size={19} /></button>
        </header>
        <div className="settings-grid">
          <aside className="settings-nav">
            <div className="settings-nav-label">{t('profiles')}</div>
            {settings.profiles.map((profile) => (
              <button key={profile.id} className={`profile-nav-item ${selectedId === profile.id ? 'selected' : ''}`} onClick={() => setSelectedId(profile.id)}>
                <span className="provider-dot" />
                <span className="profile-nav-copy"><strong>{profile.name}</strong><small>{profile.model}</small></span>
              </button>
            ))}
            {isNew && <button className="profile-nav-item selected"><Plus size={16} />{t('newProvider')}</button>}
            <button className="add-profile-button" onClick={addProfile}><Plus size={15} />{t('addProvider')}</button>
            <div className="settings-nav-label settings-nav-spaced">{t('appearance')}</div>
            <label className="setting-label">{t('theme')}</label>
            <select aria-label={t('theme')} value={settings.theme} onChange={(event) => patchSettings({ theme: event.target.value as 'system' | 'light' | 'dark' })}>
              <option value="system">{t('themeSystem')}</option><option value="light">{t('themeLight')}</option><option value="dark">{t('themeDark')}</option>
            </select>
            <label className="setting-label">{t('language')}</label>
            <select aria-label={t('language')} value={settings.language} onChange={(event) => { const language = event.target.value as 'en' | 'fa'; patchSettings({ language }); void i18n.changeLanguage(language); }}>
              <option value="en">{t('english')}</option><option value="fa">{t('persian')}</option>
            </select>
            <label className="check-setting"><input type="checkbox" checked={settings.replyInUiLanguage} onChange={(event) => patchSettings({ replyInUiLanguage: event.target.checked })} />{t('replyLanguage')}</label>
            {settings.language === 'fa' && <label className="check-setting"><input type="checkbox" checked={settings.usePersianDigits} onChange={(event) => patchSettings({ usePersianDigits: event.target.checked })} />{t('persianDigits')}</label>}
          </aside>

          <div className="settings-content">
            <div className="settings-section-heading"><div><h3>{isNew ? t('newProvider') : t('providerSettings')}</h3><p>{capabilities.isAndroid ? t('androidApiKeyHint') : t('apiKeyHint')}</p></div><ShieldCheck size={21} /></div>
            <div className="form-grid">
              <label className="form-field full"><span>{t('selectPreset')}</span><select value={providerPresets.find((preset) => preset.kind === draft.kind && preset.baseUrl === draft.baseUrl)?.id ?? 'custom'} onChange={(event) => choosePreset(event.target.value)}>{providerPresets.map((preset) => <option key={preset.id} value={preset.id}>{presetLabel(preset.id)}</option>)}</select></label>
              <label className="form-field"><span>{t('profileName')}</span><input value={draft.name} onChange={(event) => updateDraft('name', event.target.value)} /></label>
              <label className="form-field"><span>{t('providerType')}</span><input value={providerTypeLabel(draft.kind)} readOnly /></label>
              <label className="form-field full"><span>{t('baseUrl')}</span><input dir="ltr" value={draft.baseUrl} onChange={(event) => updateDraft('baseUrl', event.target.value)} placeholder="https://api.example.com/v1" /></label>
              <label className="form-field full"><span>{t('apiKey')}</span><div className="secret-input"><input dir="ltr" type={showKey ? 'text' : 'password'} value={apiKey} onChange={(event) => setApiKey(event.target.value)} placeholder={t('optional')} autoComplete="off" /><button type="button" onClick={() => setShowKey(!showKey)}>{showKey ? t('hide') : t('show')}</button></div></label>
              <label className="form-field"><span>{t('modelName')}</span><input dir="ltr" value={draft.model} onChange={(event) => updateDraft('model', event.target.value)} list="model-options" /><datalist id="model-options">{models.map((model) => <option key={model.id} value={model.id}>{model.name}</option>)}</datalist></label>
              <label className="form-field"><span>{t('maxTokens')}</span><input type="number" min="1" max="200000" value={draft.maxTokens} onChange={(event) => updateDraft('maxTokens', Number(event.target.value))} /></label>
              <label className="form-field"><span>{t('temperature')} · {draft.temperature.toFixed(1)}</span><input type="range" min="0" max="2" step="0.1" value={draft.temperature} onChange={(event) => updateDraft('temperature', Number(event.target.value))} /></label>
              <label className="form-field"><span>{t('timeout')}</span><input type="number" min="1" max="600" value={Math.round(draft.timeoutMs / 1000)} onChange={(event) => updateDraft('timeoutMs', Number(event.target.value) * 1000)} /></label>
              <label className="form-field"><span>{t('reasoning')}</span><select disabled={draft.kind === 'anthropic' || draft.kind === 'gemini'} value={draft.reasoningEffort ?? 'medium'} onChange={(event) => updateDraft('reasoningEffort', event.target.value as ProviderProfile['reasoningEffort'])}><option value="low">{t('low')}</option><option value="medium">{t('medium')}</option><option value="high">{t('high')}</option></select></label>
              <label className="form-field full"><span>{t('customHeaders')}</span><textarea dir="ltr" rows={3} value={headersText} onChange={(event) => setHeadersText(event.target.value)} spellCheck={false} /></label>
            </div>
            {status && <div className={`settings-status status-${status.kind}`}>{status.kind === 'busy' ? <RefreshCw size={15} className="spin" /> : status.kind === 'success' ? <CheckCircle2 size={15} /> : <AlertCircle size={15} />}<span>{status.message}</span></div>}
            <div className="settings-actions">
              {!isNew && settings.profiles.length > 1 && <button className="danger-ghost" onClick={() => void deleteProfile()}><Trash2 size={15} />{t('deleteProfile')}</button>}
              <div className="action-spacer" />
              <button className="secondary-button" onClick={() => void fetchModels()}>{t('fetchModels')}</button>
              <button className="secondary-button" onClick={() => void testConnection()}>{t('testConnection')}</button>
              <button className="primary-button" onClick={() => void save()}>{t('saveProvider')}</button>
            </div>
            {capabilities.isAndroid ? <p className="warning-note">{t('androidKeyStorageWarning')}</p> : !secretStore.persistent && <p className="warning-note">{t('keyStorageWarning')}</p>}
            {draft.baseUrl.startsWith('http://') && !/(localhost|127\.0\.0\.1|\[::1\])/.test(draft.baseUrl) && <p className="warning-note">{t('insecureHttpWarning')}</p>}
          </div>
        </div>
      </section>
    </div>
  );
}
