import { MAX_IMAGE_BYTES } from './filePolicy';

export async function normalizeImage(file: File): Promise<Blob> {
  // Decode local pixels only. Never fetch an image URL or retain EXIF metadata.
  const bitmap = await createImageBitmap(file);
  try {
    if (bitmap.width * bitmap.height > 40_000_000) throw new Error('attachmentTooLarge');
    const scale = Math.min(1, 1568 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext('2d'); if (!ctx) throw new Error('attachmentExtractError');
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error('attachmentExtractError')), 'image/jpeg', 0.82));
    canvas.width = 0; canvas.height = 0;
    if (blob.type !== 'image/jpeg' || blob.size > MAX_IMAGE_BYTES) throw new Error('attachmentTooLarge');
    return blob;
  } finally { bitmap.close(); }
}
