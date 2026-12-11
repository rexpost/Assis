import { useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { useTranslation } from 'react-i18next';

export function FileCommands() {
  const fa = useTranslation().i18n.language.startsWith('fa');
  const [text, setText] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async () => {
    const create = /^\s*(?:بساز|create)\s+([^\s:]+)[ \t]*:?\s*([\s\S]*)$/i.exec(text);
    const remove = /^\s*(?:حذف کن|حذف|پاک کن|delete)\s+(.+?)\s*$/i.exec(text);
    const name = (create ?? remove)?.[1];
    if (!name) { setStatus(fa ? 'بنویس: «بساز note.txt: متن» یا «حذف note.txt»' : 'Type "create note.txt: text" or "delete note.txt"'); return; }
    if (remove && !window.confirm(fa ? `«${name}» برای همیشه حذف شود؟` : `Permanently delete "${name}"?`)) return;
    setBusy(true);
    try {
      await invoke('device_tool', { action: remove ? 'fileDelete' : 'fileCreate', payload: remove ? { name } : { name, text: create?.[2] ?? '' } });
      setStatus(fa ? 'انجام شد' : 'Done'); setText('');
    } catch (error) { setStatus(`${fa ? 'انجام نشد' : 'Failed'}: ${String(error)}`); }
    finally { setBusy(false); }
  };
  return <section className="saf-workspace-panel">
    <h3>{fa ? 'دستور فایل' : 'File command'}</h3>
    <p className="muted">{fa ? 'اول ابزارهای دستگاه را فعال کن و پوشه را انتخاب کن.' : 'Enable device tools and choose a folder first.'}</p>
    <textarea rows={3} dir="auto" value={text} onChange={event => setText(event.target.value)} placeholder={fa ? 'بساز note.txt: سلام' : 'create note.txt: hello'} />
    <button className="secondary-button" type="button" disabled={busy || !text.trim()} onClick={() => void run()}>{fa ? 'اجرا' : 'Run'}</button>
    {status && <p role="status">{status}</p>}
  </section>;
}
