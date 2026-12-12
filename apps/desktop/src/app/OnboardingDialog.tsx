import { LogoA } from '../components/LogoA';
import { secretErrorKey } from '@forge-ai/storage';
import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Sparkles, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { createProfile, providerPresets, validateProfile } from '@forge-ai/config';
import { getProvider } from '@forge-ai/providers';
import type { ModelInfo, ProviderProfile } from '@forge-ai/core';
import { secretStore } from '../services';
import { enableMemoryStorage, memorySecureStorageAvailable } from '../features/memory/memoryStore';
import { useAppStore } from '../store';

const presetOrder = ['openai', 'anthropic', 'gemini', 'openrouter', 'ollama', 'custom'];

const presetKey: Record<string, string> = {
  openai: 'presetOpenAI', openrouter: 'presetOpenRouter', anthropic: 'presetAnthropic',
  gemini: 'presetGemini', ollama: 'presetOllama', custom: 'presetCustom',
};

export function OnboardingDialog() {
  const { t } = useTranslation();
  const settings = useAppStore(state => state.settings);
  const setOpen = useAppStore(state => state.setOnboardingOpen);
  const setDemoActive = useAppStore(state => state.setDemoActive);
  const activeProfile = settings.profiles.find(item => item.id === settings.activeProfileId) ?? settings.profiles[0]!;
  const initialPreset = providerPresets.find(item => item.kind === activeProfile.kind && item.baseUrl === activeProfile.baseUrl)?.id ?? 'custom';
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [presetId, setPresetId] = useState(initialPreset);
  const [profile, setProfile] = useState<ProviderProfile>(() => ({ ...activeProfile, customHeaders: { ...activeProfile.customHeaders } }));
  const [apiKey, setApiKey] = useState('');
  const [memoryOptIn, setMemoryOptIn] = useState(Boolean(settings.memoryEnabled && memorySecureStorageAvailable()));
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [modelQuery, setModelQuery] = useState('');
  const [selectedModel, setSelectedModel] = useState(activeProfile.model);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const operation = useRef<AbortController | null>(null);
  const preset = providerPresets.find(item => item.id === presetId) ?? providerPresets[5]!;
  const orderedPresets = [...providerPresets].sort((a, b) => presetOrder.indexOf(a.id) - presetOrder.indexOf(b.id));
  const presetLabel = (id: string) => t(presetKey[id] ?? 'presetCustom');

  useEffect(() => () => operation.current?.abort(), []);

  const choosePreset = (id: string) => {
    const next = providerPresets.find(item => item.id === id) ?? providerPresets[5]!;
    const fresh = createProfile(next.id);
    setPresetId(next.id);
    setProfile(current => ({ ...fresh, id: current.id }));
    setSelectedModel(fresh.model);
    setApiKey('');
    setModels([]);
    setStatus('');
  };

  const fetchModels = async () => {
    if (busy) return;
    const controller = new AbortController();
    operation.current = controller;
    setBusy(true);
    setStatus('');
    try {
      const key = apiKey.trim() || (profile.secretRef ? await secretStore.get(profile.secretRef) : null) || undefined;
      const validated = validateProfile({ ...profile, model: selectedModel.trim() || profile.model });
      const items = await getProvider(validated.kind).listModels(validated, key, controller.signal);
      if (!controller.signal.aborted) {
        setModels(items);
        if (items.length && !items.some(item => item.id === selectedModel)) setSelectedModel(items[0]!.id);
        setStatus(t('modelsFound', { count: items.length }));
      }
    } catch {
      if (!controller.signal.aborted) setStatus(t('setupModelFetchFailed'));
    } finally {
      if (!controller.signal.aborted) { setBusy(false); operation.current = null; }
    }
  };

  const finish = async () => {
    if (busy) return;
    try {
      const model = selectedModel.trim();
      if (!model) { setStatus(t('invalidProfileFields')); return; }
      if (preset.requiresApiKey && !apiKey.trim() && !profile.secretRef) { setStep(2); setStatus(t('apiKeyRequired')); return; }
      const next = validateProfile({ ...profile, name: presetLabel(presetId), model });
      if (memoryOptIn) {
        await enableMemoryStorage();
        useAppStore.getState().patchSettings({ memoryEnabled: true });
      } else if (settings.memoryEnabled) useAppStore.getState().patchSettings({ memoryEnabled: false });
      if (apiKey.trim()) {
        next.secretRef = `provider:${next.id}`;
        await secretStore.set(next.secretRef, apiKey.trim());
      }
      const state = useAppStore.getState();
      state.upsertProfile(next);
      state.setActiveProfile(next.id);
      setOpen(false);
    } catch (error) {
      const key = error instanceof Error && error.message === 'INVALID_URL' ? 'invalidBaseUrl' : error instanceof Error && error.message === 'memorySecureStorageUnavailable' ? 'memorySecureStorageUnavailable' : 'saveKeyFailed';
      setStatus(t(secretErrorKey(error, key)));
    }
  };

  const openDemo = () => {
    setDemoActive(true);
    setOpen(false);
  };

  return (
    <div className="modal-backdrop onboarding-backdrop">
      <section className="onboarding-modal onboarding-steps" role="dialog" aria-modal="true" aria-labelledby="onboarding-title">
        <button className="icon-button onboarding-close" type="button" onClick={() => setOpen(false)} aria-label={t('close')}><X size={18} /></button>
        <div className="onboarding-mark"><LogoA size={29} /></div>
        <p className="onboarding-progress">{t('setupProgress', { step })}</p>
        <div className="onboarding-step-dots" aria-hidden="true"><i className={step >= 1 ? 'active' : ''} /><i className={step >= 2 ? 'active' : ''} /><i className={step >= 3 ? 'active' : ''} /></div>
        {step === 1 && <>
          <h1 id="onboarding-title">{t('setupStepProvider')}</h1>
          <p>{t('firstRunBody')}</p>
          <label className="form-field onboarding-field"><span>{t('selectPreset')}</span><select data-testid="onboarding-provider" value={presetId} onChange={event => choosePreset(event.target.value)}>{orderedPresets.map(item => <option key={item.id} value={item.id}>{presetLabel(item.id)}</option>)}</select></label>
          {presetId === 'custom' && <label className="form-field onboarding-field"><span>{t('setupCustomUrl')}</span><input data-testid="onboarding-custom-url" dir="ltr" value={profile.baseUrl} onChange={event => setProfile(current => ({ ...current, baseUrl: event.target.value }))} /></label>}
          <button className="primary-button onboarding-primary" type="button" data-testid="onboarding-next" onClick={() => { try { validateProfile(profile); setStatus(''); setStep(2); } catch { setStatus(t('invalidBaseUrl')); } }}>{t('setupNext')} <ChevronRight size={16} /></button>
        </>}
        {step === 2 && <>
          <h1 id="onboarding-title">{t('setupStepKey')}</h1>
          <p>{t('setupKeyHint')}</p>
          <label className="form-field onboarding-field"><span>{t('apiKey')}</span><input data-testid="onboarding-api-key" dir="ltr" type="password" autoComplete="new-password" value={apiKey} onChange={event => setApiKey(event.target.value)} placeholder={profile.secretRef ? '••••••••' : t('optional')} /></label>
          <p className="muted onboarding-help">{preset.requiresApiKey ? t('apiKeyRequired') : t('setupKeyHint')}</p>
          <div className="onboarding-navigation"><button className="secondary-button" type="button" onClick={() => { setStatus(''); setStep(1); }}><ChevronLeft size={16} />{t('setupBack')}</button><button className="primary-button" type="button" data-testid="onboarding-next" disabled={preset.requiresApiKey && !apiKey.trim() && !profile.secretRef} onClick={() => { setStatus(''); setStep(3); }}>{t('setupNext')} <ChevronRight size={16} /></button></div>
        </>}
        {step === 3 && <>
          <h1 id="onboarding-title">{t('setupStepModel')}</h1>
          <p>{t('selectModel')}</p>
          <label className="form-field onboarding-field"><span>{t('modelName')}</span><input data-testid="onboarding-model" dir="ltr" value={selectedModel} onChange={event => setSelectedModel(event.target.value)} /></label>
          <button className="secondary-button onboarding-fetch" type="button" data-testid="onboarding-fetch-models" disabled={busy} onClick={() => void fetchModels()}>{busy ? t('fetchingModels') : t('fetchModels')}</button>
          {models.length > 0 && <><label className="form-field onboarding-field"><span>{t('searchModels')}</span><input value={modelQuery} onChange={event => setModelQuery(event.target.value)} /></label><label className="form-field onboarding-field"><span>{t('chooseModel')}</span><select data-testid="onboarding-model-picker" dir="ltr" value={models.some(item => item.id === selectedModel) ? selectedModel : ''} onChange={event => setSelectedModel(event.target.value)}><option value="">{t('chooseModel')}</option>{models.filter(item => `${item.id} ${item.name}`.toLowerCase().includes(modelQuery.toLowerCase())).map(item => <option key={item.id} value={item.id}>{item.name} · {item.id}</option>)}</select></label></>}
          {memorySecureStorageAvailable() ? <label className="check-setting onboarding-memory-optin"><input type="checkbox" checked={memoryOptIn} onChange={event => setMemoryOptIn(event.target.checked)} />{t('setupMemoryOptIn')}</label> : <p className="muted onboarding-help">{t('setupMemoryNote')}</p>}
          <div className="onboarding-navigation"><button className="secondary-button" type="button" onClick={() => { setStatus(''); setStep(2); }}><ChevronLeft size={16} />{t('setupBack')}</button><button className="primary-button" type="button" data-testid="onboarding-finish" disabled={!selectedModel.trim() || busy} onClick={() => void finish()}>{t('setupFinish')}</button></div>
        </>}
        {status && <p className="onboarding-status" role="status">{status}</p>}
        <button className="onboarding-demo" type="button" data-testid="onboarding-demo" onClick={openDemo}><Sparkles size={15} /><span>{t('setupDemo')}</span><small>{t('setupDemoHint')}</small></button>
      </section>
    </div>
  );
}
