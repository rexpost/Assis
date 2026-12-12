import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { invoke } from '@tauri-apps/api/core';
import { CheckCircle2, Circle } from 'lucide-react';
import { capabilities } from '../../capabilities';

export type PermissionState = { allFiles: boolean; microphone: boolean; contacts: boolean; phone: boolean; sms: boolean; notifications: boolean };
const call = <T,>(action: string) => invoke<T>('device_tool', { action, payload: {} });
const rows = [['allFiles', 'permFiles'], ['microphone', 'permMic'], ['contacts', 'permContacts'], ['phone', 'permPhone'], ['sms', 'permSms'], ['notifications', 'permNotif']] as const;

/** Every permission the assistant needs, granted from this one place. Files use the single "all files" switch. */
export function PermissionsPanel() {
  const { t } = useTranslation();
  const [state, setState] = useState<PermissionState | null>(null);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const refresh = useCallback(() => { void call<PermissionState>('permissionsStatus').then(setState).catch(() => undefined); }, []);
  useEffect(() => {
    refresh();
    const visible = () => { if (document.visibilityState === 'visible') refresh(); };
    document.addEventListener('visibilitychange', visible); window.addEventListener('focus', refresh);
    return () => { document.removeEventListener('visibilitychange', visible); window.removeEventListener('focus', refresh); };
  }, [refresh]);
  if (!capabilities.isAndroid || !capabilities.isTauri) return <p className="settings-card muted">{t('settingsNativeUnavailable')}</p>;
  const grantAll = async () => {
    if (lock.current) return;
    lock.current = true; setBusy(true);
    try {
      let next = await call<PermissionState>('permissionsRequest'); setState(next);
      if (!next.allFiles) next = await call<PermissionState>('allFilesRequest');
      setState(next);
    } catch { /* Status refreshes on return. */ }
    finally { lock.current = false; setBusy(false); }
  };
  const missing = state ? rows.some(([key]) => !state[key]) : true;
  return <section className="settings-card permissions-panel" aria-label={t('permTitle')}>
    <h4>{t('permTitle')}</h4>
    <p className="muted">{t('permIntro')}</p>
    <ul className="permission-list">{rows.map(([key, label]) => <li key={key} className={state?.[key] ? 'permission-ok' : 'permission-missing'}>
      {state?.[key] ? <CheckCircle2 size={17} /> : <Circle size={17} />}<div><strong>{t(`${label}Title`)}</strong><small>{t(label)}</small></div>
      <span>{state?.[key] ? t('permGranted') : t('permMissing')}</span></li>)}</ul>
    {missing && <button type="button" className="primary-button" disabled={busy} onClick={() => void grantAll()}>{t('permGrantAll')}</button>}
    {state && !state.allFiles && <p className="muted">{t('permFilesHint')}</p>}
  </section>;
}
