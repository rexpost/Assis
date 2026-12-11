import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { invoke } from '@tauri-apps/api/core';
import { safDisplay } from '../workspace/safWorkspace';

type HistoryState = 'pending' | 'complete' | 'undo_pending' | 'undone' | 'acknowledged';
type HistoryRow = { source: string; destination: string; state: HistoryState; size: number; hash: string; time: number };
type OrganizerState = { name: string | null; history: HistoryRow[]; canUndo: boolean; recovery: boolean };
type Plan = { ticket: string; root: string; source: string; destination: string; kind: 'rename' | 'move'; size: number; hash: string; undo: boolean };
type Listing = { items: { name: string; folder: boolean }[]; truncated: boolean };
const call = <T,>(action: string, payload: Record<string, unknown> = {}) => invoke<T>('device_tool', { action, payload });
const errors = ['organizerUnsupported', 'organizerPermissionLost', 'organizerInvalidPath', 'organizerCollision', 'organizerChanged', 'organizerFileLimit', 'organizerRecovery', 'organizerNoUndo', 'organizerReviewExpired', 'safDirectoryLimit', 'safCancelled', 'deviceUnavailable'] as const;
const statuses: Record<HistoryState, string> = { pending: 'organizerHistoryPending', complete: 'organizerHistoryComplete', undo_pending: 'organizerHistoryPending', undone: 'organizerHistoryUndone', acknowledged: 'organizerHistoryAcknowledged' };
const empty: OrganizerState = { name: null, history: [], canUndo: false, recovery: false };
const pathJoin = (parent: string, name: string) => parent === '.' ? name : `${parent}/${name}`;

/** Manual organizer. Model output never becomes a path, review, or IPC request. */
export function OrganizerPanel() {
  const { t } = useTranslation();
  const [state, setState] = useState<OrganizerState>(empty);
  const [source, setSource] = useState('');
  const [destination, setDestination] = useState('');
  const [path, setPath] = useState('.');
  const [listing, setListing] = useState<Listing | null>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [recoveryReview, setRecoveryReview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(false);
  const generation = useRef(0);
  const lock = useRef(false);
  const visible = (epoch: number) => mounted.current && epoch === generation.current && document.visibilityState === 'visible';
  const cancelPlan = () => {
    generation.current++;
    setPlan(null); setRecoveryReview(false);
    void call('organizerCancel').catch(() => undefined);
  };
  const run = async <T,>(action: string, payload: Record<string, unknown>, accept: (result: T) => void, refreshOnFailure = false) => {
    if (lock.current || document.visibilityState !== 'visible') return;
    lock.current = true; setBusy(true); setError(null);
    const epoch = generation.current;
    try {
      const result = await call<T>(action, payload);
      if (visible(epoch)) accept(result);
      else if (action === 'organizerPrepare') void call('organizerCancel').catch(() => undefined);
    } catch (reason) {
      if (visible(epoch)) {
        setError(errors.find(key => String(reason).includes(key)) ?? 'organizerUnavailable');
        if (refreshOnFailure) {
          try { const current = await call<OrganizerState>('organizerStatus'); if (visible(epoch)) setState(current); }
          catch { /* User can refresh without repeating the mutation. */ }
        }
      }
    } finally { lock.current = false; if (mounted.current) setBusy(false); }
  };
  useEffect(() => {
    mounted.current = true;
    const refresh = () => { if (!lock.current) void run<OrganizerState>('organizerStatus', {}, setState); };
    const blur = () => { cancelPlan(); setListing(null); };
    const visibility = () => { if (document.visibilityState !== 'visible') blur(); else refresh(); };
    refresh();
    window.addEventListener('focus', refresh);
    window.addEventListener('blur', blur);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      mounted.current = false; generation.current++;
      void call('organizerCancel').catch(() => undefined);
      window.removeEventListener('focus', refresh); window.removeEventListener('blur', blur);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, []);
  const reset = (next: OrganizerState) => { setState(next); setSource(''); setDestination(''); setPath('.'); setListing(null); setPlan(null); setRecoveryReview(false); };
  const review = (undo: boolean, sort = false) => {
    setListing(null);
    void run<Plan>('organizerPrepare', { source, destination, undo, sort }, setPlan);
  };
  const apply = () => {
    if (!plan) return;
    const ticket = plan.ticket;
    setPlan(null);
    void run<OrganizerState>('organizerApply', { ticket }, reset, true);
  };
  const blocked = busy || !!plan || recoveryReview;
  return <section className="saf-workspace-panel" aria-label={t('organizerTitle')}>
    <strong>{t('organizerTitle')}</strong>
    <p className="muted">{t('organizerHint')}</p>
    <div className="saf-actions">
      <button type="button" className="secondary-button" disabled={blocked} onClick={() => void run<OrganizerState>('organizerChoose', {}, reset)}>{t('organizerChoose')}</button>
      <button type="button" className="secondary-button" disabled={blocked} onClick={() => void run<OrganizerState>('organizerStatus', {}, setState)}>{t('organizerRefresh')}</button>
      <button type="button" className="secondary-button" disabled={blocked} onClick={() => void run('organizerClear', {}, () => reset(empty))}>{t('safDisconnect')}</button>
    </div>
    {state.name !== null && <>
      <p><bdi dir="auto">{safDisplay(state.name)}</bdi></p>
      <label>{t('organizerDirectory')}<input dir="ltr" value={path} maxLength={1024} disabled={blocked} onChange={event => { setPath(event.target.value); setListing(null); }} /></label>
      <div className="saf-actions">
        <button type="button" className="secondary-button" disabled={blocked || !path.trim()} onClick={() => void run<Listing>('organizerList', { path }, setListing)}>{t('organizerList')}</button>
        <button type="button" className="secondary-button" disabled={blocked || path === '.'} onClick={() => { setPath(path.split('/').slice(0, -1).join('/') || '.'); setListing(null); }}>{t('safParent')}</button>
      </div>
      {listing && <div className="saf-list">
        {listing.truncated && <p>{t('safListTruncated')}</p>}
        {listing.items.map(item => <button key={item.name} type="button" className="secondary-button" disabled={blocked} onClick={() => { const selected = pathJoin(path, item.name); if (item.folder) { setPath(selected); setListing(null); } else setSource(selected); }}><span>{t(item.folder ? 'safFolder' : 'safFile')}</span> <bdi dir="auto">{safDisplay(item.name)}</bdi></button>)}
      </div>}
      <label>{t('organizerSource')}<input dir="ltr" maxLength={1024} value={source} disabled={blocked || state.recovery} onChange={event => setSource(event.target.value)} /></label>
      <label>{t('organizerDestination')}<input dir="ltr" maxLength={1024} value={destination} disabled={blocked || state.recovery} onChange={event => setDestination(event.target.value)} /></label>
      <p className="muted">{t('organizerSortHint')}</p>
      <div className="saf-actions">
        <button type="button" className="secondary-button" disabled={blocked || state.recovery || !source.trim() || !destination.trim()} onClick={() => review(false)}>{t('organizerDryRun')}</button>
        <button type="button" className="secondary-button" disabled={blocked || state.recovery || !source.trim()} onClick={() => review(false, true)}>{t('organizerSort')}</button>
        <button type="button" className="secondary-button" disabled={blocked || !state.canUndo} onClick={() => review(true)}>{t('organizerUndo')}</button>
      </div>
      {plan && <section className="warning-note" role="group" aria-label={t('deviceReview')}>
        <p>{t('organizerRisk')}</p>
        <strong>{t(plan.undo ? 'organizerUndo' : plan.kind === 'rename' ? 'rename' : 'organizerMove')}</strong>
        <div><bdi dir="auto">{safDisplay(plan.root)}</bdi></div>
        <div>{t('organizerSource')} <bdi dir="ltr">{safDisplay(plan.source)}</bdi></div>
        <div>{t('organizerDestination')} <bdi dir="ltr">{safDisplay(plan.destination)}</bdi></div>
        <pre className="saf-preview" dir="ltr">{plan.hash}{'\n'}{t('organizerSize', { bytes: plan.size })}</pre>
        <div className="saf-actions"><button type="button" className="primary-button" disabled={busy} onClick={apply}>{t('deviceAllowOnce')}</button><button type="button" className="secondary-button" onClick={cancelPlan}>{t('deviceDeny')}</button></div>
      </section>}
      {state.recovery && <section className="warning-note">
        <p>{t('organizerRecovery')}</p>
        {!recoveryReview && <button type="button" className="secondary-button" disabled={busy} onClick={() => setRecoveryReview(true)}>{t('organizerAcknowledge')}</button>}
        {recoveryReview && <><p>{t('organizerRecoveryReview')}</p><div className="saf-actions"><button type="button" className="primary-button" disabled={busy} onClick={() => { setRecoveryReview(false); void run<OrganizerState>('organizerAcknowledge', {}, setState); }}>{t('deviceAllowOnce')}</button><button type="button" className="secondary-button" onClick={() => setRecoveryReview(false)}>{t('deviceDeny')}</button></div></>}
      </section>}
      {!!state.history.length && <div className="saf-list"><strong>{t('organizerHistory')}</strong>{[...state.history].reverse().map((entry, index) => <div key={`${entry.time}:${index}`} className="saf-preview">
        <div>{entry.state === 'undo_pending' ? `${t('organizerUndo')} · ${t(statuses[entry.state])}` : t(statuses[entry.state])}</div><div dir="ltr"><bdi>{safDisplay(entry.source)}</bdi> → <bdi>{safDisplay(entry.destination)}</bdi></div>
        <div dir="ltr" style={{ overflowWrap: 'anywhere' }}>{entry.hash}</div><div>{t('organizerSize', { bytes: entry.size })}</div>
        <div dir="ltr">{new Date(entry.time).toLocaleString()}</div>
      </div>)}</div>}
    </>}
    {busy && <p role="status">{t('safWorking')}</p>}
    {error && <p role="alert" className="warning-note">{t(error)}</p>}
  </section>;
}
