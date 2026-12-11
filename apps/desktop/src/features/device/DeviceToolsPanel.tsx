import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { invoke } from '@tauri-apps/api/core';
import { TermuxControls } from './TermuxControls';
import { OrganizerPanel } from './OrganizerPanel';
import { safDisplay } from '../workspace/safWorkspace';

type Contact = { name: string; number: string };
type Action = { kind: 'search_contacts'; query: string } | { kind: 'dial' | 'direct_prepare'; contact: Contact } | { kind: 'direct_confirm'; contact: Contact; ticket: string };
type DeviceState = { enabled: boolean; directEnabled: boolean };
type DirectReview = Contact & { ticket: string };
const call = <T,>(action: string, payload: Record<string, unknown> = {}) => invoke<T>('device_tool', { action, payload });

// A separate foreground user interface, never populated or invoked by model output.
export function DeviceToolsPanel() {
  const { t } = useTranslation();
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
        generation.current++; setPending(null); setContacts(null); setLimited(false); setDirectEnabled(false);
        void call('cancelDirectCall').catch(() => undefined);
      } else refresh();
    };
    refresh();
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('focus', refresh);
    return () => { generation.current++; void call('cancelDirectCall').catch(() => undefined); document.removeEventListener('visibilitychange', visibility); window.removeEventListener('focus', refresh); };
  }, []);
  const toggle = async (value: boolean) => {
    if (switching.current) return;
    switching.current = true;
    const epoch = ++generation.current;
    setError(null); setPending(null); setContacts(null); setLimited(false); setDirectEnabled(false);
    if (!value) { setEnabled(false); setQuery(''); setNumber(''); }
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
        if (epoch === generation.current) { setContacts(result.items); setLimited(result.limited); }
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
  return <section className="saf-workspace-panel" aria-label={t('deviceTitle')}>
    <strong>{t('deviceTitle')}</strong>
    <p className="muted">{t('deviceLocalOnly')}</p>
    <label><input type="checkbox" checked={enabled} onChange={event => void toggle(event.target.checked)} />{t('deviceEnabled')}</label>
    {error && <p role="alert" className="warning-note">{t(error)}</p>}
    {enabled && <>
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
      {!busy && !pending && <OrganizerPanel />}
    </>}
  </section>;
}
