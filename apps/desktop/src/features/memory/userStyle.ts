// Local-only adaptation: learns how the user writes (length, tone, script, emoji, voice use) and turns it into one prompt line.
const KEY = 'assis.style.v1';
const OFF = 'assis.style.off';
type Style = { n: number; words: number; emoji: number; questions: number; fa: number; voice: number; code: number; excl: number };
const empty = (): Style => ({ n: 0, words: 0, emoji: 0, questions: 0, fa: 0, voice: 0, code: 0, excl: 0 });
const read = (): Style => { try { return { ...empty(), ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return empty(); } };
export const styleLearningOn = () => { try { return localStorage.getItem(OFF) !== '1'; } catch { return true; } };
export const setStyleLearning = (on: boolean) => { try { if (on) localStorage.removeItem(OFF); else localStorage.setItem(OFF, '1'); } catch { /* Preference only. */ } };
export const resetStyle = () => { try { localStorage.removeItem(KEY); } catch { /* Nothing stored. */ } };

export function recordUserStyle(text: string, voice: boolean) {
  if (!styleLearningOn()) return;
  const s = read();
  const sample = text.slice(0, 1000);
  const letters = sample.match(/\p{L}/gu) ?? [];
  s.n = Math.min(s.n + 1, 1000);
  s.words += (sample.trim().split(/\s+/).length - s.words) / s.n; // running mean
  const rate = (hit: boolean, old: number) => old + ((hit ? 1 : 0) - old) / s.n;
  s.emoji = rate(/\p{Extended_Pictographic}/u.test(sample), s.emoji);
  s.questions = rate(/[?؟]/.test(sample), s.questions);
  s.excl = rate(/!/.test(sample), s.excl);
  s.fa = rate(letters.length > 0 && letters.filter(c => /[؀-ۿ]/.test(c)).length / letters.length > 0.5, s.fa);
  s.voice = rate(voice, s.voice);
  s.code = rate(/```|[{};]\s*$|\b(function|const|class|import)\b/m.test(sample), s.code);
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* Best effort. */ }
}

/** One short line for the system prompt, or '' until enough messages were seen. */
export function styleHint(): string {
  if (!styleLearningOn()) return '';
  const s = read();
  if (s.n < 5) return '';
  const parts = [
    s.words < 9 ? 'writes very short messages, so keep replies brief and direct' : s.words > 40 ? 'writes long detailed messages, so detailed replies are fine' : 'writes medium-length messages',
    s.emoji > 0.25 ? 'uses emoji, so a light friendly tone is fine' : s.emoji < 0.03 ? 'never uses emoji, so do not use them' : '',
    s.excl > 0.4 ? 'informal and energetic' : '',
    s.code > 0.3 ? 'technical, often shares code, so skip basics' : '',
    s.voice > 0.5 ? 'mostly talks by voice, so answer in short spoken sentences' : '',
    s.fa > 0.6 ? 'writes mostly in Persian, so reply in natural conversational Persian' : '',
  ].filter(Boolean);
  return `Adapt to this user (learned from their own messages, style only): ${parts.join('; ')}.`;
}
