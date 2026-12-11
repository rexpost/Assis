/** A foreground-only, explicitly reviewed session. Each native capture is independently bounded.
 * No timers, retries on errors, model calls, or background recording are owned here. */
export const HANDS_FREE_ROUNDS = 3;
export const VOICE_ROUND_MS = 30_000;

export async function runVoiceSession(options: {
  handsFree: boolean;
  active: () => boolean;
  capture: () => Promise<{ text: string }>;
  accept: (text: string) => void;
  now?: () => number;
}): Promise<void> {
  const now = options.now ?? (() => performance.now());
  const rounds = options.handsFree ? HANDS_FREE_ROUNDS : 1;
  const deadline = now() + rounds * VOICE_ROUND_MS;
  for (let round = 0; round < rounds; round++) {
    // Do not start a later native request unless its whole maximum duration fits.
    if (!options.active() || (round > 0 && now() + VOICE_ROUND_MS > deadline)) return;
    const result = await options.capture();
    if (!options.active() || now() > deadline) return;
    if (typeof result.text !== 'string' || !result.text.trim() || result.text.length > 1200) throw new Error('voiceUnavailable');
    options.accept(result.text);
  }
}
