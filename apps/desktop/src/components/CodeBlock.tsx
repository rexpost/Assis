import { isValidElement, useEffect, useState, type ReactNode } from 'react';
import { Check, Copy } from 'lucide-react';
import { useTranslation } from 'react-i18next';

function nodeText(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(nodeText).join('');
  if (node && typeof node === 'object' && 'props' in node) return nodeText((node as { props?: { children?: ReactNode } }).props?.children);
  return '';
}

const languageLoaders = {
  javascript: () => import('highlight.js/lib/languages/javascript'),
  typescript: () => import('highlight.js/lib/languages/typescript'),
  python: () => import('highlight.js/lib/languages/python'),
  json: () => import('highlight.js/lib/languages/json'),
  bash: () => import('highlight.js/lib/languages/bash'),
  rust: () => import('highlight.js/lib/languages/rust'),
  xml: () => import('highlight.js/lib/languages/xml'),
  css: () => import('highlight.js/lib/languages/css'),
  sql: () => import('highlight.js/lib/languages/sql'),
};
const aliases: Record<string, string> = { js: 'javascript', ts: 'typescript', py: 'python', sh: 'bash', html: 'xml', rs: 'rust' };

export function CodeBlock({ children }: { children?: ReactNode }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const code = nodeText(children);
  const child = Array.isArray(children) ? children.find(isValidElement) : children;
  const rawLanguage = isValidElement<{ className?: string }>(child) ? child.props.className?.match(/language-([\w-]+)/)?.[1] : undefined;
  const language = rawLanguage ? aliases[rawLanguage] ?? rawLanguage : '';
  const [highlighted, setHighlighted] = useState<{ code: string; language: string; html: string }>();
  useEffect(() => {
    let active = true;
    const loader = languageLoaders[language as keyof typeof languageLoaders];
    if (!loader || code.length > 20000) return;
    void Promise.all([import('highlight.js/lib/core'), loader()]).then(([module, syntax]) => {
      if (!active) return;
      const hljs = module.default;
      if (!hljs.getLanguage(language)) hljs.registerLanguage(language, syntax.default);
      setHighlighted({ code, language, html: hljs.highlight(code, { language, ignoreIllegals: true }).value });
    }).catch(() => undefined);
    return () => { active = false; };
  }, [code, language]);
  const copy = async () => {
    await navigator.clipboard.writeText(nodeText(children));
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };
  return (
    <div className="code-block-wrap" dir="ltr">
      <div className="code-block-toolbar"><span>{t('codeLabel')}</span><button onClick={() => void copy()} aria-label={t('copy')}><>{copied ? <Check size={14} /> : <Copy size={14} />}{copied ? t('copied') : t('copy')}</></button></div>
      <pre>{highlighted?.code === code && highlighted.language === language ? <code className="hljs" dangerouslySetInnerHTML={{ __html: highlighted.html }} /> : children}</pre>
    </div>
  );
}
