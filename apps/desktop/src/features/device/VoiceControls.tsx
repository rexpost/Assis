import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { invoke } from '@tauri-apps/api/core';
import { safDisplay } from '../workspace/safWorkspace';
import { runVoiceSession } from './voiceSession';

type Review = { kind: 'voice_listen' | 'voice_hands_free' | 'voice_push_to_talk'; language: string } | { kind: 'voice_speak'; language: string; text: string };
const call = <T,>(action: string, payload: Record<string, unknown> = {}) => invoke<T>('device_tool', { action, payload });
const errors = ['voiceUnavailable', 'voicePermissionDenied', 'voiceTimeout', 'voiceCancelled', 'deviceUnavailable'] as const;
function errorKey(reason: unknown) { return errors.find(key => String(reason).includes(key)) ?? 'voiceUnavailable'; }

/** Only explicit, bounded foreground approval; no model invocation or automatic sending. */
export function VoiceControls({ language, reply, disabled, onTranscript }: { language: string; reply: string; disabled: boolean; onTranscript: (text: string) => void }) {
  const { t } = useTranslation();
  const [enabled, setEnabled] = useState(false);
  const [review, setReview] = useState<Review | null>(null);
  const [operation, setOperation] = useState<Review['kind'] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const lock = useRef(false);
  const running = useRef(false);
  const handsFree = useRef(false);
  const pushToken = useRef<string | null>(null);
  const heldBy = useRef<number | 'keyboard' | null>(null);
  const generation = useRef(0);
  const visible = useRef(true);
  const live = useRef({ language, disabled, onTranscript });
  const cancelNative = () => {
    const token = pushToken.current;
    heldBy.current = null;
    // Also register an exact release in case IPC delivery precedes the queued start.
    if (token) void call('voiceEndPush', { pushToken: token, cancelPush: true }).catch(() => undefined);
    else if (running.current) void call('voiceCancel').catch(() => undefined);
  };
  useEffect(() => { live.current = { language, disabled, onTranscript }; }, [language, disabled, onTranscript]);
  useEffect(() => {
    visible.current = true;
    const refresh = () => {
      if (document.visibilityState !== 'visible') return;
      const epoch = generation.current;
      void call<{ enabled: boolean }>('status').then(result => {
        if (visible.current && epoch === generation.current) setEnabled(result.enabled);
      }).catch(() => { if (visible.current && epoch === generation.current) setEnabled(false); });
    };
    const cancel = () => {
      generation.current++;
      setReview(null);
      cancelNative();
    };
    // A hands-free grant never survives a window blur, including an OS permission dialog.
    const blur = () => { if (handsFree.current || pushToken.current) cancel(); };
    const visibility = () => { if (document.visibilityState !== 'visible') cancel(); else refresh(); };
    refresh();
    window.addEventListener('focus', refresh);
    window.addEventListener('blur', blur);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      visible.current = false; generation.current++;
      cancelNative();
      window.removeEventListener('focus', refresh);
      window.removeEventListener('blur', blur);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [disabled, language]);
  useEffect(() => {
    if (!disabled && enabled) return;
    setReview(null);
    if (running.current) { generation.current++; cancelNative(); }
  }, [disabled, enabled]);
  const resolve = async (allow: boolean, token?: string) => {
    if (!review || lock.current || !enabled || disabled || document.visibilityState !== 'visible') return;
    const action = review;
    const epoch = generation.current;
    if (allow && action.kind === 'voice_push_to_talk' && !token) return;
    if (!allow || action.kind !== 'voice_push_to_talk') setReview(null);
    setError(null); lock.current = true;
    try {
      if (!allow) { await call('denied', { action: action.kind }); return; }
      if (action.language !== language) return;
      running.current = true; setOperation(action.kind);
      if (action.kind === 'voice_speak') {
        await call('voiceSpeak', { language: action.language, text: action.text });
      } else {
        handsFree.current = action.kind === 'voice_hands_free';
        await runVoiceSession({
          handsFree: handsFree.current,
          active: () => visible.current && epoch === generation.current && !live.current.disabled && live.current.language === action.language && document.visibilityState === 'visible' && (!(handsFree.current || token) || document.hasFocus()),
          capture: () => call<{ text: string }>('voiceListen', { language: action.language, handsFree: handsFree.current, ...(token ? { pushToken: token } : {}) }),
          accept: text => live.current.onTranscript(safDisplay(text)),
        });
      }
    } catch (reason) {
      if (visible.current && epoch === generation.current) setError(errorKey(reason));
    } finally {
      lock.current = false; running.current = false; handsFree.current = false;
      pushToken.current = null; heldBy.current = null;
      if (visible.current) { setOperation(null); if (action.kind === 'voice_push_to_talk') setReview(null); }
    }
  };
  const beginPush = (holder: number | 'keyboard') => {
    if (lock.current || heldBy.current !== null || review?.kind !== 'voice_push_to_talk' || review.language !== language || !enabled || disabled || document.visibilityState !== 'visible' || !document.hasFocus()) return;
    const token = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
    heldBy.current = holder; pushToken.current = token;
    void resolve(true, token);
  };
  const releasePush = (holder: number | 'keyboard') => {
    if (heldBy.current !== holder || !pushToken.current) return;
    heldBy.current = null;
    const token = pushToken.current;
    void call('voiceEndPush', { pushToken: token }).catch(() => {
      if (pushToken.current !== token) return;
      generation.current++; cancelNative();
      if (visible.current) setError('voiceUnavailable');
    });
  };
  const stop = () => { generation.current++; setReview(null); cancelNative(); };
  // Preview and speak the very same bounded string; never silently truncate a spoken reply.
  const speakable = reply.trim().length > 0 && reply.length <= 1200;
  return <section className="saf-workspace-panel" aria-label={t('voiceTitle')}>
    {!enabled && <p className="muted">{t('voiceEnableHint')}</p>}
    {enabled && <>
      <div className="saf-actions">
        <button type="button" className="secondary-button" disabled={disabled || !!operation || !!review} onClick={() => setReview({ kind: 'voice_listen', language })}>{t('voiceListen')}</button>
        <button type="button" className="secondary-button" disabled={disabled || !!operation || !!review} onClick={() => setReview({ kind: 'voice_push_to_talk', language })}>{t('voicePushToTalk')}</button>
        <button type="button" className="secondary-button" disabled={disabled || !!operation || !!review} onClick={() => setReview({ kind: 'voice_hands_free', language })}>{t('voiceHandsFree')}</button>
        <button type="button" className="secondary-button" disabled={disabled || !!operation || !!review || !speakable} onClick={() => setReview({ kind: 'voice_speak', language, text: reply })}>{t('voiceSpeak')}</button>
      </div>
      {!speakable && !!reply.trim() && <p className="muted">{t('voiceTooLong')}</p>}
      {review && <section className="warning-note" role="group" aria-label={t('deviceReview')}>
        <p>{t(review.kind === 'voice_push_to_talk' ? 'voicePushReview' : review.kind === 'voice_hands_free' ? 'voiceHandsFreeReview' : review.kind === 'voice_listen' ? 'voiceListenReview' : 'voiceSpeakReview')}</p>
        <bdi dir="ltr">{review.language}</bdi>
        {review.kind === 'voice_speak' && <pre dir="auto" className="saf-preview">{safDisplay(review.text)}</pre>}
        <div className="saf-actions">
          {review.kind === 'voice_push_to_talk' ? <button type="button" className="primary-button" style={{ touchAction: 'none', userSelect: 'none' }}
            onPointerDown={event => {
              if (!event.isPrimary || event.button !== 0 || lock.current) return;
              event.preventDefault();
              event.currentTarget.setPointerCapture(event.pointerId);
              beginPush(event.pointerId);
            }}
            onPointerUp={event => releasePush(event.pointerId)}
            onPointerCancel={event => { if (heldBy.current === event.pointerId) stop(); }}
            onLostPointerCapture={event => { if (heldBy.current === event.pointerId) stop(); }}
            onKeyDown={event => { if (event.key === ' ' || event.key === 'Enter') { event.preventDefault(); if (!event.repeat) beginPush('keyboard'); } }}
            onKeyUp={event => { if (event.key === ' ' || event.key === 'Enter') { event.preventDefault(); releasePush('keyboard'); } }}
            onBlur={() => { if (heldBy.current === 'keyboard') stop(); }}
            onContextMenu={event => event.preventDefault()}
          >{t('voicePushHold')}</button> : <button type="button" className="primary-button" onClick={() => void resolve(true)}>{t('deviceAllowOnce')}</button>}
          <button type="button" className="secondary-button" disabled={!!operation} onClick={() => void resolve(false)}>{t('deviceDeny')}</button>
        </div>
      </section>}
    </>}
    {operation && <div role="status" className="warning-note"><p>{t(operation === 'voice_hands_free' ? 'voiceHandsFreeActive' : operation === 'voice_listen' || operation === 'voice_push_to_talk' ? 'voiceListening' : 'voiceSpeaking')}</p><button type="button" className="secondary-button" onClick={stop}>{t('voiceStop')}</button></div>}
    {error && <p role="alert" className="warning-note">{t(error)}</p>}
  </section>;
}
