import { providerFetch } from '@forge-ai/providers';
import { secretStore } from '../../services';

const TOKEN_REF = 'github-token';
const CONFIG_KEY = 'forge.github';
export type GithubConfig = { login: string; repos: string[] };
export const githubConfig = {
  read(): GithubConfig | null { try { const v = JSON.parse(localStorage.getItem(CONFIG_KEY) ?? 'null') as GithubConfig | null; return v && typeof v.login === 'string' && Array.isArray(v.repos) ? v : null; } catch { return null; } },
  write(value: GithubConfig | null) { try { if (value) localStorage.setItem(CONFIG_KEY, JSON.stringify(value)); else localStorage.removeItem(CONFIG_KEY); } catch { /* Preference only. */ } },
};
export const parseRepos = (raw: string) => [...new Set(raw.split(/[\s,]+/).map(item => item.trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/i, '').replace(/\/+$/, '')).filter(item => /^[\w.-]+\/[\w.-]+$/.test(item)))];

async function api<T>(repoPath: string, init: RequestInit = {}, signal?: AbortSignal, raw = false): Promise<T> {
  const token = await secretStore.get(TOKEN_REF);
  if (!token) throw new Error('githubNotConnected');
  const response = await providerFetch(`https://api.github.com${repoPath}`, {
    ...init, signal, redirect: 'error',
    headers: { Authorization: `Bearer ${token}`, Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
  });
  if (!response.ok) throw Object.assign(new Error(`github ${response.status}`), { status: response.status });
  return (raw ? await response.text() : await response.json()) as T;
}
const enc = (path: string) => path.split('/').map(encodeURIComponent).join('/');
const body = (value: unknown) => JSON.stringify(value);

export const github = {
  async connect(token: string, repos: string[]) {
    await secretStore.set(TOKEN_REF, token);
    try {
      const me = await api<{ login: string }>('/user');
      githubConfig.write({ login: me.login, repos });
      return me.login;
    } catch (error) { await secretStore.delete(TOKEN_REF).catch(() => undefined); throw error; }
  },
  async disconnect() { await secretStore.delete(TOKEN_REF).catch(() => undefined); githubConfig.write(null); },
  allowed(repo: string) { return Boolean(githubConfig.read()?.repos.some(item => item.toLowerCase() === repo.toLowerCase())); },
  defaultBranch: async (repo: string, signal?: AbortSignal) => (await api<{ default_branch: string }>(`/repos/${repo}`, {}, signal)).default_branch,
  async list(repo: string, path: string, ref: string | undefined, signal?: AbortSignal) {
    const branch = ref ?? await github.defaultBranch(repo, signal);
    const tree = await api<{ tree: { path: string; type: string }[]; truncated: boolean }>(`/repos/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`, {}, signal);
    const prefix = path === '.' ? '' : path + '/';
    const items = tree.tree.filter(item => item.path.startsWith(prefix)).map(item => ({ path: item.path, folder: item.type === 'tree' }));
    return { ref: branch, items, truncated: tree.truncated };
  },
  read: (repo: string, path: string, ref: string | undefined, signal?: AbortSignal) => api<string>(`/repos/${repo}/contents/${enc(path)}${ref ? `?ref=${encodeURIComponent(ref)}` : ''}`, {}, signal, true),
  /** One commit for many files via the Git data API, then fast-forward the branch (create it from the default branch when missing). */
  async commit(repo: string, branch: string, message: string, put: { path: string; text: string }[], remove: string[], signal?: AbortSignal) {
    let head: string;
    try { head = (await api<{ object: { sha: string } }>(`/repos/${repo}/git/ref/heads/${enc(branch)}`, {}, signal)).object.sha; }
    catch (error) {
      if ((error as { status?: number }).status !== 404) throw error;
      const base = await github.defaultBranch(repo, signal);
      head = (await api<{ object: { sha: string } }>(`/repos/${repo}/git/ref/heads/${enc(base)}`, {}, signal)).object.sha;
      await api(`/repos/${repo}/git/refs`, { method: 'POST', body: body({ ref: `refs/heads/${branch}`, sha: head }) }, signal);
    }
    const parent = await api<{ tree: { sha: string } }>(`/repos/${repo}/git/commits/${head}`, {}, signal);
    const tree = await api<{ sha: string }>(`/repos/${repo}/git/trees`, { method: 'POST', body: body({ base_tree: parent.tree.sha, tree: [
      ...put.map(file => ({ path: file.path, mode: '100644', type: 'blob', content: file.text })),
      ...remove.map(path => ({ path, mode: '100644', type: 'blob', sha: null })),
    ] }) }, signal);
    const commit = await api<{ sha: string }>(`/repos/${repo}/git/commits`, { method: 'POST', body: body({ message, tree: tree.sha, parents: [head] }) }, signal);
    await api(`/repos/${repo}/git/refs/heads/${enc(branch)}`, { method: 'PATCH', body: body({ sha: commit.sha }) }, signal);
    return commit.sha;
  },
  async pullRequest(repo: string, head: string, base: string | undefined, title: string, text: string | undefined, signal?: AbortSignal) {
    const pr = await api<{ html_url: string; number: number }>(`/repos/${repo}/pulls`, { method: 'POST', body: body({ title, head, base: base ?? await github.defaultBranch(repo, signal), body: text ?? '' }) }, signal);
    return pr;
  },
};
