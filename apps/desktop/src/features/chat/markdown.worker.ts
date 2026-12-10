import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkRehype from 'remark-rehype';
import rehypeSanitize from 'rehype-sanitize';

const processor = unified().use(remarkParse).use(remarkGfm).use(remarkRehype).use(rehypeSanitize);
const scope = self as unknown as { addEventListener(type: 'message', handler: (event: MessageEvent<{ id: number; text: string }>) => void): void; postMessage(value: unknown): void };
scope.addEventListener('message', async (event: MessageEvent<{ id: number; text: string }>) => {
  const { id, text } = event.data;
  try {
    const tree = await processor.run(processor.parse(text));
    scope.postMessage({ id, tree });
  } catch { scope.postMessage({ id, error: true }); }
});
