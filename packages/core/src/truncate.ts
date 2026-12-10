// Tool-output truncation with explicit head/tail markers. Pure and dependency-free so it can
// run in any package and be unit-tested without a runtime. Output that is cut is never silent.

export interface TruncationResult {
  text: string;
  truncated: boolean;
  omittedChars: number;
}

export function truncateOutput(input: string, maxChars: number): TruncationResult {
  if (!Number.isInteger(maxChars) || maxChars < 64) throw new RangeError('maxChars must be an integer of at least 64');
  if (input.length <= maxChars) return { text: input, truncated: false, omittedChars: 0 };
  const headChars = Math.ceil(maxChars * 0.6);
  const tailChars = maxChars - headChars;
  const omittedChars = input.length - headChars - tailChars;
  const marker = `\n[... ${omittedChars} characters omitted ...]\n`;
  return {
    text: input.slice(0, headChars) + marker + input.slice(input.length - tailChars),
    truncated: true,
    omittedChars,
  };
}
