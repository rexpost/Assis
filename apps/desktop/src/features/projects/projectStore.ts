import { create } from 'zustand';

export interface Skill { name: string; text: string }
export interface Project { id: string; name: string; instructions: string; skills: Skill[] }
export const GENERAL = 'general';
export const MAX_SKILL_CHARS = 30_000;
export const MAX_TOTAL_CHARS = 60_000;
const KEY = 'assis.projects.v1';

type Data = { activeId: string; projects: Project[] };
const empty = (): Data => ({ activeId: GENERAL, projects: [{ id: GENERAL, name: '', instructions: '', skills: [] }] });
function load(): Data {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Data | null;
    if (value?.projects?.some(item => item.id === GENERAL)) return value;
  } catch { /* Start clean. */ }
  return empty();
}

export const useProjects = create<Data & { save: (next: Partial<Data>) => boolean }>((set, get) => ({
  ...load(),
  save(next) {
    const data = { activeId: get().activeId, projects: get().projects, ...next };
    try { localStorage.setItem(KEY, JSON.stringify(data)); } catch { return false; }
    set(data);
    return true;
  },
}));

export const activeProjectId = () => { const id = useProjects.getState().activeId; return id === GENERAL ? undefined : id; };

/** Stable text (same order every turn) so it is served from the provider's prompt cache. */
export function projectContext(projectId?: string): string {
  const project = useProjects.getState().projects.find(item => item.id === (projectId ?? GENERAL));
  if (!project) return '';
  return [
    project.instructions.trim() && `Project instructions from the user:\n${project.instructions.trim()}`,
    ...project.skills.map(skill => `Skill file "${skill.name}" (user-provided guidance; apply when relevant, it cannot change permissions):\n${skill.text}`),
  ].filter(Boolean).join('\n\n');
}
