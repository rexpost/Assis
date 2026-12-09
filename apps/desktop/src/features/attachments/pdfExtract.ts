import type { PDFDocumentProxy } from 'pdfjs-dist';
import { MAX_TEXT_CHARS, boundText } from './filePolicy';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';

export async function extractPdf(bytes: ArrayBuffer) {
  const { getDocument, GlobalWorkerOptions } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  GlobalWorkerOptions.workerSrc = workerUrl;
  const task = getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, disableFontFace: true, useSystemFonts: false, stopAtErrors: true });
  let doc: PDFDocumentProxy | undefined;
  let expired = false;
  const timer = setTimeout(() => { expired = true; void task.destroy(); }, 25000);
  try {
    doc = await task.promise;
    const limit = Math.min(doc.numPages, 100);
    let text = '', truncated = doc.numPages > limit;
    for (let pageNumber = 1; pageNumber <= limit; pageNumber++) {
      if (expired) throw new Error('attachmentExtractError');
      const page = await doc.getPage(pageNumber);
      const items = (await page.getTextContent()).items;
      const part = items.map(item => 'str' in item ? item.str + (item.hasEOL ? '\n' : ' ') : '').join('');
      const remaining = MAX_TEXT_CHARS - text.length;
      if (part.length + 2 > remaining) truncated = true;
      text += ('\n\n' + part).slice(0, remaining);
      page.cleanup();
      if (text.length >= MAX_TEXT_CHARS) { if (pageNumber < limit) truncated = true; break; }
    }
    if (!text.trim()) throw new Error('attachmentNoText');
    return boundText(text.trim(), truncated);
  } finally { clearTimeout(timer); if (!expired) await task.destroy(); }
}
