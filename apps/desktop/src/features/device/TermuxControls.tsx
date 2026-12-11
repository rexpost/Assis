import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { invoke } from '@tauri-apps/api/core';

const commands = { pwd: 'pwd', git: 'git --version', node: 'node --version', npm: 'npm --version', python: 'python --version' } as const;
type Command = keyof typeof commands;
type Status = { available: boolean; granted: boolean };
const call = <T,>(action: string, payload: Record<string, unknown> = {}) => invoke<T>('device_tool', { action, payload });

/** Manual, foreground Termux diagnostics. The model cannot invoke this component. */
export function TermuxControls({ enabled }: { enabled: boolean }) {
  const { t } = useTranslation();
  const [status, setStatus] = useState<Status | null>(null);
  const [command, setCommand] = useState<Command>('pwd');
  const [review, setReview] = useState<Command | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const epoch = useRef(0);
  const lock = useRef(false);
  useEffect(() => {
    const refresh = () => {
      if (!enabled || document.visibilityState !== 'visible') return;
      const current = ++epoch.current;
      setReview(null);
      void call<Status>('termuxStatus').then(value => {
        if (epoch.current === current) setStatus(value);
      }).catch(() => { if (epoch.current === current) setMessage('deviceUnavailable'); });
    };
    const visibility = () => {
      if (document.visibilityState === 'visible') refresh();
      else { epoch.current++; setReview(null); }
    };
    setReview(null); setMessage(null);
    if (enabled) refresh(); else setStatus(null);
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('focus', refresh);
    return () => { epoch.current++; document.removeEventListener('visibilitychange', visibility); window.removeEventListener('focus', refresh); };
  }, [enabled]);
  const request = async () => {
    if (!enabled || !status?.available || lock.current || document.visibilityState !== 'visible') return;
    lock.current = true; setBusy(true); setMessage(null);
    const current = epoch.current;
    try {
      const value = await call<Status>('termuxRequestPermission');
      if (epoch.current === current) { setStatus(value); if (!value.granted) setMessage('devicePermissionDenied'); }
    } catch { if (epoch.current === current) setMessage('deviceUnavailable'); }
    finally { lock.current = false; setBusy(false); }
  };
  const resolve = async (allow: boolean) => {
    if (!enabled || !review || lock.current || !status?.granted || document.visibilityState !== 'visible') return;
    const selected = review;
    setReview(null); setMessage(null); lock.current = true; setBusy(true);
    const current = epoch.current;
    try {
      if (!allow) await call('denied', { action: 'termux_run' });
      else {
        await call('termuxRun', { commandId: selected });
        if (epoch.current === current) setMessage('termuxDispatched');
      }
    } catch { if (epoch.current === current) setMessage('deviceUnavailable'); }
    finally { lock.current = false; setBusy(false); }
  };
  if (!enabled) return null;
  return <section className="saf-workspace-panel" aria-label={t('termuxTitle')}>
    <strong>{t('termuxTitle')}</strong>
    <p className="muted">{t('termuxHint')}</p>
    <p>{t(status === null ? 'safWorking' : !status.available ? 'termuxMissing' : status.granted ? 'termuxReady' : 'termuxNeedsPermission')}</p>
    {status?.available && <>
      <p>{t('termuxSetup')}</p>
      <code dir="ltr">~/.termux/termux.properties</code>
      <pre dir="ltr" className="saf-preview">allow-external-apps=true</pre>
      {!status.granted && <button type="button" className="secondary-button" disabled={busy} onClick={() => void request()}>{t('termuxGrant')}</button>}
      {status.granted && <>
        <label>{t('termuxCommand')}<select dir="ltr" value={command} disabled={busy || !!review} onChange={event => { if (Object.hasOwn(commands, event.target.value)) setCommand(event.target.value as Command); }}>
          {Object.entries(commands).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select></label>
        <button type="button" className="secondary-button" disabled={busy || !!review} onClick={() => setReview(command)}>{t('deviceReview')}</button>
      </>}
      {review && <section className="warning-note" role="group" aria-label={t('deviceReview')}>
        <p>{t('termuxReview')}</p>
        <pre dir="ltr" className="saf-preview">{commands[review]}</pre>
        <div className="saf-actions"><button type="button" className="primary-button" onClick={() => void resolve(true)}>{t('deviceAllowOnce')}</button><button type="button" className="secondary-button" onClick={() => void resolve(false)}>{t('deviceDeny')}</button></div>
      </section>}
    </>}
    {message && <p role="status">{t(message)}</p>}
  </section>;
}
