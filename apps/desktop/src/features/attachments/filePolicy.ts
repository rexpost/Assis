export const MAX_FILES = 5;
export const MAX_FILE_BYTES = 12 * 1024 * 1024;
export const MAX_IMAGE_BYTES = 3 * 1024 * 1024;
export const MAX_REQUEST_BYTES = 6 * 1024 * 1024;
export const MAX_TEXT_CHARS = 24000;
export const MAX_TEXT_TOKENS = 16000;
export type FileKind = 'text' | 'pdf' | 'docx' | 'xlsx' | 'image';
const textExt = new Set(['txt','md','markdown','csv','tsv','json','jsonl','xml','yaml','yml','js','jsx','mjs','cjs','ts','tsx','py','rb','php','rs','go','java','kt','kts','c','h','cpp','hpp','cs','sql','sh','bash','ps1','html','css','scss','toml','ini','log','vue','svelte','swift','r','dart']);
const extension = (name: string) => name.toLowerCase().split('.').at(-1) ?? '';
const starts = (bytes: Uint8Array, magic: number[]) => magic.every((byte, i) => bytes[i] === byte);
export function classifyFile(name: string, mime: string, bytes: Uint8Array): FileKind {
  const ext = extension(name);
  const type = mime.toLowerCase().split(';')[0] ?? '';
  const generic = !type || type === 'application/octet-stream';
  const jpeg = starts(bytes, [0xff, 0xd8, 0xff]);
  const png = starts(bytes, [137, 80, 78, 71, 13, 10, 26, 10]);
  const webp = starts(bytes, [82, 73, 70, 70]) && starts(bytes.subarray(8), [87, 69, 66, 80]);
  if (jpeg || png || webp) {
    const expected = jpeg ? 'image/jpeg' : png ? 'image/png' : 'image/webp';
    const validExt = jpeg ? ['jpg', 'jpeg'] : png ? ['png'] : ['webp'];
    if ((!generic && type !== expected) || !validExt.includes(ext)) throw new Error('attachmentTypeError');
    return 'image';
  }
  if (ext === 'pdf' && starts(bytes, [37,80,68,70,45]) && (generic || type === 'application/pdf')) return 'pdf';
  const zip = starts(bytes, [80,75,3,4]);
  if (zip && ext === 'docx' && (generic || type === 'application/zip' || type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')) return 'docx';
  if (zip && ext === 'xlsx' && (generic || type === 'application/zip' || type === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')) return 'xlsx';
  if (textExt.has(ext) && (generic || type.startsWith('text/') || ['application/json','application/xml','application/javascript','application/x-yaml','application/x-sh','application/toml'].includes(type)) && !bytes.includes(0)) return 'text';
  throw new Error('attachmentTypeError');
}
export function boundText(text: string, alreadyTruncated = false) {
  const clipped = Array.from(text.slice(0, MAX_TEXT_CHARS)).join('').replace(/[\uD800-\uDBFF]$/, '');
  const truncated = alreadyTruncated || clipped.length < text.length;
  // Deliberately conservative approximation, not an actual provider tokenizer.
  const estimatedTokens = Math.ceil(new TextEncoder().encode(clipped).length / 3);
  return { text: clipped, truncated, estimatedTokens };
}

export function extractPlainText(bytes: Uint8Array) {
  if (bytes.includes(0)) throw new Error('attachmentTypeError');
  return boundText(
    new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  );
}
