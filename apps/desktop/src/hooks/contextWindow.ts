import type { ChatMessage } from '@forge-ai/core';

const MAX_CHARS = 24_000;
const STEP = 6;

/** Recent turns within a size budget. The start moves in steps so the provider's prompt cache keeps matching. */
export function contextWindow(messages: ChatMessage[], maxMessages: number) {
  const usable = messages.filter(message => message.role !== 'system' && message.status !== 'error' && message.content.trim());
  let start = Math.max(0, Math.ceil((usable.length - maxMessages) / STEP) * STEP);
  let size = usable.slice(start).reduce((total, message) => total + message.content.length, 0);
  while (size > MAX_CHARS && usable.length - start > STEP) {
    for (const message of usable.slice(start, start + STEP)) size -= message.content.length;
    start += STEP;
  }
  return usable.slice(start).map(message => ({ role: message.role as 'user' | 'assistant', content: message.content.slice(-MAX_CHARS / 2) }));
}
