import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { getProvider } from '@forge-ai/providers';
import { runSingleFileEditAgent, type CopyEditSession, type CopyPreview } from '../../../../../packages/permissions/src/single-file-edit.mjs';
import { terminalSafe } from '../../../../../packages/permissions/src/read-agent-protocol.mjs';
import { useAppStore } from '../../store';
import { secretStore } from '../../services';
import { safDisplay, safErrorKey, safWorkspace, type CopyDestination, type RecoverySnapshot } from './safWorkspace';

type Review = { label: string; detail: string };
export function SafEditPanel({ token, path, disabled, onBusyChange, onOriginalSaved, desktop = false }: { token: string; path: string; disabled: boolean; onBusyChange: (busy: boolean) => void; onOriginalSaved: () => void; desktop?: boolean }) {
  const { t } = useTranslation();
  const profile = useAppStore(state => {
    const session = state.sessions.find(item => item.id === state.activeSessionId);
    return state.settings.profiles.find(item => item.id === session?.profileId) ?? state.settings.profiles.find(item => item.id === state.settings.activeProfileId);
  });
  const model = useAppStore(state => state.sessions.find(item => item.id === state.activeSessionId)?.modelOverride);
  const language = useAppStore(state => state.settings.language);
  const [prompt, setPrompt] = useState('');
  const [answer, setAnswer] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [review, setReview] = useState<Review | null>(null);
  const [preview, setPreview] = useState<CopyPreview | null>(null);
  const [destination, setDestination] = useState<CopyDestination | null>(null);
  const [saved, setSaved] = useState<{ name: string; original: boolean } | null>(null);
  const [recovery, setRecovery] = useState<RecoverySnapshot | null>(null);
  const [busy, setBusy] = useState(false);
  const [undoAvailable, setUndoAvailable] = useState(false);
  const [destinationWarning, setDestinationWarning] = useState(false);
  const active = useRef<AbortController | null>(null);
  const session = useRef<CopyEditSession | null>(null);
  const mounted = useRef(false);
  const lock = useRef(false);
  const selecting = useRef(false);
  const authorizing = useRef(false);
  const hasDestination = useRef(false);
  const pending = useRef<((allowed: boolean) => void) | null>(null);
  const visible = () => mounted.current && document.visibilityState === 'visible' && document.hasFocus();
  const forgetDestination = () => {
    hasDestination.current = false;
    if (mounted.current) setDestination(null);
    void safWorkspace.cancelCopy().catch(() => undefined);
  };
  useEffect(() => {
    mounted.current = true;
    const hidden = () => {
      if (!authorizing.current) active.current?.abort();
      if (!selecting.current && hasDestination.current) forgetDestination();
    };
    const visibility = () => { if (document.visibilityState !== 'visible') hidden(); };
    window.addEventListener('blur', hidden);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      mounted.current = false;
      active.current?.abort();
      pending.current?.(false);
      session.current = null;
      if (selecting.current || hasDestination.current) forgetDestination();
      if (lock.current) onBusyChange(false);
      window.removeEventListener('blur', hidden);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, []);
  useEffect(() => () => active.current?.abort(), [profile, model]);
  const run = async (task: () => Promise<void>) => {
    if (disabled || lock.current || !visible()) return;
    lock.current = true; setBusy(true); onBusyChange(true); setError(null);
    try { await task(); }
    catch (reason) {
      const key = safErrorKey(reason);
      if (mounted.current) setError(key === 'safCancelled' ? 'safCopyCancelled' : key === 'safFileLimit' ? 'safCopyLimit' : key);
    }
    finally { lock.current = false; if (mounted.current) { setBusy(false); onBusyChange(false); } }
  };
  const approve = (signal: AbortSignal, label: string, value: unknown): Promise<boolean> => {
    if (signal.aborted || !visible() || pending.current) return Promise.resolve(false);
    return new Promise(resolve => {
      const finish = (allowed: boolean) => {
        signal.removeEventListener('abort', cancel);
        pending.current = null;
        if (mounted.current) setReview(null);
        resolve(allowed && !signal.aborted && visible());
      };
      const cancel = () => finish(false);
      pending.current = finish;
      signal.addEventListener('abort', cancel, { once: true });
      setReview({ label, detail: terminalSafe(JSON.stringify(value, null, 2) ?? '', true) });
      if (signal.aborted) cancel();
    });
  };
  const start = () => {
    if (disabled || lock.current || !visible() || !profile || !prompt.trim() || destination) return;
    let endpoint: URL;
    try { endpoint = new URL(profile.baseUrl); }
    catch { setError('safAgentFailed'); return; }
    if (endpoint.username || endpoint.password || (endpoint.protocol !== 'https:' && !(endpoint.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(endpoint.hostname)))) { setError('safAgentInsecure'); return; }
    if (!window.confirm(t('safAgentConsent', { endpoint: endpoint.origin }))) return;
    void run(async () => {
      const controller = new AbortController(); active.current = controller;
      session.current = null; setPreview(null); setUndoAvailable(false); setSaved(null); setAnswer('');
      try {
        // The native biometric prompt may temporarily move focus. Do not send
        // anything to a provider until the app has regained foreground focus.
        authorizing.current = true;
        let apiKey: string | null;
        try { apiKey = profile.secretRef ? await secretStore.get(profile.secretRef) : null; }
        finally { authorizing.current = false; }
        if (!visible()) controller.abort();
        if (profile.secretRef && apiKey === null) throw new Error('secretKeyInvalidated');
        controller.signal.throwIfAborted();
        const provider = getProvider(profile.kind);
        const result = await runSingleFileEditAgent({
          token, path, signal: controller.signal,
          prompt: `Selected file path (untrusted data): ${JSON.stringify(path)}\nUser task:\n${prompt}`,
          load: file => safWorkspace.editSnapshot(token, file),
          audit: safWorkspace.audit,
          approve: action => approve(controller.signal, action.tool === 'stage_edit' ? t('cliEditAction') : t('safCopyReadReview', { endpoint: endpoint.origin }), action),
          reviewHunk: hunk => approve(controller.signal, t('cliEditHunk'), hunk),
          request: async request => {
            if (!visible()) controller.abort();
            controller.signal.throwIfAborted();
            let text = '', bytes = 0;
            for await (const chunk of provider.streamChat({ ...request, profile: { ...profile, model: model ?? profile.model }, apiKey: apiKey ?? undefined, rejectRedirects: true, systemPrompt: `${request.systemPrompt} Only the one selected file is available. Use ${language} for the final natural-language answer.` })) {
              if (chunk.type === 'text' && chunk.text) {
                bytes += new TextEncoder().encode(chunk.text).byteLength;
                if (bytes > 32768) throw new Error('AGENT_RESPONSE_LIMIT');
                text += chunk.text;
              }
            }
            return text;
          },
        });
        controller.signal.throwIfAborted();
        if (mounted.current) { session.current = result; setPreview(result.preview()); setUndoAvailable(result.canUndo()); setAnswer(result.answer); }
      } catch (reason) {
        const message = reason instanceof Error ? reason.message : String(reason);
        if (mounted.current) setError(controller.signal.aborted ? 'safAgentStopped' : message === 'AGENT_ACTION_DENIED' ? 'safAgentDenied' : message === 'STALE_CONTENT' ? 'safCopyChanged' : (message.includes('safFileLimit') || message === 'FILE_LIMIT') ? 'safCopyLimit' : 'safAgentFailed');
      } finally { active.current = null; }
    });
  };
  const undo = () => {
    if (!session.current || destination || !window.confirm(t('cliEditUndo'))) return;
    void run(async () => {
      const result = session.current;
      if (!result) return;
      const value = await result.undo();
      if (mounted.current) { setPreview(value); setUndoAvailable(result.canUndo()); }
    });
  };
  const chooseDestination = (overwriteOriginal = false) => {
    if (!preview || destination || (overwriteOriginal && !window.confirm(t(desktop ? 'desktopOriginalHint' : 'safOriginalHint')))) return;
    const value = preview;
    void run(async () => {
      selecting.current = true; setDestinationWarning(!overwriteOriginal);
      try {
        const target = await safWorkspace.chooseCopyDestination(token, value.path, value.beforeHash, value.afterHash, value.text, overwriteOriginal);
        if (!mounted.current || target.hash !== value.afterHash || Boolean(target.original) !== overwriteOriginal) { forgetDestination(); return; }
        hasDestination.current = true; setDestination(target);
      } finally { selecting.current = false; }
    });
  };
  const save = () => {
    if (!destination || !preview || destination.hash !== preview.afterHash) return;
    const target = destination;
    void run(async () => {
      try {
        const result = await safWorkspace.commitCopy(target.ticket);
        if (result.hash !== target.hash || Boolean(result.original) !== Boolean(target.original)) throw new Error('safCopyChanged');
        if (mounted.current) { setSaved({ name: result.name, original: Boolean(result.original) }); setRecovery(null); setDestinationWarning(false); setPreview(null); setUndoAvailable(false); session.current = null; if (result.original) onOriginalSaved(); }
      } catch (reason) {
        if (target.original && safErrorKey(reason) === 'safUnavailable') throw new Error('safRecoveryFailed');
        throw reason;
      } finally { hasDestination.current = false; if (mounted.current) setDestination(null); }
    });
  };
  const loadRecovery = () => void run(async () => { setRecovery(await safWorkspace.recoverySnapshot(token, path)); });
  const restore = () => {
    if (!recovery?.available || !recovery.currentHash || recovery.currentHash === recovery.hash || preview || destination) return;
    if (!window.confirm(t('safRecoveryRestore'))) return;
    session.current = null; setUndoAvailable(false); setSaved(null);
    setPreview({ path, beforeHash: recovery.currentHash, afterHash: recovery.hash, text: recovery.text, bytes: new TextEncoder().encode(recovery.text).byteLength });
  };
  const discard = () => {
    if (!recovery?.available || !window.confirm(t('safRecoveryDiscard'))) return;
    void run(async () => { await safWorkspace.discardRecovery(token, path, recovery.hash); setRecovery(null); });
  };
  return <section className="saf-workspace-panel" aria-label={t(desktop ? 'desktopEditorTitle' : 'safCopyTitle')}>
    {!desktop && <><strong>{t('safCopyTitle')}</strong><p className="muted">{t('safCopyIntro')}</p></>}
    <bdi dir="ltr">{safDisplay(path)}</bdi>
    <label>{t('safAgentPrompt')}<textarea value={prompt} maxLength={8192} rows={3} disabled={busy || !!destination} onChange={event => setPrompt(event.target.value)} /></label>
    <div className="saf-actions">
      <button type="button" className="secondary-button" disabled={disabled || busy || !profile || !prompt.trim() || !!destination || !!preview} onClick={start}>{t('safCopyStart')}</button>
      {busy && active.current && <button type="button" className="secondary-button" onClick={() => active.current?.abort()}>{t('stop')}</button>}
    </div>
    {review && <section className="warning-note" role="group" aria-label={t('deviceReview')}>
      <p>{review.label}</p><pre dir="ltr" className="saf-preview">{review.detail}</pre>
      <div className="saf-actions"><button type="button" className="primary-button" onClick={() => pending.current?.(true)}>{t('deviceAllowOnce')}</button><button type="button" className="secondary-button" onClick={() => pending.current?.(false)}>{t('deviceDeny')}</button></div>
    </section>}
    {busy && <p role="status">{t('safWorking')}</p>}
    {error && <p role="alert" className="warning-note">{t(error)}</p>}
    {answer && <pre dir="auto" className="saf-preview">{terminalSafe(answer, true)}</pre>}
    {preview && <section className="saf-workspace-panel" aria-label={t('safCopyPreview')}>
      <strong>{t('safCopyPreview')}</strong>
      <p>{t('organizerSize', { bytes: preview.bytes })}</p>
      <pre dir="ltr" className="saf-preview">{JSON.stringify({ beforeHash: preview.beforeHash, afterHash: preview.afterHash }, null, 2)}</pre>
      <pre dir="ltr" className="saf-preview">{terminalSafe(JSON.stringify(preview.text), true)}</pre>
      <p className="muted">{t(desktop ? 'desktopOriginalHint' : 'safCopyDestinationHint')}</p>
      <div className="saf-actions">
        <button type="button" className="secondary-button" disabled={disabled || busy || !!destination || !undoAvailable} onClick={undo}>{t('safCopyUndo')}</button>
        {!desktop && <button type="button" className="secondary-button" disabled={disabled || busy || !!destination} onClick={() => chooseDestination()}>{t('safCopyChoose')}</button>}
        <button type="button" className="secondary-button" disabled={disabled || busy || !!destination} onClick={() => chooseDestination(true)}>{t(desktop ? 'safOriginalCommit' : 'safOriginalChoose')}</button>
        <button type="button" className="secondary-button" disabled={disabled || busy || !!destination} onClick={() => { session.current = null; setPreview(null); setUndoAvailable(false); }}>{t('safCopyDiscard')}</button>
      </div>
    </section>}
    {destination && <section className="warning-note" role="group" aria-label={t(destination.original ? 'safOriginalCommit' : 'safCopyCommit')}>
      <p>{t(destination.original ? desktop ? 'desktopOriginalHint' : 'safOriginalHint' : 'safCopyCommitHint')}</p>
      <pre dir="ltr" className="saf-preview">{terminalSafe(JSON.stringify({ location: destination.location, name: destination.name, hash: destination.hash }, null, 2), true)}</pre>
      <div className="saf-actions"><button type="button" className="primary-button" disabled={disabled || busy} onClick={save}>{t(destination.original ? 'safOriginalCommit' : 'safCopyCommit')}</button><button type="button" className="secondary-button" disabled={busy} onClick={forgetDestination}>{t('deviceDeny')}</button></div>
    </section>}
    {destinationWarning && <p className="muted">{t('safCopyIncomplete')}</p>}
    {saved && <p role="status">{t(saved.original ? 'safOriginalSaved' : 'safCopySaved')} <bdi dir="ltr">{safDisplay(saved.name)}</bdi></p>}
    <button type="button" className="secondary-button" disabled={disabled || busy || !!destination} onClick={loadRecovery}>{t('safRecoveryLoad')}</button>
    {recovery?.available === false && <p>{t('safRecoveryNone')}</p>}
    {recovery?.available && <section className="warning-note">
      <strong>{t('safRecoveryLoad')}</strong>
      <pre dir="ltr" className="saf-preview">{terminalSafe(recovery.text, true)}</pre>
      {recovery.currentHash === null && <textarea dir="ltr" rows={6} readOnly aria-label={t('safRecoveryLoad')} value={recovery.text} onFocus={event => event.currentTarget.select()} />}
      {recovery.currentHash === null && <p>{t('safRecoveryManual')}</p>}
      <div className="saf-actions">
        <button type="button" className="secondary-button" disabled={disabled || busy || !!destination || !!preview || !recovery.currentHash || recovery.hash === recovery.currentHash} onClick={restore}>{t('safRecoveryRestore')}</button>
        <button type="button" className="secondary-button" disabled={disabled || busy || !!destination || !!preview} onClick={discard}>{t('safRecoveryDiscard')}</button>
      </div>
    </section>}
  </section>;
}
