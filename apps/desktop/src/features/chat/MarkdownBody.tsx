import { memo, useEffect, useMemo, useState } from 'react';
import { Fragment, jsx, jsxs } from 'react/jsx-runtime';
import { toJsxRuntime } from 'hast-util-to-jsx-runtime';
import { CodeBlock } from '../../components/CodeBlock';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeSanitize from 'rehype-sanitize';

type Tree = Parameters<typeof toJsxRuntime>[0];
let worker: Worker | undefined;
let nextId = 0;
const inflight = new Map<number, (tree: Tree | null) => void>();
const cache = new Map<string, Promise<Tree | null>>();
let cachedChars = 0;
export function clearMarkdownCache() { cache.clear(); cachedChars = 0; }
function parseMarkdown(text: string): Promise<Tree | null> {
  const existing = cache.get(text);
  if (existing) { cache.delete(text); cache.set(text, existing); return existing; }
  const parsed = new Promise<Tree | null>(resolve => {
    if (text.length > 200_000 || typeof Worker === 'undefined') { resolve(null); return; }
    try {
      if (!worker) {
        worker = new Worker(new URL('./markdown.worker.ts', import.meta.url), { type: 'module' });
        worker.onmessage = (event: MessageEvent<{ id: number; tree?: Tree }>) => {
          inflight.get(event.data.id)?.(event.data.tree ?? null);
          inflight.delete(event.data.id);
        };
        worker.onerror = () => {
          for (const finish of inflight.values()) finish(null);
          inflight.clear(); worker?.terminate(); worker = undefined;
        };
      }
      const id = ++nextId;
      inflight.set(id, resolve);
      worker.postMessage({ id, text });
      setTimeout(() => { if (inflight.delete(id)) resolve(null); }, 4000);
    } catch { resolve(null); }
  });
  if (text.length <= 200_000) {
    cache.set(text, parsed); cachedChars += text.length;
    while (cache.size > 128 || cachedChars > 1_000_000) {
      const key = cache.keys().next().value;
      if (key === undefined) break;
      cache.delete(key); cachedChars -= key.length;
    }
  }
  return parsed;
}
export const MarkdownBody = memo(function MarkdownBody({ text }: { text: string }) {
  const [parsed, setParsed] = useState<{ text: string; tree: Tree | null }>();
  useEffect(() => {
    let active = true;
    void parseMarkdown(text).then(tree => { if (active) setParsed({ text, tree }); });
    return () => { active = false; };
  }, [text]);
  const rendered = useMemo(() => {
    if (parsed?.text !== text || !parsed.tree) return null;
    try {
      return toJsxRuntime(parsed.tree, {
        Fragment, jsx, jsxs,
        components: {
          pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
          a: ({ href, children }) => <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>,
          // Model-supplied image links must not cause invisible external requests.
          img: ({ alt }) => <span>{alt}</span>,
        },
      });
    } catch { return null; }
  }, [parsed, text]);
  if (rendered) return rendered;
  // Worker startup or a structured-clone/render failure must not permanently
  // downgrade a completed message to raw Markdown. Keep the same sanitized
  // rendering and prevent externally hosted images from loading.
  if (parsed?.text === text && text.length <= 200_000) {
    return <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeSanitize]}
      components={{
        pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
        a: ({ href, children }) => <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>,
        img: ({ alt }) => <span>{alt}</span>,
      }}>{text}</ReactMarkdown>;
  }
  return <div className="stream-text" dir="auto">{text}</div>;
});
