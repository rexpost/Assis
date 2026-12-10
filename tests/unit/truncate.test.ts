import { describe, expect, it } from 'vitest';
import { truncateOutput } from '@forge-ai/core';

describe('tool output truncation', () => {
  it('returns short output unchanged', () => {
    expect(truncateOutput('hello', 100)).toEqual({ text: 'hello', truncated: false, omittedChars: 0 });
  });

  it('keeps head and tail and reports the omitted count in a marker', () => {
    const input = 'a'.repeat(500) + 'b'.repeat(500);
    const result = truncateOutput(input, 200);
    expect(result.truncated).toBe(true);
    expect(result.text).toContain(`[... ${result.omittedChars} characters omitted ...]`);
    expect(result.text.startsWith('a')).toBe(true);
    expect(result.text.endsWith('b')).toBe(true);
    expect(result.omittedChars).toBe(1000 - 120 - 80);
  });

  it('rejects unusable limits', () => {
    expect(() => truncateOutput('x', 10)).toThrow(RangeError);
    expect(() => truncateOutput('x', 100.5)).toThrow(RangeError);
  });
});
