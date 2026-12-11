import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { X } from 'lucide-react';
import { capabilities } from '../../capabilities';
import { SafWorkspacePanel } from './SafWorkspacePanel';
import { DesktopWorkspacePanel } from './DesktopWorkspacePanel';
import { RemoteWorkspacePanel } from './RemoteWorkspacePanel';

export function WorkspaceDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const dialog = useRef<HTMLElement>(null);
  useEffect(() => {
    const previous = document.activeElement;
    dialog.current?.focus();
    return () => { if (previous instanceof HTMLElement && previous.isConnected) previous.focus(); };
  }, []);
  const title = t(capabilities.isAndroid ? 'safTitle' : 'desktopEditorTitle');
  return <div className="modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <section ref={dialog} tabIndex={-1} className="settings-modal" role="dialog" aria-modal="true" aria-label={title} onKeyDown={event => { if (event.key === 'Escape') onClose(); }}>
      <header className="modal-header"><h2>{title}</h2><button type="button" className="icon-button" aria-label={t('close')} onClick={onClose}><X size={19} /></button></header>
      <div className="settings-grid"><div className="settings-content">
        {capabilities.isAndroid ? <SafWorkspacePanel /> : <DesktopWorkspacePanel />}
        <RemoteWorkspacePanel />
      </div></div>
    </section>
  </div>;
}
