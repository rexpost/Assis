import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RefreshCw, Star, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { ModelInfo, ProviderProfile } from '@forge-ai/core';
import { useAppStore } from '../../store';
import { providerErrorKey } from '../settings/profileErrors';
import { modelCache } from './modelCache';
import { fetchSavedModels } from './modelService';

export function ModelPicker({ profile, sessionId, currentModel, onClose }: { profile: ProviderProfile; sessionId: string; currentModel: string; onClose: () => void }) {
  const { t } = useTranslation();
  const dialogRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const previous = document.activeElement;
    dialogRef.current?.focus();
    return () => { if (previous instanceof HTMLElement && previous.isConnected) previous.focus(); };
  }, []);
  const [models, setModels] = useState<ModelInfo[]>(() => modelCache.get(profile) ?? []);
  const [query, setQuery] = useState('');
  const [manual, setManual] = useState(currentModel);
  const [scope, setScope] = useState<'chat' | 'profile'>('chat');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const controller = useRef<AbortController | null>(null);
  const prefs = useAppStore(state => state.settings.modelPreferences?.[profile.id]);
  const favorites = useMemo(() => prefs?.favorites ?? [], [prefs]);
  const recents = useMemo(() => prefs?.recents ?? [], [prefs]);
  const fetchModels = useCallback(async (refresh: boolean) => {
    if (controller.current) return;
    const request = new AbortController(); controller.current = request; setBusy(true); setStatus('');
    try { const items = await fetchSavedModels(profile, refresh, request.signal); if (!request.signal.aborted) { setModels(items); setStatus(t('modelsFound', { count: items.length })); } }
    catch (error) { if (!request.signal.aborted) setStatus(t(providerErrorKey(error, true))); }
    finally { if (controller.current === request) { controller.current = null; setBusy(false); } }
  }, [profile, t]);
  useEffect(() => {
    // Opening the picker is an explicit discovery action. No generation request is sent.
    // Schedule after StrictMode's setup/cleanup cycle so it does not duplicate the request.
    const timer = window.setTimeout(() => { void fetchModels(false); }, 0);
    return () => { window.clearTimeout(timer); controller.current?.abort(); controller.current = null; };
  }, [fetchModels]);
  const setPrefs = (next: { favorites: string[]; recents: string[] }) => {
    const state = useAppStore.getState();
    const modelPreferences = { ...state.settings.modelPreferences, [profile.id]: next };
    const valid = new Set(state.settings.profiles.map(item => item.id));
    for (const id of Object.keys(modelPreferences)) if (!valid.has(id)) delete modelPreferences[id];
    state.patchSettings({ modelPreferences });
  };
  const choose = (model: string) => {
    const id = model.trim();
    if (!id || id.length > 512 || id.split('').some(ch => ch.charCodeAt(0) < 32)) { setStatus(t('invalidProfileFields')); return; }
    const state = useAppStore.getState();
    const session = state.sessions.find(item => item.id === sessionId);
    const saved = state.settings.profiles.find(item => item.id === profile.id);
    if (!session || !saved || session.profileId !== saved.id || session.messages.some(message => message.status === 'streaming')) { onClose(); return; }
    if (scope === 'profile') {
      state.upsertProfile({ ...saved, model: id });
      state.updateSession(sessionId, item => ({ ...item, modelOverride: undefined }));
    } else state.updateSession(sessionId, item => ({ ...item, modelOverride: id }));
    setPrefs({ favorites, recents: [id, ...recents.filter(value => value !== id)].slice(0, 20) });
    onClose();
  };
  const rows = useMemo(() => {
    const known = new Map(models.map(model => [model.id, model]));
    for (const id of [...favorites, ...recents]) if (!known.has(id)) known.set(id, { id, name: id });
    const q = query.trim().toLowerCase();
    return [...known.values()].filter(item => `${item.id} ${item.name}`.toLowerCase().includes(q)).sort((a, b) => Number(favorites.includes(b.id)) - Number(favorites.includes(a.id)) || Number(recents.includes(b.id)) - Number(recents.includes(a.id)) || a.name.localeCompare(b.name));
  }, [models, query, favorites, recents]);
  return <div className="modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <section ref={dialogRef} tabIndex={-1} className="model-picker" role="dialog" aria-modal="true" aria-label={t('selectModel')} onKeyDown={event => { if (event.key === 'Escape') onClose(); }}>
      <header className="modal-header"><div><h2>{t('selectModel')}</h2><p>{profile.name}</p></div><button className="icon-button" onClick={onClose} aria-label={t('close')}><X size={20} /></button></header>
      <div className="model-picker-controls">
        <label className="form-field"><span>{t('modelScope')}</span><select value={scope} onChange={event => setScope(event.target.value as 'chat' | 'profile')}><option value="chat">{t('modelThisChat')}</option><option value="profile">{t('modelForProfile')}</option></select></label>
        <div className="profile-actions"><button className="primary-button" disabled={busy} onClick={() => void fetchModels(false)}>{t('fetchModels')}</button><button className="secondary-button" disabled={busy} onClick={() => void fetchModels(true)}><RefreshCw size={15} />{t('refreshModels')}</button>{busy && <button className="secondary-button" onClick={() => controller.current?.abort()}>{t('stop')}</button>}</div>
        <label className="form-field"><span>{t('searchModels')}</span><input value={query} onChange={event => setQuery(event.target.value)} /></label>
        <div role="status" className="muted">{busy ? t('fetchingModels') : status}</div>
      </div>
      <div className="model-list" aria-label={t('fetchModels')}>
        {rows.map(model => <div key={model.id} className="model-option-row">
          <button className="model-option" onClick={() => choose(model.id)}><strong dir="ltr">{model.name}</strong><small dir="ltr">{model.id}</small><span>{model.contextLength ? t('modelContext', { count: model.contextLength }) : t('modelContextUnknown')} · {t(model.supportsVision === true ? 'visionYes' : model.supportsVision === false ? 'visionNo' : 'visionUnknown')} · {t(model.supportsTools === true ? 'toolsYes' : model.supportsTools === false ? 'toolsNo' : 'toolsUnknown')}</span>{model.id === currentModel && <span>{t('activeModel')}</span>}{recents.includes(model.id) && <span>{t('recentModel')}</span>}</button>
          <button className="icon-button" aria-label={t(favorites.includes(model.id) ? 'unfavoriteModel' : 'favoriteModel', { model: model.id })} aria-pressed={favorites.includes(model.id)} onClick={() => setPrefs({ recents, favorites: favorites.includes(model.id) ? favorites.filter(id => id !== model.id) : [...favorites, model.id].slice(-50) })}><Star size={18} fill={favorites.includes(model.id) ? 'currentColor' : 'none'} /></button>
        </div>)}
        {!rows.length && <p className="muted">{t('noResults')}</p>}
      </div>
      <div className="model-picker-controls"><label className="form-field"><span>{t('manualModelName')}</span><input dir="ltr" value={manual} onChange={event => setManual(event.target.value)} /></label><button className="primary-button" disabled={!manual.trim()} onClick={() => choose(manual)}>{t('selectModel')}</button></div>
    </section>
  </div>;
}
