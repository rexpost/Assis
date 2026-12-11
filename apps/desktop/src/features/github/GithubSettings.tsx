import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { github, githubConfig, parseRepos } from './githubClient';

/** GitHub account used by the agent for commit, push and pull requests; the token lives in the secret store only. */
export function GithubSettings() {
  const { t } = useTranslation();
  const [config, setConfig] = useState(githubConfig.read());
  const [token, setToken] = useState('');
  const [repos, setRepos] = useState(config?.repos.join('\n') ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const connect = async () => {
    const list = parseRepos(repos);
    if (busy || !list.length) return;
    setBusy(true); setError(false);
    try {
      if (token.trim()) await github.connect(token.trim(), list);
      else if (config) githubConfig.write({ login: config.login, repos: list });
      else throw new Error('githubNotConnected');
      setToken(''); setConfig(githubConfig.read());
    } catch { setError(true); } finally { setBusy(false); }
  };
  const disconnect = async () => { await github.disconnect(); setConfig(null); setToken(''); setRepos(''); };
  return <section className="settings-card" aria-label={t('githubTitle')}>
    <h4>{t('githubTitle')}</h4>
    <p className="muted">{t('githubIntro')}</p>
    <label>{t('githubToken')}<input type="password" autoComplete="off" dir="ltr" value={token} disabled={busy} onChange={event => setToken(event.target.value)} /></label>
    <label>{t('githubRepos')}<textarea dir="ltr" rows={3} value={repos} disabled={busy} onChange={event => setRepos(event.target.value)} placeholder="owner/name" /></label>
    <div className="saf-actions">
      <button type="button" className="secondary-button" disabled={busy || !parseRepos(repos).length || (!token.trim() && !config)} onClick={() => void connect()}>{t('githubConnect')}</button>
      {config && <button type="button" className="secondary-button" disabled={busy} onClick={() => void disconnect()}>{t('githubDisconnect')}</button>}
    </div>
    {config && <p role="status">{t('githubConnected', { login: config.login })}</p>}
    {error && <p role="alert">{t('githubFailed')}</p>}
  </section>;
}
