import { Bot, MessageSquare, Settings2, Sparkles, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAppStore } from '../store';

export function OnboardingDialog() {
  const { t } = useTranslation();
  const setOpen = useAppStore((state) => state.setOnboardingOpen);
  const setSettingsOpen = useAppStore((state) => state.setSettingsOpen);
  const setDemoActive = useAppStore((state) => state.setDemoActive);
  return (
    <div className="modal-backdrop onboarding-backdrop">
      <section className="onboarding-modal" role="dialog" aria-modal="true" aria-labelledby="onboarding-title">
        <button className="icon-button onboarding-close" onClick={() => setOpen(false)} aria-label={t('close')}><X size={18} /></button>
        <div className="onboarding-mark"><Bot size={29} /></div>
        <h1 id="onboarding-title">{t('firstRunTitle')}</h1>
        <p>{t('firstRunBody')}</p>
        <div className="onboarding-options">
          <button className="onboarding-option primary-option" onClick={() => { setOpen(false); setSettingsOpen(true); }}><Settings2 size={19} /><span><strong>{t('firstRunChooseProvider')}</strong><small>{t('providerSettings')}</small></span><span className="option-arrow">↗</span></button>
          <button className="onboarding-option" onClick={() => { setOpen(false); setDemoActive(true); }}><Sparkles size={19} /><span><strong>{t('firstRunDemo')}</strong><small>{t('demoOnly')}</small></span><span className="option-arrow">↗</span></button>
          <button className="onboarding-skip" onClick={() => setOpen(false)}><MessageSquare size={15} />{t('firstRunContinue')}</button>
        </div>
      </section>
    </div>
  );
}
