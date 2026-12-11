// Shared UTF-16 hunk policy for CLI and Android private snapshots. No I/O.
import { utf8Length } from './bounded-text.mjs';
const fail = code => { throw new Error(code); };
export function checkedEditText(value, maxBytes = 262144) {
  if (typeof value !== 'string' || value.includes('\0') || utf8Length(value) > maxBytes) fail('FILE_LIMIT');
  // Avoid String.isWellFormed(), which is unavailable on some Android WebViews.
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(++i);
      if (!(next >= 0xdc00 && next <= 0xdfff)) fail('INVALID_TEXT');
    } else if (code >= 0xdc00 && code <= 0xdfff) fail('INVALID_TEXT');
  }
  return value;
}
function boundary(value, index) {
  const code = value.charCodeAt(index);
  return index === value.length || !(code >= 0xdc00 && code <= 0xdfff);
}
export function planTextEdits(before, edits, maxBytes = 262144) {
  checkedEditText(before, maxBytes);
  if (!Array.isArray(edits) || edits.length < 1 || edits.length > 64) fail('INVALID_EDIT');
  let last = 0, replacementBytes = 0;
  return edits.map((edit, id) => {
    if (!edit || !Number.isSafeInteger(edit.start) || !Number.isSafeInteger(edit.end) || edit.start < last || edit.end < edit.start || edit.end > before.length || !boundary(before, edit.start) || !boundary(before, edit.end)) fail('INVALID_EDIT');
    last = edit.end;
    const after = checkedEditText(edit.text, maxBytes);
    replacementBytes += utf8Length(after);
    if (replacementBytes > maxBytes) fail('FILE_LIMIT');
    return { id, start: edit.start, end: edit.end, before: before.slice(edit.start, edit.end), after };
  });
}
export function applyTextHunks(before, hunks, approved, maxBytes = 262144) {
  if (!Array.isArray(approved) || new Set(approved).size !== approved.length || approved.some(id => !Number.isInteger(id) || id < 0 || id >= hunks.length)) fail('INVALID_REVIEW');
  let after = before;
  for (const hunk of [...hunks].reverse()) if (approved.includes(hunk.id)) after = after.slice(0, hunk.start) + hunk.after + after.slice(hunk.end);
  return checkedEditText(after, maxBytes);
}
// UTF-16 coordinates refer to the untruncated source. Preserve CRLF and LF;
// a range includes internal line separators, not a trailing separator.
export function textRange(text, start, count) {
  if (!Number.isSafeInteger(start) || start < 1 || !Number.isSafeInteger(count) || count < 1 || count > 1000) fail('INVALID_RANGE');
  const lines = text.split('\n');
  let startOffset = 0;
  for (let i = 0; i < Math.min(start - 1, lines.length); i++) startOffset += lines[i].length + 1;
  startOffset = Math.min(startOffset, text.length);
  const selected = lines.slice(start - 1, start - 1 + count).join('\n');
  return { start, totalLines: lines.length, startOffset, endOffset: startOffset + selected.length, text: selected };
}
