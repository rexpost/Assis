import { useEffect, useRef } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { safDisplay } from '../workspace/safWorkspace';
import { isVoiceSessionActive, setVoiceSessionActive } from '../agent/deviceAgent';

const call = <T,>(action: string, payload: Record<string, unknown> = {}) => invoke<T>('device_tool', { action, payload });
type OverlayEvent = { type: 'idle' | 'prompt' | 'voice' | 'voice_stop'; text?: string };
export const addQuickTile = () => call<{ supported: boolean }>('overlayAddTile');

/**
 * Relays the quick-settings overlay (typed prompts and the mic button) to the same agent the chat uses,
 * so the assistant works above any app. Replies go back to the overlay; voice reuses the existing voice session.
 */
export function useOverlayBridge({ enabled, send, voice }: {
  enabled: boolean;
  send: (text: string) => Promise<string | null>;
  voice: { request: () => Promise<void>; stop: () => void };
}) {
  const live = useRef({ send, voice });
  useEffect(() => { live.current = { send, voice }; }, [send, voice]);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    void (async () => {
      while (alive) {
        try {
          const event = await call<OverlayEvent>('overlayNext');
          if (!alive) break;
          if (event.type === 'voice') void live.current.voice.request();
          else if (event.type === 'voice_stop') live.current.voice.stop();
          else if (event.type === 'prompt' && event.text) {
            // The app is behind another app: allow the agent without window focus, as the voice session does.
            const voiceRunning = isVoiceSessionActive();
            setVoiceSessionActive(true);
            let answer: string | null = null;
            try { answer = await live.current.send(safDisplay(event.text)); } catch { answer = null; }
            finally { if (!voiceRunning) setVoiceSessionActive(false); }
            await call('overlayReply', { text: answer ?? '' }).catch(() => undefined);
          }
        } catch { await new Promise(resolve => setTimeout(resolve, 2000)); }
      }
    })();
    return () => { alive = false; };
  }, [enabled]);
}
