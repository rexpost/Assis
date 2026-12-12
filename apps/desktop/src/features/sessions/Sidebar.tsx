import { LogoA } from '../../components/LogoA';
import { useMemo, useState } from 'react';
import { Download, MessageSquarePlus, Pin, Search, Settings2, Trash2, Check, X, Pencil } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAppStore } from '../../store';
import { ProjectBar } from '../projects/ProjectBar';
import { GENERAL, useProjects } from '../projects/projectStore';
import { useShallow } from 'zustand/react/shallow';

function downloadFile(filename: string, content: string, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function Sidebar() {
  const { t } = useTranslation();
  const projectId = useProjects(state => state.activeId);
  const summaries = useAppStore(useShallow(state => {
    const query = state.searchQuery.trim().toLowerCase();
    return state.sessions.filter(session => (session.projectId ?? GENERAL) === projectId).filter(session => !query || session.title.toLowerCase().includes(query) || session.messages.some(message => message.content.toLowerCase().includes(query)))
      .map(session => JSON.stringify([session.id, session.title, session.pinned, session.updatedAt, session.messages.length]));
  }));
  const activeSessionId = useAppStore((state) => state.activeSessionId);
  const searchQuery = useAppStore((state) => state.searchQuery);
  const setSearchQuery = useAppStore((state) => state.setSearchQuery);
  const createNewSession = useAppStore((state) => state.createNewSession);
  const setActiveSession = useAppStore((state) => state.setActiveSession);
  const updateSession = useAppStore((state) => state.updateSession);
  const deleteSession = useAppStore((state) => state.deleteSession);
  const setSettingsOpen = useAppStore((state) => state.setSettingsOpen);
  const setSidebarOpen = useAppStore((state) => state.setSidebarOpen);
  const sidebarOpen = useAppStore((state) => state.sidebarOpen);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');

  const filtered = useMemo(() => summaries.map(value => {
    const [id, title, pinned, updatedAt, count] = JSON.parse(value) as [string, string, boolean, number, number];
    return { id, title, pinned, updatedAt, count };
  }).sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt), [summaries]);

  const exportSession = (sessionId: string, format: 'md' | 'json') => {
    const session = useAppStore.getState().sessions.find((item) => item.id === sessionId);
    if (!session) return;
    if (format === 'json') downloadFile(`${session.title || 'forge-ai-chat'}.json`, JSON.stringify(session, null, 2), 'application/json');
    else {
      const markdown = `# ${session.title}\n\n${session.messages.map((message) => `## ${message.role}\n\n${message.content}`).join('\n\n---\n\n')}`;
      downloadFile(`${session.title || 'forge-ai-chat'}.md`, markdown, 'text/markdown');
    }
  };

  const beginRename = (sessionId: string, title: string) => { setRenamingId(sessionId); setRenameValue(title); };
  const finishRename = () => {
    if (renamingId && renameValue.trim()) updateSession(renamingId, (session) => ({ ...session, title: renameValue.trim() }));
    setRenamingId(null);
  };

  return (
    <aside className={`sidebar ${sidebarOpen ? 'mobile-open' : ''}`}>
      <div className="brand-row"><div className="brand-mark"><LogoA size={21} /></div><div><strong>{t('appName')}</strong><span>{t('tagline')}</span></div></div>
      <button className="new-chat-button" onClick={() => { createNewSession(); setSidebarOpen(false); }}><MessageSquarePlus size={17} />{t('newChat')}</button>
      <ProjectBar />
      <div className="sidebar-search"><Search size={15} /><input value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} placeholder={t('searchSessions')} aria-label={t('searchSessions')} />{searchQuery && <button onClick={() => setSearchQuery('')} aria-label={t('clearSearch')}><X size={14} /></button>}</div>
      <div className="session-list-heading">{t('session')}</div>
      <div className="session-list">
        {filtered.length === 0 ? <div className="empty-sessions">{searchQuery ? t('noResults') : t('noSessions')}</div> : filtered.map((session) => (
          <div key={session.id} className={`session-item ${activeSessionId === session.id ? 'active' : ''}`}>
            {renamingId === session.id ? (
              <div className="rename-row"><input autoFocus value={renameValue} onChange={(event) => setRenameValue(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') finishRename(); if (event.key === 'Escape') setRenamingId(null); }} /><button onClick={finishRename} aria-label={t('save')}><Check size={14} /></button><button onClick={() => setRenamingId(null)} aria-label={t('cancel')}><X size={14} /></button></div>
            ) : (
              <>
                <button className="session-open" onClick={() => { setActiveSession(session.id); setSidebarOpen(false); }}><MessageSquarePlus size={15} /><span className="session-open-copy"><strong>{session.title || t('untitled')}</strong><small>{t('messageCount', { count: session.count })}</small></span>{session.pinned && <Pin size={12} className="pinned-icon" />}</button>
                <div className="session-actions">
                  <button title={session.pinned ? t('unpin') : t('pin')} aria-label={session.pinned ? t('unpin') : t('pin')} onClick={() => updateSession(session.id, (item) => ({ ...item, pinned: !item.pinned }))}><Pin size={13} /></button>
                  <button title={t('rename')} aria-label={t('rename')} onClick={() => beginRename(session.id, session.title)}><Pencil size={13} /></button>
                  <div className="export-menu"><button title={t('exportMarkdown')} aria-label={t('exportMarkdown')} onClick={() => exportSession(session.id, 'md')}><Download size={13} /></button><button title={t('exportJson')} aria-label={t('exportJson')} onClick={() => exportSession(session.id, 'json')}><span className="json-icon">{`{}`}</span></button></div>
                  <button title={t('delete')} aria-label={t('delete')} onClick={() => { if (window.confirm(t('deleteSessionConfirm'))) deleteSession(session.id); }}><Trash2 size={13} /></button>
                </div>
              </>
            )}
          </div>
        ))}
      </div>
      <div className="sidebar-footer"><div className="footer-status"><span className="online-dot" />{t('phaseOne')}</div><button className="settings-nav-button" onClick={() => { setSettingsOpen(true); setSidebarOpen(false); }}><Settings2 size={17} />{t('settings')}</button><div className="version-label">{t('version')} 0.1.0 · MIT</div></div>
    </aside>
  );
}
