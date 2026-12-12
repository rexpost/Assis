import { useEffect, useRef, useState } from 'react';
import { Mic, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { invoke } from '@tauri-apps/api/core';
import { safDisplay } from '../workspace/safWorkspace';
import { setVoiceSessionActive } from '../agent/deviceAgent';
import { speechPlain, type VoiceChatPhase } from './voiceSession';

const call = <T,>(action: string, payload: Record<string, unknown> = {}) => invoke<T>('device_tool', { action, payload });
const errors = ['voiceUnavailable', 'voicePermissionDenied', 'voiceTimeout', 'voiceCancelled', 'deviceUnavailable'] as const;
const errorKey = (reason: unknown) => errors.find(key => String(reason).includes(key)) ?? 'voiceUnavailable';
type AssistantEvent = { type: 'idle' | 'transcript' | 'state' | 'stopped'; text?: string; state?: string };

/**
 * Siri-style voice assistant. A native foreground service keeps listening and speaking until the user stops it,
 * also while another app is in front. This hook only relays: transcript -> model (with phone tools) -> spoken reply.
 */
export function useVoiceChat({ language, blocked, busy, send, abort }: {
  language: string;
  blocked: boolean;
  busy: boolean;
  send: (text: string) => Promise<string | null>;
  abort: () => void;
}) {
  const { t } = useTranslation();
  const [phase, setPhase] = useState<VoiceChatPhase | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [heard, setHeard] = useState('');
  const [reply, setReply] = useState('');
  const running = useRef(false);
  const live = useRef({ send, abort });
  useEffect(() => { live.current = { send, abort }; }, [send, abort]);
  useEffect(() => () => { if (running.current) { running.current = false; setVoiceSessionActive(false); void call('assistantStop').catch(() => undefined); } }, []);

  const request = async () => {
    if (running.current || blocked || busy) return;
    setError(null); setHeard(''); setReply('');
    running.current = true; setVoiceSessionActive(true);
    try {
      await call('assistantStart', { language });
      setPhase('listening');
      while (running.current) {
        const event = await call<AssistantEvent>('assistantNext');
        if (!running.current || event.type === 'stopped') break;
        if (event.type === 'state') { setPhase(event.state === 'speaking' ? 'speaking' : 'listening'); continue; }
        if (event.type !== 'transcript' || !event.text) continue;
        setHeard(event.text); setReply(''); setPhase('thinking');
        let answer: string | null = null;
        try { answer = await live.current.send(safDisplay(event.text)); } catch { answer = null; }
        if (!running.current) break;
        let spoken = answer ? speechPlain(answer) : '';
        if (answer && !spoken) spoken = t('voiceFallbackNote'); // Code-only answer: say so instead of staying silent.
        setReply(spoken);
        await call('assistantSpeak', { text: spoken }); // An empty reply simply resumes listening.
      }
    } catch (reason) {
      if (running.current) setError(errorKey(reason));
    } finally {
      running.current = false; setVoiceSessionActive(false); setPhase(null);
      void call('assistantStop').catch(() => undefined);
    }
  };
  const stop = () => {
    const thinking = phase === 'thinking';
    running.current = false;
    if (thinking) live.current.abort();
    void call('assistantStop').catch(() => undefined);
  };
  return { enabled: true, review: false, phase, error, heard, reply, active: phase !== null, request, allow: request, deny: () => undefined, stop };
}
export type VoiceChat = ReturnType<typeof useVoiceChat>;

export function VoiceChatButton({ chat, disabled }: { chat: VoiceChat; disabled: boolean }) {
  const { t } = useTranslation();
  return chat.active
    ? <button type="button" className="voice-chat-button voice-chat-active" onClick={chat.stop} aria-label={t('voiceChatStop')} title={t('voiceChatStop')}><X size={16} /></button>
    : <button type="button" className="voice-chat-button" disabled={disabled} onClick={() => void chat.request()} aria-label={t('voiceChatStart')} title={t('voiceChatStart')}><Mic size={17} /></button>;
}

/** Full-screen Siri-like surface: a glowing orb that breathes while listening and swells while speaking. */
export function VoiceChatPanel({ chat }: { chat: VoiceChat; language?: string }) {
  const { t } = useTranslation();
  if (!chat.phase && !chat.error) return null;
  const label = chat.phase === 'listening' ? 'assistantListening' : chat.phase === 'speaking' ? 'assistantSpeaking' : 'assistantThinking';
  return <section className="siri-overlay" aria-label={t('voiceChatTitle')}>
    <button type="button" className="siri-close" onClick={chat.stop} aria-label={t('assistantClose')}><X size={22} /></button>
    <div className="siri-text" dir="auto">
      {chat.heard && <p className="siri-heard">{chat.heard}</p>}
      {chat.reply && <p className="siri-reply">{chat.reply}</p>}
    </div>
    {chat.phase && <div className={`siri-orb siri-${chat.phase}`} role="status" aria-label={t(label)}><i /><i /><i /><b /></div>}
    {chat.phase && <p className="siri-label">{t(label)}</p>}
    {chat.error && <p role="alert" className="siri-error">{t(chat.error)}</p>}
  </section>;
}
