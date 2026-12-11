// Model-managed code workspace: a private virtual file tree, independent of the phone filesystem.
const KEY = 'forge.code-workspace';
let files: Map<string, string> | null = null;
const load = () => {
  if (files) return files;
  try { files = new Map(Object.entries(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, string>)); } catch { files = new Map(); }
  return files;
};
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(load()))); } catch { /* In-memory copy stays valid for this session. */ } };
export const codeWorkspace = {
  write(path: string, text: string) { load().set(path, text); save(); },
  read: (path: string) => load().get(path),
  has: (path: string) => load().has(path),
  remove(path: string) { const hit = [...load().keys()].filter(key => key === path || key.startsWith(path + '/')); hit.forEach(key => load().delete(key)); save(); return hit.length; },
  move(source: string, destination: string) {
    const hit = [...load().keys()].filter(key => key === source || key.startsWith(source + '/'));
    if (!hit.length || [...load().keys()].some(key => key === destination || key.startsWith(destination + '/'))) return 0;
    hit.forEach(key => { load().set(destination + key.slice(source.length), load().get(key)!); load().delete(key); }); save(); return hit.length;
  },
  /** Direct children of a folder, so the model can walk the tree cheaply. */
  list(path: string) {
    const prefix = path === '.' ? '' : path + '/';
    const children = new Map<string, boolean>();
    for (const key of load().keys()) if (key.startsWith(prefix)) { const rest = key.slice(prefix.length); const slash = rest.indexOf('/'); children.set(slash < 0 ? rest : rest.slice(0, slash), slash >= 0); }
    return [...children].map(([name, folder]) => ({ name, folder }));
  },
  paths: () => [...load().keys()],
  clear() { load().clear(); save(); },
};
