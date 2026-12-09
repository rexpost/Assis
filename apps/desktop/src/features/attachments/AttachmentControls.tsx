import { memo, useEffect, useRef, useState } from 'react';
import { Camera, Image, Paperclip, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { PreparedAttachment } from './attachmentStore';
import { MAX_FILES, MAX_REQUEST_BYTES, MAX_TEXT_TOKENS } from './filePolicy';

const allowedErrors = new Set(['attachmentTypeError','attachmentTooLarge','attachmentExtractError','attachmentNoText','visionRequired','attachmentLimit','attachmentStorageLimit','attachmentStorageError']);
export function attachmentErrorKey(error: unknown) { return error instanceof Error && allowedErrors.has(error.message) ? error.message : 'attachmentExtractError'; }
export function useAttachmentDraft(sessionId: string, visionSupported: boolean) {
  const [records, setRecords] = useState<PreparedAttachment[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const owner = useRef(sessionId);
  const lock = useRef(false);
  const generation = useRef(0);
  const actual = owner.current === sessionId ? records : [];
  useEffect(() => {
    owner.current = sessionId; generation.current++; lock.current = false; setRecords([]); setBusy(false); setError('');
    return () => { generation.current++; };
  }, [sessionId]);
  const addFiles = async (files: File[]) => {
    if (!files.length || lock.current || owner.current !== sessionId) return;
    lock.current = true; setBusy(true); setError('');
    const currentGeneration = generation.current;
    const next = [...actual];
    try {
      const { prepareAttachment } = await import('./prepareAttachment');
      for (const file of files) {
        if (next.length >= MAX_FILES) throw new Error('attachmentLimit');
        const record = await prepareAttachment(file, visionSupported);
        if (generation.current !== currentGeneration) return;
        if (next.reduce((sum, item) => sum + item.ref.bytes, 0) + record.ref.bytes > MAX_REQUEST_BYTES || next.reduce((sum, item) => sum + (item.ref.estimatedTokens ?? 0), 0) + (record.ref.estimatedTokens ?? 0) > MAX_TEXT_TOKENS) throw new Error('attachmentLimit');
        next.push(record); setRecords([...next]);
      }
    } catch (error) { if (generation.current === currentGeneration) setError(attachmentErrorKey(error)); }
    finally { if (generation.current === currentGeneration) { lock.current = false; setBusy(false); } }
  };
  return { records: actual, busy, error, addFiles, remove: (id: string) => { if (!lock.current) setRecords(current => current.filter(item => item.ref.id !== id)); }, clear: () => { generation.current++; lock.current = false; setRecords([]); setBusy(false); setError(''); }, setError };
}
const ACCEPT = 'image/jpeg,image/png,image/webp,.txt,.md,.csv,.tsv,.json,.jsonl,.xml,.yaml,.yml,.js,.jsx,.mjs,.cjs,.ts,.tsx,.py,.rb,.php,.rs,.go,.java,.kt,.kts,.c,.h,.cpp,.hpp,.cs,.sql,.sh,.bash,.ps1,.html,.css,.scss,.toml,.ini,.log,.vue,.svelte,.swift,.r,.dart,.pdf,.docx,.xlsx';
export const AttachmentControls = memo(function AttachmentControls({ records, busy, error, disabled, mobile, onAdd, onRemove }: { records: PreparedAttachment[]; busy: boolean; error: string; disabled: boolean; mobile: boolean; onAdd: (files: File[]) => void; onRemove: (id: string) => void }) {
  const { t } = useTranslation();
  const files = useRef<HTMLInputElement>(null), gallery = useRef<HTMLInputElement>(null), camera = useRef<HTMLInputElement>(null);
  const change = (input: HTMLInputElement) => { const selected = Array.from(input.files ?? []); input.value = ''; onAdd(selected); };
  return <div className="attachment-controls">
    <div className="attachment-actions">
      <input ref={files} type="file" multiple accept={ACCEPT} hidden aria-label={t('attachFiles')} onChange={event => change(event.currentTarget)} />
      <button type="button" className="secondary-button" disabled={disabled || busy} onClick={() => files.current?.click()}><Paperclip size={17} />{t('attachFiles')}</button>
      {mobile && <><input ref={gallery} type="file" accept="image/*" multiple hidden onChange={event => change(event.currentTarget)} /><input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={event => change(event.currentTarget)} /><button type="button" className="icon-button" disabled={disabled || busy} onClick={() => gallery.current?.click()} aria-label={t('attachGallery')}><Image size={20} /></button><button type="button" className="icon-button" disabled={disabled || busy} onClick={() => camera.current?.click()} aria-label={t('attachCamera')}><Camera size={20} /></button></>}
    </div>
    {records.length > 0 && <><div className="attachment-chips">{records.map(record => <div className="attachment-chip" key={record.ref.id}>
      {record.image && <Thumbnail image={record.image} />}<span><strong dir="auto">{record.ref.name}</strong><small>{record.ref.kind === 'image' ? t('attachmentImage') : t('estimatedAttachmentTokens', { count: record.ref.estimatedTokens ?? 0 })}{record.ref.truncated ? ` · ${t('attachmentTruncated')}` : ''}</small></span><button type="button" className="icon-button" aria-label={t('removeAttachment', { name: record.ref.name })} disabled={disabled || busy} onClick={() => onRemove(record.ref.id)}><X size={15} /></button>
    </div>)}</div><p className="muted">{t('attachmentSendNotice')}</p></>}
    {busy && <p role="status">{t('attachmentProcessing')}</p>}{error && <p role="alert" className="warning-note">{t(error)}</p>}
  </div>;
});
function Thumbnail({ image }: { image: Blob }) {
  const [url, setUrl] = useState('');
  useEffect(() => { const next = URL.createObjectURL(image); setUrl(next); return () => URL.revokeObjectURL(next); }, [image]);
  return url ? <img src={url} alt="" /> : null;
}
