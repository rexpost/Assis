import { classifyFile, extractPlainText, MAX_FILE_BYTES } from './filePolicy';
import type { PreparedAttachment } from './attachmentStore';

export async function prepareAttachment(file: File, visionSupported: boolean): Promise<PreparedAttachment> {
  if (!file.size || file.size > MAX_FILE_BYTES) throw new Error('attachmentTooLarge');
  const bytes = await file.arrayBuffer();
  const kind = classifyFile(file.name, file.type, new Uint8Array(bytes).subarray(0, 512));
  const name = file.name.slice(0, 200);
  const id = crypto.randomUUID();
  if (kind === 'image') {
    if (!visionSupported) throw new Error('visionRequired');
    const { normalizeImage } = await import('./imageNormalize');
    const image = await normalizeImage(file);
    return { ref: { id, name, kind: 'image', mime: 'image/jpeg', bytes: image.size }, image };
  }
  const result = kind === 'text' && bytes.byteLength <= 64 * 1024
    ? extractPlainText(new Uint8Array(bytes))
    : kind === 'pdf' ? await (await import('./pdfExtract')).extractPdf(bytes) : await new Promise<{ text: string; truncated: boolean; estimatedTokens: number }>((resolve, reject) => {
    const worker = new Worker(new URL('./extract.worker.ts', import.meta.url), { type: 'module' });
    const finish = () => { clearTimeout(timeout); worker.terminate(); };
    const timeout = setTimeout(() => { finish(); reject(new Error('attachmentExtractError')); }, 20000);
    worker.onmessage = (event: MessageEvent<{ result?: { text: string; truncated: boolean; estimatedTokens: number }; error?: string }>) => { finish(); if (event.data.result) resolve(event.data.result); else reject(new Error(event.data.error ?? 'attachmentExtractError')); };
    worker.onerror = () => { finish(); reject(new Error('attachmentExtractError')); };
    worker.postMessage({ kind, bytes }, [bytes]);
  });
  if (!result.text.trim()) throw new Error('attachmentNoText');
  return { ref: { id, name, kind: 'text', mime: 'text/plain', bytes: new TextEncoder().encode(result.text).length, truncated: result.truncated, estimatedTokens: result.estimatedTokens }, text: result.text };
}
