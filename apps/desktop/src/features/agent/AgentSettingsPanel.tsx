import { useEffect, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { useTranslation } from 'react-i18next';
import { useAppStore } from '../../store';
import { capabilities } from '../../capabilities';
import { addQuickTile } from '../device/useOverlayBridge';
import { VideoFonts } from '../video/VideoFonts';
import { GithubSettings } from '../github/GithubSettings';
import { agentSupported, chooseAgentFolder, clearDesktopAgentSelection, enableDevice, setAgentMode, useAgentMode } from './deviceAgent';

/** Agent mode lives in Settings so the chat composer stays uncluttered. */
export function AgentSettingsPanel() {
  const { t } = useTranslation();
  const agentMode = useAgentMode();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const lock = useRef(false);
  const [allFiles, setAllFiles] = useState(false);
  useEffect(() => {
    if (!capabilities.isAndroid) return;
    const check = () => { void invoke<{ allFiles: boolean }>('device_tool', { action: 'permissionsStatus', payload: {} }).then(state => setAllFiles(state.allFiles)).catch(() => undefined); };
    check(); window.addEventListener('focus', check);
    return () => window.removeEventListener('focus', check);
  }, []);
  const generating = useAppStore(state => Boolean(state.sessions.find(item => item.id === state.activeSessionId)?.messages.some(message => message.role === 'assistant' && message.status === 'streaming')));
  if (!agentSupported) return <p className="settings-card muted">{t('settingsNativeUnavailable')}</p>;
  const disabled = generating || busy;
  const prepare = async (action: 'enable' | 'folder' | 'edit') => {
    if (lock.current || generating) return;
    lock.current = true; setBusy(true); setStatus('');
    try {
      if (action === 'enable') { if (await enableDevice()) setStatus('agentReady'); }
      else if (await chooseAgentFolder(action === 'edit')) setStatus(capabilities.isAndroid ? 'agentFolderCheck' : 'desktopEditorTitle');
    } catch { setStatus('agentFailed'); }
    finally { lock.current = false; setBusy(false); }
  };
  const toggle = (value: boolean) => {
    setAgentMode(value); setStatus('');
    if (!value && capabilities.platform === 'windows') void clearDesktopAgentSelection().catch(() => setStatus('agentFailed'));
  };
  return <section className="settings-card agent-settings" aria-label={t('agentMode')}>
    <h4>{t('agentMode')}</h4>
    <p className="muted">{t('agentSettingsIntro')}</p>
    <label className="check-setting"><input type="checkbox" checked={agentMode} disabled={disabled} onChange={event => toggle(event.target.checked)} />{t('agentMode')}</label>
    {agentMode && <>
      {(!capabilities.isAndroid || !allFiles) && <><div className="saf-actions">
        <button type="button" className="secondary-button" disabled={disabled} onClick={() => void prepare('folder')}>{t(capabilities.isAndroid ? 'agentFolder' : 'desktopFileSelect')}</button>
        {capabilities.isAndroid && <button type="button" className="secondary-button" disabled={disabled} onClick={() => void prepare('edit')}>{t('agentEditFolder')}</button>}
      </div>
      <p className="muted">{t(capabilities.isAndroid ? 'agentHint' : 'desktopEditIntro')}</p></>}
      {status && <p role="status">{t(status)}</p>}
      <p className="muted">{t('agentChatNote')}</p>
      {capabilities.isAndroid && <div className="saf-actions"><button type="button" className="secondary-button" disabled={disabled} onClick={() => void addQuickTile().catch(() => setStatus('agentFailed'))}>{t('quickTileAdd')}</button></div>}
      {capabilities.isAndroid && <p className="muted">{t('quickTileHint')}</p>}
      {capabilities.isAndroid && <VideoFonts />}
      {capabilities.isAndroid && <GithubSettings />}
    </>}
  </section>;
}
