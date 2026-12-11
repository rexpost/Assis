import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SafAgentPanel } from './SafAgentPanel';
import { SafEditPanel } from './SafEditPanel';
import { safDisplay, safErrorKey, safWorkspace, type FolderState, type SafListing, type SafMatch } from './safWorkspace';

const pageSize = 100;
const joinPath = (parent: string, name: string) => parent === '.' ? name : `${parent}/${name}`;
export function SafWorkspacePanel() {
  const { t } = useTranslation();
  const [selected, setSelected] = useState<FolderState>({ name: null, token: null });
  const [folder, setFolder] = useState('.');
  const [listing, setListing] = useState<SafListing | null>(null);
  const [file, setFile] = useState<string | null>(null);
  const [lines, setLines] = useState<string[]>([]);
  const [first, setFirst] = useState(1);
  const [needle, setNeedle] = useState('');
  const [matches, setMatches] = useState<SafMatch[] | null>(null);
  const [busy, setBusy] = useState(true);
  const [agentBusy, setAgentBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lock = useRef(true);
  const generation = useRef(0);
  const viewVersion = useRef(0);
  useEffect(() => {
    const request = ++generation.current;
    void safWorkspace.status().then(result => {
      if (request === generation.current) setSelected(result);
    }).catch(reason => {
      if (request === generation.current) setError(safErrorKey(reason));
    }).finally(() => {
      if (request === generation.current) { lock.current = false; setBusy(false); }
    });
    return () => { generation.current++; };
  }, []);
  const run = async (task: () => Promise<void>) => {
    if (lock.current || agentBusy) return;
    lock.current = true; setBusy(true); setError(null);
    try { await task(); }
    catch (reason) {
      const key = safErrorKey(reason);
      setError(key);
      if (key === 'safPermissionLost') { setSelected({ name: null, token: null }); setListing(null); setFile(null); setLines([]); setMatches(null); }
    } finally { lock.current = false; setBusy(false); }
  };
  const reset = () => { viewVersion.current++; setFolder('.'); setListing(null); setFile(null); setLines([]); setMatches(null); setNeedle(''); setFirst(1); };
  const openFolder = (path: string) => run(async () => {
    viewVersion.current++;
    setListing(null); setFile(null); setLines([]); setMatches(null);
    if (!selected.token) throw new Error('safPermissionLost');
    const result = await safWorkspace.list(selected.token, path);
    setFolder(path); setListing(result);
  });
  const readPage = (path: string, start: number) => run(async () => {
    viewVersion.current++;
    setFile(path); setLines([]); setMatches(null); setFirst(start);
    if (!selected.token) throw new Error('safPermissionLost');
    const result = await safWorkspace.read(selected.token, path, start, pageSize);
    if (!result.lines) throw new Error('safUnavailable');
    setFile(path); setFirst(start); setLines(result.lines);
  });
  return <section className="saf-workspace-panel" aria-label={t('safTitle')}>
    <strong>{t('safTitle')}</strong>
    <p className="muted">{t('safLocalOnly')}</p>
    <div className="saf-actions">
      <button type="button" className="secondary-button" disabled={busy || agentBusy} onClick={() => void run(async () => { try { const result = await safWorkspace.choose(); reset(); setSelected(result); } catch (reason) { if (safErrorKey(reason) !== 'safCancelled') { reset(); setSelected({ name: null, token: null }); } throw reason; } })}>{t('safChoose')}</button>
      <button type="button" className="secondary-button" disabled={busy || agentBusy} onClick={() => void run(async () => { reset(); setSelected({ name: null, token: null }); await safWorkspace.clear(); })}>{t('safDisconnect')}</button>
    </div>
    {busy && <p role="status">{t('safWorking')}</p>}
    {error && <p role="alert" className="warning-note">{t(error)}</p>}
    {selected.name !== null && selected.token !== null && <>
      <p><bdi dir="auto">{safDisplay(selected.name)}</bdi></p>
      <div className="saf-actions">
        <button type="button" className="secondary-button" disabled={busy || agentBusy} onClick={() => void openFolder('.')}>{t('safListRoot')}</button>
        {folder !== '.' && <button type="button" className="secondary-button" disabled={busy || agentBusy} onClick={() => void openFolder(folder.includes('/') ? folder.slice(0, folder.lastIndexOf('/')) : '.')}>{t('safParent')}</button>}
      </div>
      <p dir="ltr" className="saf-path">{folder}</p>
      {listing && <>
        {listing.truncated && <p className="warning-note">{t('safListTruncated')}</p>}
        <div className="saf-list">{listing.items.map(item => <button key={item.name} type="button" disabled={busy || agentBusy} className="secondary-button" onClick={() => { const path = joinPath(folder, item.name); if (item.folder) void openFolder(path); else void readPage(path, 1); }}><span>{t(item.folder ? 'safFolder' : 'safFile')}</span><bdi dir="ltr">{safDisplay(item.name)}</bdi></button>)}</div>
      </>}
      {file && <>
        <p dir="ltr" className="saf-path">{file}</p>
        <div className="saf-actions">
          <button type="button" className="secondary-button" disabled={busy || agentBusy || first === 1} onClick={() => void readPage(file, first - pageSize)}>{t('safPrevious')}</button>
          <button type="button" className="secondary-button" disabled={busy || agentBusy || lines.length < pageSize || first + pageSize > 262144} onClick={() => void readPage(file, first + pageSize)}>{t('safNext')}</button>
        </div>
        <pre dir="ltr" className="saf-preview">{lines.map((line, index) => `${first + index}: ${safDisplay(line)}`).join('\n')}</pre>
        <label>{t('safFind')}<input value={needle} disabled={busy || agentBusy} maxLength={256} onChange={event => { setNeedle(event.target.value); setMatches(null); }} /></label>
        <button type="button" className="secondary-button" disabled={busy || agentBusy || !needle} onClick={() => void run(async () => { setMatches(null); if (!selected.token) throw new Error('safPermissionLost'); setMatches((await safWorkspace.search(selected.token, file, needle)).matches); })}>{t('safSearch')}</button>
        {matches !== null && <><p>{t('safMatchCount', { count: matches.length })}</p><pre dir="ltr" className="saf-preview">{matches.map(match => `${match.line}: ${safDisplay(match.text)}`).join('\n')}</pre></>}
      </>}
      {file && <SafEditPanel key={`${selected.token}:${file}`} token={selected.token} path={file} disabled={busy || agentBusy} onBusyChange={setAgentBusy} onOriginalSaved={() => {
        if (!selected.token) return;
        const request = generation.current;
        const version = viewVersion.current;
        void safWorkspace.read(selected.token, file, first, pageSize).then(result => {
          if (request === generation.current && version === viewVersion.current) { setLines(result.lines ?? []); setMatches(null); }
        }).catch(reason => { if (request === generation.current && version === viewVersion.current) setError(safErrorKey(reason)); });
      }} />}
      <SafAgentPanel key={selected.token} token={selected.token} disabled={busy || agentBusy} onBusyChange={setAgentBusy} />
    </>}
  </section>;
}
