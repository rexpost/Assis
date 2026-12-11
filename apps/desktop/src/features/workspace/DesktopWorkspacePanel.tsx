import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SafEditPanel } from './SafEditPanel';
import { safDisplay, safErrorKey, safWorkspace, type FolderState } from './safWorkspace';

export function DesktopWorkspacePanel() {
  const { t } = useTranslation();
  const [selected, setSelected] = useState<FolderState | null>(null);
  const [busy, setBusy] = useState(false);
  const [agentBusy, setAgentBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(false);
  const lock = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; void safWorkspace.clear().catch(() => undefined); };
  }, []);
  const select = async () => {
    if (lock.current || agentBusy) return;
    if (!window.confirm(t('desktopEditIntro'))) return;
    lock.current = true; setBusy(true); setError(null); setSelected(null);
    try {
      const file = await safWorkspace.choose();
      if (!mounted.current) { await safWorkspace.clear(); return; }
      if (!file.name || !file.token || !file.location) throw new Error('safUnavailable');
      setSelected(file);
    } catch (reason) {
      await safWorkspace.clear().catch(() => undefined);
      if (mounted.current) setError(safErrorKey(reason));
    } finally { lock.current = false; if (mounted.current) setBusy(false); }
  };
  const disconnect = async () => {
    if (lock.current || agentBusy) return;
    lock.current = true; setBusy(true); setError(null);
    try { await safWorkspace.clear(); if (mounted.current) setSelected(null); }
    catch (reason) { if (mounted.current) setError(safErrorKey(reason)); }
    finally { lock.current = false; if (mounted.current) setBusy(false); }
  };
  return <section className="saf-workspace-panel" aria-label={t('desktopEditorTitle')}>
    <strong>{t('desktopEditorTitle')}</strong>
    <p className="muted">{t('desktopEditIntro')}</p>
    <div className="saf-actions">
      <button type="button" className="secondary-button" disabled={busy || agentBusy} onClick={() => void select()}>{t('desktopFileSelect')}</button>
      {selected && <button type="button" className="secondary-button" disabled={busy || agentBusy} onClick={() => void disconnect()}>{t('safDisconnect')}</button>}
    </div>
    {busy && <p role="status">{t('safWorking')}</p>}
    {error && <p role="alert" className="warning-note">{t(error)}</p>}
    {selected?.token && selected.name && <>
      <p dir="ltr" className="saf-path">{safDisplay(selected.location ?? selected.name)}</p>
      <SafEditPanel key={selected.token} desktop token={selected.token} path={selected.name} disabled={busy} onBusyChange={setAgentBusy} onOriginalSaved={() => undefined} />
    </>}
  </section>;
}
