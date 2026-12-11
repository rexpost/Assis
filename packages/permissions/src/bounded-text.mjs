const encoder = new TextEncoder();
export const utf8Length = value => encoder.encode(value).byteLength;

// Keep UTF-8 bytes bounded without splitting Unicode code points. A fixed
// marker reserve leaves room for the exact number of omitted bytes.
export function boundedText(text, max = 32768) {
  if (typeof text !== 'string' || !Number.isSafeInteger(max) || max < 128) throw new Error('INVALID_LIMIT');
  const size = utf8Length(text);
  if (size <= max) return text;
  const available = max - 64;
  const headLimit = Math.floor(available * 0.6);
  const tailLimit = available - headLimit;
  let headEnd = 0;
  let headBytes = 0;
  for (const point of text) {
    const bytes = utf8Length(point);
    if (headBytes + bytes > headLimit) break;
    headBytes += bytes;
    headEnd += point.length;
  }
  let tailStart = text.length;
  let tailBytes = 0;
  while (tailStart > headEnd) {
    let next = tailStart - 1;
    const low = text.charCodeAt(next);
    if (low >= 0xDC00 && low <= 0xDFFF && next > headEnd) {
      const high = text.charCodeAt(next - 1);
      if (high >= 0xD800 && high <= 0xDBFF) next--;
    }
    const bytes = utf8Length(text.slice(next, tailStart));
    if (tailBytes + bytes > tailLimit) break;
    tailBytes += bytes;
    tailStart = next;
  }
  return `${text.slice(0, headEnd)}\n[... ${size - headBytes - tailBytes} UTF-8 bytes omitted ...]\n${text.slice(tailStart)}`;
}
