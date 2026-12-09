/** Accumulate text and flush no more often than one animation frame after 50 ms.
 * Completion, abort and error explicitly flush the remaining text. */
export function createTokenBatch(flushText: (text: string) => void, interval = 50) {
  let pending = '';
  let timer: ReturnType<typeof setTimeout> | undefined;
  let frame: number | undefined;
  const flush = () => {
    if (timer !== undefined) clearTimeout(timer);
    if (frame !== undefined && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame);
    timer = undefined;
    frame = undefined;
    const text = pending;
    pending = '';
    if (text) flushText(text);
  };
  return {
    push(text: string) {
      pending += text;
      if (timer !== undefined || frame !== undefined) return;
      timer = setTimeout(() => {
        timer = undefined;
        if (typeof requestAnimationFrame === 'function' && typeof document !== 'undefined' && !document.hidden) {
          frame = requestAnimationFrame(flush);
          // Do not strand text if visibility changes before the frame.
          timer = setTimeout(flush, 100);
        } else flush();
      }, interval);
    },
    flush,
  };
}
