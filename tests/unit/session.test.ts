import { describe, expect, it } from 'vitest';
import { titleFromFirstMessage } from '@forge-ai/core';

describe('session title helper', () => {
  it('normalizes whitespace', () => {
    expect(titleFromFirstMessage('  Fix   the\n   parser  ')).toBe('Fix the parser');
  });
  it('truncates long titles', () => {
    expect(titleFromFirstMessage('A'.repeat(60))).toHaveLength(46);
  });
  it('returns a fallback for empty content', () => {
    expect(titleFromFirstMessage('   ')).toBe('New chat');
  });
});
