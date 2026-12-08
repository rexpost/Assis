import { useState, type ReactNode } from 'react';
import { Check, Copy } from 'lucide-react';
import { useTranslation } from 'react-i18next';

function nodeText(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(nodeText).join('');
  if (node && typeof node === 'object' && 'props' in node) return nodeText((node as { props?: { children?: ReactNode } }).props?.children);
  return '';
}

export function CodeBlock({ children }: { children?: ReactNode }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(nodeText(children));
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };
  return (
    <div className="code-block-wrap" dir="ltr">
      <div className="code-block-toolbar"><span>{t('codeLabel')}</span><button onClick={() => void copy()} aria-label={t('copy')}><>{copied ? <Check size={14} /> : <Copy size={14} />}{copied ? t('copied') : t('copy')}</></button></div>
      <pre>{children}</pre>
    </div>
  );
}
