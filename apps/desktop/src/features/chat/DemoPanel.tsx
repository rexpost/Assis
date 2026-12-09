import { useState } from 'react';
import { Check, ChevronDown, ChevronRight, FileCode2, GitBranch, Search, ShieldAlert, Terminal } from 'lucide-react';
import { useTranslation } from 'react-i18next';

export function DemoPanel() {
  const { t } = useTranslation();
  const [approved, setApproved] = useState<boolean | null>(null);
  const [diffOpen, setDiffOpen] = useState(true);
  return (
    <section className="demo-panel">
      <div className="demo-banner"><span className="demo-pulse" />{t('demoBadge')}<span>{t('demoOnly')}</span></div>
      <div className="demo-conversation">
        <div className="demo-user-bubble">{t('demoMessageUser')}</div>
        <div className="demo-assistant-line"><div className="message-avatar avatar-assistant"><FileCode2 size={16} /></div><div><p>{t('demoMessageAssistant')}</p><div className="demo-reasoning"><strong>{t('demoReasoning')}</strong></div></div></div>
      </div>
      <div className="tool-card">
        <div className="tool-card-heading"><Search size={15} /><strong>{t('demoToolTitle')}</strong><span className="tool-state">{t('demoDone')}</span></div>
        <div className="tool-output"><div><Terminal size={14} /><code>grep -R "Hello world" src test</code></div><p>{t('demoToolLine1')}</p><p>{t('demoToolLine2')}</p><pre dir="ltr">src/greeting.ts: return "Hello world"</pre></div>
      </div>
      <div className="demo-plan-card"><div><GitBranch size={15} /><strong>{t('demoPlan').split('\n')[0]}</strong></div><ol>{t('demoPlan').split('\n').slice(1).map((line) => <li key={line}>{line.replace(/^\d+\.\s*/, '')}</li>)}</ol></div>
      <div className="permission-card">
        <div className="permission-heading"><ShieldAlert size={18} /><div><strong>{t('demoPermissionTitle')}</strong><p>{t('demoPermissionBody')} <code dir="ltr">src/greeting.ts</code></p></div></div>
        <button className="diff-toggle" onClick={() => setDiffOpen(!diffOpen)}>{diffOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}{t('demoDiff')}</button>
        {diffOpen && <div className="diff-preview" dir="ltr"><div className="diff-file"><FileCode2 size={14} />src/greeting.ts</div><div className="diff-line diff-remove">- return "Hello world";</div><div className="diff-line diff-add">+ return "Hello, world!";</div></div>}
        {approved === null ? <div className="permission-actions"><button className="secondary-button" onClick={() => setApproved(false)}>{t('demoReject')}</button><button className="primary-button" onClick={() => setApproved(true)}>{t('demoAccept')}</button></div> : <div className={`demo-result ${approved ? 'result-approved' : 'result-rejected'}`}><Check size={15} />{approved ? t('demoDone') : t('demoReject')}</div>}
      </div>
    </section>
  );
}
