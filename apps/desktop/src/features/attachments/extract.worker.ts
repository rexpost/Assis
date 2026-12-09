import { extractPlainText } from './filePolicy';

const scope = self as unknown as { addEventListener(type: 'message', handler: (event: MessageEvent<{ kind: 'text' | 'docx' | 'xlsx'; bytes: ArrayBuffer }>) => void): void; postMessage(value: unknown): void };
scope.addEventListener('message', async event => {
  try {
    const { kind, bytes } = event.data;
    const data = new Uint8Array(bytes);
    const result = kind === 'text'
      ? extractPlainText(data)
      : (await import('./extractOffice')).extractOffice(data, kind);
    scope.postMessage({ result });
  } catch (error) { scope.postMessage({ error: error instanceof Error && error.message === 'attachmentTooLarge' ? 'attachmentTooLarge' : 'attachmentExtractError' }); }
});
