import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SafAgentPanel } from './SafAgentPanel';
import { createRemoteReadClient, parseRemoteInvitation, reviewRemoteRead, type RemoteStatus } from '../../../../../packages/permissions/src/remote-read-client.mjs';
import { parseReadAgentResponse, terminalSafe } from '../../../../../packages/permissions/src/read-agent-protocol.mjs';

type QrDetector = { detect(source: Blob): Promise<{ rawValue: string; format: string }[]> };
type QrDetectorConstructor = { new(options: { formats: string[] }): QrDetector; getSupportedFormats(): Promise<string[]> };
const qrDetector = (globalThis as typeof globalThis & { BarcodeDetector?: QrDetectorConstructor }).BarcodeDetector;

export function RemoteWorkspacePanel() {
  const { t } = useTranslation();
  const [client] = useState(() => createRemoteReadClient());
  const [invitation, setInvitation] = useState('');
  const [connection, setConnection] = useState<RemoteStatus | null>(null);
  const [path, setPath] = useState('.');
  const [query, setQuery] = useState('');
  const [first, setFirst] = useState(1);
  const [result, setResult] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [agentBusy, setAgentBusy] = useState(false);
  const active = useRef<AbortController | null>(null);
  useEffect(() => {
    const reset = () => {
      setAgentBusy(false); active.current?.abort(); client.clear(); setConnection(null); setInvitation(''); setResult(''); setPath('.'); setQuery(''); setFirst(1);
    };
    const visibility = () => { if (document.visibilityState !== 'visible') reset(); };
    document.addEventListener('visibilitychange', visibility);
    const expiry = window.setInterval(() => { if (!active.current && !client.status()) { client.clear(); setConnection(null); setAgentBusy(false); setResult(''); } }, 1000);
    return () => { window.clearInterval(expiry); document.removeEventListener('visibilitychange', visibility); active.current?.abort(); client.clear(); };
  }, [client]);
  const run = async (task: (signal: AbortSignal) => Promise<void>, disconnectOnFailure = false) => {
    if (active.current || agentBusy || document.visibilityState !== 'visible') return;
    const controller = new AbortController(); active.current = controller;
    setBusy(true); setError(null); setResult('');
    try { await task(controller.signal); }
    catch {
      if (disconnectOnFailure || !client.status()) { client.clear(); setConnection(null); }
      if (!controller.signal.aborted) setError('remoteClientFailed');
    } finally { active.current = null; setBusy(false); }
  };
  const scanQr = (file: File) => void run(async signal => {
    if (!qrDetector || file.size > 1024 * 1024 || !['image/png', 'image/jpeg'].includes(file.type) || !(await qrDetector.getSupportedFormats()).includes('qr_code')) throw new Error('REMOTE_QR_UNAVAILABLE');
    signal.throwIfAborted();
    const codes = await new qrDetector({ formats: ['qr_code'] }).detect(file);
    signal.throwIfAborted();
    if (codes.length !== 1 || codes[0].format !== 'qr_code') throw new Error('REMOTE_QR_UNAVAILABLE');
    parseRemoteInvitation(codes[0].rawValue);
    setInvitation(codes[0].rawValue); // Never pair automatically after decoding.
  });
  const pair = () => {
    let origin: string;
    try { origin = parseRemoteInvitation(invitation).origin; } catch { setError('remoteClientFailed'); return; }
    if (!window.confirm(t('remoteClientPairReview', { origin }))) return;
    const value = invitation; setInvitation('');
    void run(async signal => { const status = await client.pair(value, signal); signal.throwIfAborted(); setConnection(status); }, true);
  };
  const read = (tool: 'list_directory' | 'read_file' | 'search_file') => {
    if (!connection) return;
    try {
      const action = parseReadAgentResponse(JSON.stringify(tool === 'list_directory' ? { tool, path, max: 100 } : tool === 'read_file' ? { tool, path, start: first, count: 100 } : { tool, path, query, max: 100 }));
      if ('final' in action) return;
      const origin = connection.origin;
      void run(async signal => {
        const data = await reviewRemoteRead({ client, action, signal, approve: async reviewed => {
          signal.throwIfAborted();
          return document.visibilityState === 'visible' && window.confirm(t('remoteClientActionReview', { origin, action: terminalSafe(JSON.stringify(reviewed, null, 2), true) }));
        } });
        signal.throwIfAborted();
        if (data.approved) setResult(terminalSafe(JSON.stringify(data.result, null, 2), true));
      });
    } catch { setError('remoteClientFailed'); }
  };
  return <section className="saf-workspace-panel" aria-label={t('remoteClientTitle')}>
    <strong>{t('remoteClientTitle')}</strong>
    <p className="muted">{t('remoteClientHint')}</p>
    <p role="status">{t(connection ? 'remoteClientConnected' : 'remoteClientDisconnected')}{connection && <> — <bdi dir="ltr">{connection.origin}</bdi></>}</p>
    {!connection ? <>
      <label>{t('remoteClientInvitation')}<input dir="ltr" type="password" autoComplete="off" spellCheck={false} value={invitation} maxLength={256} disabled={busy || agentBusy} onChange={event => setInvitation(event.target.value)} /></label>
      {qrDetector && <label>{t('remoteClientQrImage')}<input type="file" accept="image/png,image/jpeg" disabled={busy || agentBusy} onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) scanQr(file); }} /></label>}
      <button type="button" className="secondary-button" disabled={busy || agentBusy || !invitation} onClick={pair}>{t('remoteClientPair')}</button>
    </> : <>
      <div className="saf-actions">
        <button type="button" className="secondary-button" disabled={busy || agentBusy} onClick={() => void run(async signal => { const status = await client.verify(signal); signal.throwIfAborted(); setConnection(status); }, true)}>{t('remoteClientVerify')}</button>
        <button type="button" className="secondary-button" disabled={busy || agentBusy} onClick={() => void run(async signal => { await client.disconnect(signal); setConnection(null); }, true)}>{t('safDisconnect')}</button>
      </div>
      <label>{t('remoteClientPath')}<input dir="ltr" value={path} maxLength={1024} disabled={busy || agentBusy} onChange={event => { setPath(event.target.value); setResult(''); }} /></label>
      <label>{t('remoteClientFirstLine')}<input dir="ltr" type="number" min={1} max={10000000} value={first} disabled={busy || agentBusy} onChange={event => setFirst(Math.min(10000000, Math.max(1, Math.trunc(Number(event.target.value) || 1))))} /></label>
      <label>{t('safFind')}<input value={query} maxLength={512} disabled={busy || agentBusy} onChange={event => setQuery(event.target.value)} /></label>
      <div className="saf-actions">
        <button type="button" className="secondary-button" disabled={busy || agentBusy || !path} onClick={() => read('list_directory')}>{t('remoteClientList')}</button>
        <button type="button" className="secondary-button" disabled={busy || agentBusy || !path || path === '.'} onClick={() => read('read_file')}>{t('remoteClientRead')}</button>
        <button type="button" className="secondary-button" disabled={busy || agentBusy || !path || path === '.' || !query} onClick={() => read('search_file')}>{t('safSearch')}</button>
      </div>
      <SafAgentPanel remote={{ origin: connection.origin, client }} disabled={busy} onBusyChange={setAgentBusy} />
    </>}
    {busy && <div className="saf-actions"><span role="status">{t('safWorking')}</span><button type="button" className="secondary-button" onClick={() => { active.current?.abort(); client.clear(); setConnection(null); setResult(''); }}>{t('stop')}</button></div>}
    {error && <p role="alert" className="warning-note">{t(error)}</p>}
    {result && connection && <pre dir="ltr" className="saf-preview">{result}</pre>}
  </section>;
}
