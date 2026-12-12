import { useState } from 'react';
import { FolderPlus, Settings2, Trash2, X } from 'lucide-react';
import { useAppStore } from '../../store';
import { GENERAL, MAX_SKILL_CHARS, MAX_TOTAL_CHARS, useProjects, type Project } from './projectStore';

const TEXT = {
  en: { projects: 'Project', general: 'General', add: 'New project', name: 'Project name', edit: 'Instructions & skills', instructions: 'Instructions', upload: 'Upload skill (.txt / .md)', remove: 'Delete', confirm: 'Delete this project and all of its chats?', limit: 'File type or size not allowed', close: 'Close' },
  fa: { projects: 'پروژه', general: 'عمومی', add: 'پروژه جدید', name: 'نام پروژه', edit: 'دستورها و اسکیل‌ها', instructions: 'دستورها', upload: 'آپلود اسکیل (.txt / .md)', remove: 'حذف', confirm: 'این پروژه و همه گفتگوهایش حذف شود؟', limit: 'نوع یا حجم فایل مجاز نیست', close: 'بستن' },
  ar: { projects: 'المشروع', general: 'عام', add: 'مشروع جديد', name: 'اسم المشروع', edit: 'التعليمات والمهارات', instructions: 'التعليمات', upload: 'رفع مهارة (.txt / .md)', remove: 'حذف', confirm: 'حذف هذا المشروع وكل محادثاته؟', limit: 'نوع الملف أو حجمه غير مسموح', close: 'إغلاق' },
};

export function ProjectBar() {
  const language = useAppStore(state => state.settings.language);
  const t = TEXT[language as keyof typeof TEXT] ?? TEXT.en;
  const { activeId, projects, save } = useProjects();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const project = projects.find(item => item.id === activeId) ?? projects[0]!;

  const openProject = (id: string) => {
    const app = useAppStore.getState();
    const wanted = id === GENERAL ? undefined : id;
    const latest = app.sessions.filter(item => item.projectId === wanted).sort((a, b) => b.updatedAt - a.updatedAt)[0];
    if (latest) app.setActiveSession(latest.id); else app.createNewSession();
  };
  const select = (id: string) => { if (save({ activeId: id })) openProject(id); };
  const add = () => {
    const name = window.prompt(t.name)?.trim().slice(0, 60);
    if (!name) return;
    const created: Project = { id: crypto.randomUUID(), name, instructions: '', skills: [] };
    if (save({ projects: [...projects, created], activeId: created.id })) openProject(created.id);
  };
  const patch = (change: Partial<Project>) => setError(save({ projects: projects.map(item => item.id === project.id ? { ...item, ...change } : item) }) ? '' : t.limit);
  const upload = async (files: FileList | null) => {
    let skills = project.skills;
    let rejected = false;
    for (const file of Array.from(files ?? [])) {
      const text = /\.(txt|md)$/i.test(file.name) && file.size <= MAX_SKILL_CHARS * 4 ? (await file.text()).trim() : '';
      const next = [...skills.filter(item => item.name !== file.name), { name: file.name, text }];
      if (!text || text.length > MAX_SKILL_CHARS || next.reduce((sum, item) => sum + item.text.length, 0) > MAX_TOTAL_CHARS) { rejected = true; continue; }
      skills = next;
    }
    patch({ skills });
    if (rejected) setError(t.limit);
  };
  const remove = () => {
    if (!window.confirm(t.confirm)) return;
    const doomed = useAppStore.getState().sessions.filter(item => item.projectId === project.id).map(item => item.id);
    if (!save({ projects: projects.filter(item => item.id !== project.id), activeId: GENERAL })) return;
    openProject(GENERAL);
    doomed.forEach(id => useAppStore.getState().deleteSession(id));
    setOpen(false);
  };

  return <div className="project-bar">
    <select value={project.id} onChange={event => select(event.target.value)} aria-label={t.projects}>
      {projects.map(item => <option key={item.id} value={item.id}>{item.id === GENERAL ? t.general : item.name}</option>)}
    </select>
    <button type="button" className="secondary-button" onClick={add} title={t.add} aria-label={t.add}><FolderPlus size={15} /></button>
    <button type="button" className="secondary-button" onClick={() => { setError(''); setOpen(true); }} title={t.edit} aria-label={t.edit}><Settings2 size={15} /></button>
    {open && <div className="modal-backdrop">
      <section className="project-modal" role="dialog" aria-label={t.edit}>
        <header><strong>{project.id === GENERAL ? t.general : project.name}</strong><button type="button" className="secondary-button" onClick={() => setOpen(false)} aria-label={t.close}><X size={15} /></button></header>
        <label>{t.instructions}<textarea dir="auto" rows={6} maxLength={8000} value={project.instructions} onChange={event => patch({ instructions: event.target.value })} /></label>
        <label>{t.upload}<input type="file" multiple accept=".txt,.md,text/plain,text/markdown" onChange={event => { void upload(event.target.files); event.target.value = ''; }} /></label>
        {project.skills.map(skill => <div className="project-skill" key={skill.name}><bdi>{skill.name}</bdi><small>{skill.text.length}</small><button type="button" className="secondary-button" onClick={() => patch({ skills: project.skills.filter(item => item !== skill) })} aria-label={t.remove}><Trash2 size={13} /></button></div>)}
        {error && <p className="warning-note">{error}</p>}
        {project.id !== GENERAL && <button type="button" className="secondary-button" onClick={remove}><Trash2 size={13} />{t.remove}</button>}
      </section>
    </div>}
  </div>;
}
