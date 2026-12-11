import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { getProvider } from '@forge-ai/providers';
import { terminalSafe, type ReadAction, type ReadAgentRequest } from '../../../../../packages/permissions/src/read-agent-protocol.mjs';
import { useAppStore } from '../../store';
import { secretStore } from '../../services';
import { runSafAgent } from './safAgent';
import { safWorkspace } from './safWorkspace';
import { runRemoteReadAgent, type createRemoteReadClient } from '../../../../../packages/permissions/src/remote-read-client.mjs';

type AgentTarget = { token: string; remote?: never } | { token?: never; remote: { origin: string; client: ReturnType<typeof createRemoteReadClient> } };
export function SafAgentPanel({ token, remote, disabled, onBusyChange }: AgentTarget & { disabled: boolean; onBusyChange: (busy: boolean) => void }) {
  const { t } = useTranslation();
  const profile = useAppStore(state => {
    const session = state.sessions.find(item => item.id === state.activeSessionId);
    return state.settings.profiles.find(item => item.id === session?.profileId) ?? state.settings.profiles.find(item => item.id === state.settings.activeProfileId);
  });
  const model = useAppStore(state => state.sessions.find(item => item.id === state.activeSessionId)?.modelOverride);
  const language = useAppStore(state => state.settings.language);
  const [prompt, setPrompt] = useState('');
  const [answer, setAnswer] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    const cancelHidden = () => { if (document.visibilityState !== 'visible') controller.current?.abort(); };
    document.addEventListener('visibilitychange', cancelHidden);
    return () => { mounted.current = false; document.removeEventListener('visibilitychange', cancelHidden); controller.current?.abort(); };
  }, []);
  useEffect(() => () => controller.current?.abort(), [profile, model]);
  const start = async () => {
    if (disabled || controller.current || !profile || !prompt.trim() || document.visibilityState !== 'visible') return;
    let endpoint: URL;
    try { endpoint = new URL(profile.baseUrl); }
    catch { setError('safAgentFailed'); return; }
    if (endpoint.username || endpoint.password || (endpoint.protocol !== 'https:' && !(endpoint.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(endpoint.hostname)))) {
      setError('safAgentInsecure'); return;
    }
    if (!window.confirm(t('safAgentConsent', { endpoint: endpoint.origin }))) return;
    const active = new AbortController(); controller.current = active;
    setBusy(true); onBusyChange(true); setError(null); setAnswer('');
    try {
      const apiKey = profile.secretRef ? await secretStore.get(profile.secretRef) : null;
      if (profile.secretRef && apiKey === null) throw new Error('secretKeyInvalidated');
      active.signal.throwIfAborted();
      const provider = getProvider(profile.kind);
      const options = {
        prompt, signal: active.signal,
        approve: async (action: ReadAction) => {
          active.signal.throwIfAborted();
          if (document.visibilityState !== 'visible') return false;
          const detail = terminalSafe(JSON.stringify(action, null, 2), true);
          if (remote && !window.confirm(t('remoteClientActionReview', { origin: remote.origin, action: detail }))) return false;
          return window.confirm(t('safAgentApprove', { endpoint: endpoint.origin, action: detail }));
        },
        request: async (request: ReadAgentRequest) => {
          if (document.visibilityState !== 'visible') active.abort();
          active.signal.throwIfAborted();
          let text = '';
          let bytes = 0;
          for await (const chunk of provider.streamChat({ ...request, profile: { ...profile, model: model ?? profile.model }, apiKey: apiKey ?? undefined, rejectRedirects: true, systemPrompt: `${request.systemPrompt} Use ${language} for the final natural-language answer.` })) {
            if (chunk.type === 'text' && chunk.text) {
              bytes += new TextEncoder().encode(chunk.text).byteLength;
              if (bytes > 32768) throw new Error('AGENT_RESPONSE_LIMIT');
              text += chunk.text;
            }
          }
          return text;
        },
      };
      const result = remote ? await runRemoteReadAgent({ ...options, client: remote.client, audit: safWorkspace.supported ? safWorkspace.audit : event => remote.client.audit(event, active.signal) }) : await runSafAgent({ ...options, token });
      active.signal.throwIfAborted();
      setAnswer(result);
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : String(reason);
      if (mounted.current) setError(active.signal.aborted ? 'safAgentStopped' : message === 'AGENT_ACTION_DENIED' ? 'safAgentDenied' : 'safAgentFailed');
    } finally { controller.current = null; if (mounted.current) { setBusy(false); onBusyChange(false); } }
  };
  return <section className="saf-workspace-panel" aria-label={t(remote ? 'remoteClientAgentTitle' : 'safAgentTitle')}>
    <strong>{t(remote ? 'remoteClientAgentTitle' : 'safAgentTitle')}</strong>
    <p className="muted">{t('safAgentHint')}</p>
    {remote && <p className="muted"><bdi dir="ltr">{remote.origin}</bdi></p>}
    <label>{t('safAgentPrompt')}<textarea value={prompt} maxLength={8192} rows={3} disabled={busy} onChange={event => setPrompt(event.target.value)} /></label>
    <div className="saf-actions">
      <button type="button" className="secondary-button" disabled={disabled || busy || !profile || !prompt.trim()} onClick={() => void start()}>{t('safAgentStart')}</button>
      {busy && <button type="button" className="secondary-button" onClick={() => controller.current?.abort()}>{t('stop')}</button>}
    </div>
    {busy && <p role="status">{t('safWorking')}</p>}
    {error && <p role="alert" className="warning-note">{t(error)}</p>}
    {answer && <pre dir="auto" className="saf-preview">{terminalSafe(answer, true)}</pre>}
  </section>;
}
