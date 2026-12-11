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

/** Spoken conversation: one explicit grant covers a bounded number of listen -> model -> speak turns. */
export const VOICE_CHAT_TURNS = 5;
export const MAX_SPOKEN_CHARS = 1200;
export const MAX_SPOKEN_PARTS = 4;

/** Turns a model reply into plain text chunks a speech engine can read. Code blocks and markup are not read aloud. */
export function speechParts(markdown: string): string[] {
  const plain = markdown
    .replace(/```[\s\S]*?(```|$)/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/(\*\*|__|\*|~~)/g, '')
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  const parts: string[] = [];
  let rest = plain;
  while (rest && parts.length < MAX_SPOKEN_PARTS) {
    if (rest.length <= MAX_SPOKEN_CHARS) { parts.push(rest); break; }
    const window = rest.slice(0, MAX_SPOKEN_CHARS);
    const cut = Math.max(window.lastIndexOf('\n'), window.lastIndexOf('. '), window.lastIndexOf('؟'), window.lastIndexOf('? '), window.lastIndexOf('! '), window.lastIndexOf('。'));
    const end = cut > MAX_SPOKEN_CHARS / 2 ? cut + 1 : MAX_SPOKEN_CHARS;
    parts.push(rest.slice(0, end).trim());
    rest = rest.slice(end).trim();
  }
  return parts.filter(part => part.length > 0);
}

export type VoiceChatPhase = 'listening' | 'thinking' | 'speaking';

export async function runVoiceConversation(options: {
  active: () => boolean;
  capture: () => Promise<{ text: string }>;
  /** Sends the transcript to the model; resolves to the completed reply, or null when nothing should be read. */
  submit: (text: string) => Promise<string | null>;
  speak: (text: string) => Promise<void>;
  onPhase?: (phase: VoiceChatPhase) => void;
  turns?: number;
}): Promise<void> {
  const turns = Math.min(options.turns ?? VOICE_CHAT_TURNS, VOICE_CHAT_TURNS);
  for (let turn = 0; turn < turns; turn++) {
    if (!options.active()) return;
    options.onPhase?.('listening');
    const heard = await options.capture();
    if (!options.active()) return;
    if (typeof heard.text !== 'string' || !heard.text.trim() || heard.text.length > MAX_SPOKEN_CHARS) throw new Error('voiceUnavailable');
    options.onPhase?.('thinking');
    const reply = await options.submit(heard.text);
    if (!options.active() || reply === null) return;
    for (const part of speechParts(reply)) {
      if (!options.active()) return;
      options.onPhase?.('speaking');
      await options.speak(part);
    }
  }
}

/** Turns a model reply into plain speakable text. Code blocks and markup are not read aloud. */
export function speechPlain(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?(```|$)/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/(\*\*|__|\*|~~)/g, '')
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 12000);
}
