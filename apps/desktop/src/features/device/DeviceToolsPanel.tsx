import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { invoke } from '@tauri-apps/api/core';
import { getProvider } from '@forge-ai/providers';
import { useAppStore } from '../../store';
import { secretStore } from '../../services';
import { DEVICE_INTENT_SYSTEM, parseDeviceIntent } from '../../../../../packages/permissions/src/device-intent.mjs';
import { TermuxControls } from './TermuxControls';
import { OrganizerPanel } from './OrganizerPanel';
import { FileCommands } from './FileCommands';
import { safDisplay } from '../workspace/safWorkspace';

type Contact = { name: string; number: string };
type Action = { kind: 'search_contacts'; query: string; dialAfterSearch?: boolean } | { kind: 'dial' | 'direct_prepare'; contact: Contact } | { kind: 'direct_confirm'; contact: Contact; ticket: string };
type DeviceState = { enabled: boolean; directEnabled: boolean };
type DirectReview = Contact & { ticket: string };
const call = <T,>(action: string, payload: Record<string, unknown> = {}) => invoke<T>('device_tool', { action, payload });

// Model proposals enter the existing foreground exact-action review, not IPC directly.
export function DeviceToolsPanel({ section = 'device' }: { section?: 'device' | 'files' } = {}) {
  const { t } = useTranslation();
  const profile = useAppStore(state => {
    const session = state.sessions.find(item => item.id === state.activeSessionId);
    return state.settings.profiles.find(item => item.id === session?.profileId) ?? state.settings.profiles.find(item => item.id === state.settings.activeProfileId);
  });
  const model = useAppStore(state => state.sessions.find(item => item.id === state.activeSessionId)?.modelOverride);
  const language = useAppStore(state => state.settings.language);
  const [task, setTask] = useState('');
  const [proposalText, setProposalText] = useState('');
  const agent = useRef<AbortController | null>(null);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; agent.current?.abort(); };
  }, []);
  useEffect(() => () => agent.current?.abort(), [profile, model]);
  const [enabled, setEnabled] = useState(false);
  const [directEnabled, setDirectEnabled] = useState(false);
  const [query, setQuery] = useState('');
  const [number, setNumber] = useState('');
  const [contacts, setContacts] = useState<Contact[] | null>(null);
  const [limited, setLimited] = useState(false);
  const [pending, setPending] = useState<Action | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const generation = useRef(0);
  const lock = useRef(false);
  const switching = useRef(false);
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState !== 'visible') return;
      const epoch = generation.current;
      void call<DeviceState>('status').then(state => {
        if (epoch !== generation.current || switching.current) return;
        setEnabled(state.enabled); setDirectEnabled(state.enabled && state.directEnabled);
        if (!state.enabled) { setPending(null); setContacts(null); setLimited(false); }
      }).catch(() => { if (epoch === generation.current) setError('deviceUnavailable'); });
    };
    const visibility = () => {
      if (document.visibilityState !== 'visible') {
        agent.current?.abort(); generation.current++; setPending(null); setContacts(null); setLimited(false); setDirectEnabled(false);
        void call('cancelDirectCall').catch(() => undefined);
      } else refresh();
    };
    refresh();
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('focus', refresh);
    return () => { agent.current?.abort(); generation.current++; void call('cancelDirectCall').catch(() => undefined); document.removeEventListener('visibilitychange', visibility); window.removeEventListener('focus', refresh); };
  }, []);
  const toggle = async (value: boolean) => {
    if (switching.current) return;
    switching.current = true;
    const epoch = ++generation.current;
    setError(null); setPending(null); setContacts(null); setLimited(false); setDirectEnabled(false);
    if (!value) { agent.current?.abort(); setEnabled(false); setQuery(''); setNumber(''); setTask(''); setProposalText(''); }
    try {
      const state = await call<{ enabled: boolean }>('setEnabled', { enabled: value });
      if (epoch === generation.current) setEnabled(state.enabled);
    } catch { if (epoch === generation.current) setError('deviceUnavailable'); }
    finally { switching.current = false; }
  };
  const toggleDirect = async (value: boolean) => {
    if (switching.current) return;
    switching.current = true;
    const epoch = ++generation.current;
    setPending(null); setError(null);
    if (!value) setDirectEnabled(false);
    try {
      const state = await call<DeviceState>('setDirectEnabled', { enabled: value });
      if (epoch === generation.current) setDirectEnabled(state.enabled && state.directEnabled);
    } catch { if (epoch === generation.current) setError('deviceUnavailable'); }
    finally { switching.current = false; }
  };
  const propose = async () => {
    if (!profile || !task.trim() || !enabled || pending || lock.current || switching.current || document.visibilityState !== 'visible') return;
    let endpoint: URL;
    try { endpoint = new URL(profile.baseUrl); } catch { setError('deviceUnavailable'); return; }
    if (endpoint.username || endpoint.password || (endpoint.protocol !== 'https:' && !(endpoint.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(endpoint.hostname)))) { setError('safAgentInsecure'); return; }
    if (!window.confirm(t('deviceAgentConsent', { endpoint: endpoint.origin }))) return;
    const controller = new AbortController();
    agent.current = controller;
    const epoch = generation.current;
    lock.current = true; setBusy(true); setError(null); setProposalText('');
    try {
      const key = profile.secretRef ? await secretStore.get(profile.secretRef) : null;
      if (profile.secretRef && key === null) throw new Error('secretKeyInvalidated');
      controller.signal.throwIfAborted();
      if (epoch !== generation.current || document.visibilityState !== 'visible') throw new Error('deviceUnavailable');
      let raw = '';
      for await (const chunk of getProvider(profile.kind).streamChat({
        profile: { ...profile, model: model ?? profile.model, maxTokens: Math.min(profile.maxTokens, 1024) },
        apiKey: key ?? undefined, messages: [{ role: 'user', content: task.trim() }],
        systemPrompt: DEVICE_INTENT_SYSTEM + ' Use ' + language + ' for explanations.',
        signal: controller.signal, rejectRedirects: true,
      })) {
        if (chunk.type === 'text' && chunk.text) raw += chunk.text;
        if (new TextEncoder().encode(raw).length > 4096) throw new Error('DEVICE_INTENT_INVALID');
      }
      controller.signal.throwIfAborted();
      if (!mounted.current || epoch !== generation.current || document.visibilityState !== 'visible') return;
      const intent = parseDeviceIntent(raw);
      if ('final' in intent) setProposalText(intent.final);
      else if (intent.tool === 'dial') setPending({ kind: 'dial', contact: { name: '', number: intent.number } });
      else setPending({ kind: 'search_contacts', query: intent.query, dialAfterSearch: intent.tool === 'find_and_dial' });
    } catch { if (mounted.current && epoch === generation.current && !controller.signal.aborted) setError('deviceUnavailable'); }
    finally { agent.current = null; lock.current = false; if (mounted.current) setBusy(false); }
  };
  const resolve = async (allow: boolean) => {
    if (!pending || lock.current || switching.current || !enabled || document.visibilityState !== 'visible') return;
    const action = pending;
    if ((action.kind === 'direct_prepare' || action.kind === 'direct_confirm') && !directEnabled) return;
    const epoch = generation.current;
    setPending(null); setError(null);
    lock.current = true; setBusy(true);
    try {
      if (!allow) {
        if (action.kind === 'direct_prepare' || action.kind === 'direct_confirm') await call('cancelDirectCall');
        else await call('denied', { action: action.kind });
        return;
      }
      if (action.kind === 'search_contacts') {
        setContacts(null); setLimited(false);
        const result = await call<{ items: Contact[]; limited: boolean }>('searchContacts', { query: action.query });
        if (epoch === generation.current) {
          setContacts(result.items); setLimited(result.limited);
          if (action.dialAfterSearch && !result.limited && result.items.length === 1 && result.items[0]) setPending({ kind: 'dial', contact: result.items[0] });
        }
      } else if (action.kind === 'direct_prepare') {
        const result = await call<DirectReview>('prepareDirectCall', { name: action.contact.name, number: action.contact.number });
        if (epoch === generation.current && document.visibilityState === 'visible') setPending({ kind: 'direct_confirm', contact: { name: result.name, number: result.number }, ticket: result.ticket });
        else await call('cancelDirectCall');
      } else if (action.kind === 'direct_confirm') {
        await call('confirmDirectCall', { ticket: action.ticket });
      } else {
        await call('dial', { number: action.contact.number });
      }
    } catch (reason) {
      if (epoch === generation.current) setError(String(reason).includes('devicePermissionDenied') ? 'devicePermissionDenied' : 'deviceUnavailable');
    } finally { lock.current = false; setBusy(false); }
  };
  return <section className="saf-workspace-panel" aria-label={t(section === 'files' ? 'settingsFiles' : 'deviceTitle')}>
    <strong>{t(section === 'files' ? 'settingsFiles' : 'deviceTitle')}</strong>
    {section === 'device' && <p className="muted">{t('deviceLocalOnly')}</p>}
    <label><input type="checkbox" checked={enabled} onChange={event => void toggle(event.target.checked)} />{t('deviceEnabled')}</label>
    {error && <p role="alert" className="warning-note">{t(error)}</p>}
    {enabled && section === 'files' && <><OrganizerPanel /><FileCommands /></>}
    {enabled && section === 'device' && <>
      <section className="saf-workspace-panel" aria-label={t('deviceAgentTitle')}>
        <strong>{t('deviceAgentTitle')}</strong>
        <p className="muted">{t('deviceAgentHint')}</p>
        <label>{t('deviceAgentPrompt')}<textarea value={task} maxLength={1000} rows={2} disabled={busy || !!pending} onChange={event => setTask(event.target.value)} /></label>
        <div className="saf-actions">
          <button type="button" className="secondary-button" disabled={busy || !!pending || !profile || !task.trim()} onClick={() => void propose()}>{t('safAgentStart')}</button>
          {busy && agent.current && <button type="button" className="secondary-button" onClick={() => agent.current?.abort()}>{t('stop')}</button>}
        </div>
        {proposalText && <pre dir="auto" className="saf-preview">{safDisplay(proposalText)}</pre>}
      </section>
      <label><input type="checkbox" checked={directEnabled} disabled={!directEnabled && (busy || !!pending)} onChange={event => void toggleDirect(event.target.checked)} />{t('deviceDirectEnabled')}</label>
      <p className="muted">{t('deviceDirectHint')}</p>
      <label>{t('deviceContactQuery')}<input value={query} maxLength={100} disabled={busy || !!pending} onChange={event => { setQuery(event.target.value); setContacts(null); setLimited(false); }} /></label>
      <button type="button" className="secondary-button" disabled={busy || !!pending || !query.trim()} onClick={() => setPending({ kind: 'search_contacts', query: query.trim() })}>{t('deviceSearch')}</button>
      {contacts !== null && <div className="saf-list">
        {!contacts.length && <p>{t('deviceNoContacts')}</p>}
        {limited && <p>{t('deviceLimited')}</p>}
        {contacts.map((contact, index) => <div key={index} className="saf-actions">
          <button type="button" className="secondary-button" disabled={busy || !!pending} onClick={() => setPending({ kind: 'dial', contact })}><bdi dir="auto">{safDisplay(contact.name)}</bdi> <bdi dir="ltr">{contact.number}</bdi></button>
          {directEnabled && !!contact.name.trim() && contact.number.replace(/^\+/, '').length >= 7 && <button type="button" className="secondary-button" disabled={busy || !!pending} onClick={() => setPending({ kind: 'direct_prepare', contact })}>{t('deviceDirectCall')} <bdi dir="auto">{safDisplay(contact.name)}</bdi> <bdi dir="ltr">{contact.number}</bdi></button>}
        </div>)}
      </div>}
      <label>{t('deviceNumber')}<input dir="ltr" inputMode="tel" value={number} maxLength={64} disabled={busy || !!pending} onChange={event => setNumber(event.target.value)} /></label>
      <button type="button" className="secondary-button" disabled={busy || !!pending || !number.trim()} onClick={() => setPending({ kind: 'dial', contact: { name: '', number } })}>{t('deviceDial')}</button>
      {pending && <section className="warning-note" role="group" aria-label={t('deviceReview')}>
        <p>{t(pending.kind === 'search_contacts' ? 'deviceSearchReview' : pending.kind === 'direct_prepare' ? 'deviceDirectPrepareReview' : pending.kind === 'direct_confirm' ? 'deviceDirectConfirmReview' : 'deviceDialReview')}</p>
        {pending.kind === 'search_contacts' ? <pre dir="auto" className="saf-preview">{safDisplay(pending.query)}</pre> : <div className="saf-preview"><div><bdi dir="auto">{safDisplay(pending.contact.name)}</bdi></div><div dir="ltr">{safDisplay(pending.contact.number)}</div></div>}
        <div className="saf-actions">
          <button type="button" className="primary-button" onClick={() => void resolve(true)}>{t(pending.kind === 'direct_confirm' ? 'deviceDirectCall' : 'deviceAllowOnce')}</button>
          <button type="button" className="secondary-button" onClick={() => void resolve(false)}>{t('deviceDeny')}</button>
        </div>
      </section>}
      {busy && <p role="status">{t('safWorking')}</p>}
      <TermuxControls enabled={enabled && !busy && !pending} />
    </>}
  </section>;
}
