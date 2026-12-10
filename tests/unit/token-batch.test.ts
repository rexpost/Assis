import { describe, expect, it, vi } from 'vitest';
import { createTokenBatch } from '../../apps/desktop/src/hooks/tokenBatch';

describe('stream token batching', () => {
  it('coalesces tokens and flushes the tail once', () => {
    vi.useFakeTimers();
    try {
      const emit = vi.fn();
      const batch = createTokenBatch(emit);
      batch.push('a'); batch.push('b');
      vi.advanceTimersByTime(49);
      expect(emit).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(emit).toHaveBeenCalledWith('ab');
      batch.push('c'); batch.flush(); batch.flush();
      vi.runAllTimers();
      expect(emit.mock.calls).toEqual([['ab'], ['c']]);
    } finally { vi.useRealTimers(); }
  });
});
