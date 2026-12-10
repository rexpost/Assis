import { secretErrorKey } from '@forge-ai/storage';
import { useEffect, useState } from 'react';
import { Download, Pencil, Plus, ShieldCheck, Trash2, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { capabilities } from '../../capabilities';
import { useAppStore } from '../../store';
import { forgetAllMemory, loadMemoryEntries, memorySecureStorageAvailable, saveMemoryEntries, enableMemoryStorage, type MemoryEntry } from './memoryStore';
import { isSensitiveMemory } from './memoryPolicy';

export function MemoryDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const enabled = useAppStore(state => Boolean(state.settings.memoryEnabled));
  const patchSettings = useAppStore(state => state.patchSettings);
  const proposal = useAppStore(state => state.memoryProposal);
  const clearProposal = useAppStore(state => state.clearMemoryProposal);
  const [entries, setEntries] = useState<MemoryEntry[]>([]);
  const [draft, setDraft] = useState('');
  const [proposalDraft, setProposalDraft] = useState(proposal ?? '');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [readFailed, setReadFailed] = useState(false);
  const secure = memorySecureStorageAvailable();

  const refresh = async () => {
    if (!enabled || !secure) { setEntries([]); return; }
    try { setEntries(await loadMemoryEntries()); setReadFailed(false); setError(''); }
    catch (error) { setReadFailed(true); setError(t(secretErrorKey(error, 'memoryReadFailed'))); }
  };
  useEffect(() => { void refresh(); }, [enabled, secure]);
  useEffect(() => { setProposalDraft(proposal ?? ''); }, [proposal]);

  const toggle = async (next: boolean) => {
    if (busy) return;
    setBusy(true); setError('');
    try {
      if (next) {
        await enableMemoryStorage();
        patchSettings({ memoryEnabled: true });
        setEntries(await loadMemoryEntries());
      } else {
        patchSettings({ memoryEnabled: false });
        setEntries([]);
        clearProposal();
      }
    } catch (error) {
      const code = secretErrorKey(error, 'memorySecureStorageUnavailable');
      if (code === 'secretKeyInvalidated') setReadFailed(true);
      setError(t(code));
    }
    finally { setBusy(false); }
  };

  const persist = async (next: MemoryEntry[]) => {
    if (readFailed) return false;
    if (next.some(item => isSensitiveMemory(item.content))) { setError(t('memorySensitiveBlocked')); return false; }
    setBusy(true); setError('');
    try { await saveMemoryEntries(next); setEntries(next); return true; }
    catch (error) { setError(t(secretErrorKey(error, 'memorySaveFailed'))); return false; }
    finally { setBusy(false); }
  };

  const addOrUpdate = async (value: string, id?: string) => {
    const content = value.trim();
    if (!content || isSensitiveMemory(content)) { setError(t('memorySensitiveBlocked')); return false; }
    const now = Date.now();
    const next = id
      ? entries.map(item => item.id === id ? { ...item, content, updatedAt: now } : item)
      : [...entries, { id: crypto.randomUUID(), content, createdAt: now, updatedAt: now }];
    if (next.length > 100) { setError(t('memoryLimitReached')); return false; }
    return persist(next);
  };

  const approveProposal = async () => {
    if (await addOrUpdate(proposalDraft)) clearProposal();
  };

  const exportEntries = () => {
    const blob = new Blob([JSON.stringify({ version: 1, entries }, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url; anchor.download = 'forgeai-memory-export.json'; anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const forgetEverything = async () => {
    if (!window.confirm(t('memoryForgetConfirm')) || busy) return;
    setBusy(true); setError('');
    try {
      await forgetAllMemory();
      patchSettings({ memoryEnabled: false });
      setEntries([]); setReadFailed(false); setDraft(''); setProposalDraft(''); clearProposal();
    } catch (error) { setError(t(secretErrorKey(error, 'memoryForgetFailed'))); }
    finally { setBusy(false); }
  };

  return <div className="modal-backdrop memory-modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="memory-modal" role="dialog" aria-modal="true" aria-label={t('memoryTitle')}>
      <header className="modal-header"><div><h2>{t('memoryTitle')}</h2><p>{t('memoryPrivacy')}</p></div><button className="icon-button" type="button" onClick={onClose} aria-label={t('close')}><X size={19} /></button></header>
      <div className="memory-content">
        {!secure && <p className="warning-note">{t('memorySecureStorageUnavailable')}</p>}
        {capabilities.isAndroid && <p className="warning-note">{t('androidKeyStorageWarning')}</p>}
        <label className="check-setting memory-toggle"><input type="checkbox" checked={enabled && secure} disabled={!secure || busy} onChange={event => void toggle(event.target.checked)} />{t('memoryEnable')}</label>
        <p className="muted memory-privacy-line"><ShieldCheck size={14} />{t('memoryEncryptedNotice')}</p>
        {enabled && secure && !readFailed && <>
          {proposal && <section className="memory-proposal"><h3>{t('memoryProposalTitle')}</h3><p>{t('memoryProposalHelp')}</p><textarea aria-label={t('memoryProposalTitle')} value={proposalDraft} onChange={event => setProposalDraft(event.target.value)} rows={3} /><div className="profile-actions"><button className="primary-button" type="button" disabled={busy || !proposalDraft.trim()} onClick={() => void approveProposal()}>{t('memoryApprove')}</button><button className="secondary-button" type="button" disabled={busy} onClick={clearProposal}>{t('memoryReject')}</button></div></section>}
          <section className="memory-add"><h3>{editingId ? t('memoryEdit') : t('memoryAdd')}</h3><textarea aria-label={t('memoryAdd')} value={draft} onChange={event => setDraft(event.target.value)} rows={3} placeholder={t('memoryPlaceholder')} /><div className="profile-actions"><button className="primary-button" type="button" disabled={busy || !draft.trim()} onClick={() => void addOrUpdate(draft, editingId ?? undefined).then(ok => { if (ok) { setDraft(''); setEditingId(null); } })}>{editingId ? t('memorySaveEdit') : <><Plus size={14} />{t('memoryAdd')}</>}</button>{editingId && <button className="secondary-button" type="button" onClick={() => { setEditingId(null); setDraft(''); }}>{t('cancel')}</button>}</div></section>
          <div className="memory-list-heading"><h3>{t('memorySavedEntries', { count: entries.length })}</h3><button className="secondary-button" type="button" disabled={!entries.length} onClick={exportEntries}><Download size={14} />{t('memoryExport')}</button></div>
          <div className="memory-entry-list">{entries.map(entry => <article className="memory-entry" key={entry.id}><p>{entry.content}</p><div><button className="icon-button" type="button" aria-label={t('memoryEdit')} onClick={() => { setEditingId(entry.id); setDraft(entry.content); }}><Pencil size={15} /></button><button className="icon-button" type="button" aria-label={t('memoryDelete')} onClick={() => void persist(entries.filter(item => item.id !== entry.id))}><Trash2 size={15} /></button></div></article>)}{!entries.length && <p className="muted">{t('memoryEmpty')}</p>}</div>
          <button className="danger-ghost memory-forget" type="button" disabled={busy} onClick={() => void forgetEverything()}>{t('memoryForgetEverything')}</button>
        </>}
        {readFailed && secure && <button className="danger-ghost" type="button" disabled={busy} onClick={() => void forgetEverything()}>{t('memoryForgetEverything')}</button>}
        {error && <p className="warning-note" role="alert">{error}</p>}
      </div>
    </section>
  </div>;
}
