import { lazy, memo, Suspense, useState } from 'react';
import { Check, Copy, Download, Pencil, RotateCcw, Trash2, User } from 'lucide-react';
import { getVideo } from '../video/videoMaker';
import { LogoA } from '../../components/LogoA';
import { useTranslation } from 'react-i18next';
import type { ChatMessage } from '@forge-ai/core';
import { useAppStore } from '../../store';
const MarkdownBody = lazy(() => import('./MarkdownBody').then(module => ({ default: module.MarkdownBody })));

function formatCost(cost: number, currency?: string): string {
  if (currency && /^[A-Z]{3}$/.test(currency)) return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(cost);
  return `${cost.toFixed(5)}${currency ? ` ${currency}` : ''}`;
}

const errorKeys: Record<string, string> = {
  secretKeyInvalidated: 'secretKeyInvalidated', secretAuthenticationFailed: 'secretAuthenticationFailed', secretStorageUnavailable: 'secretStorageUnavailable',
  network: 'errorNetworkCors', timeout: 'errorTimeout', unauthorized: 'errorUnauthorized',
  rate_limit: 'errorRateLimit', invalid_request: 'errorInvalidRequest', http_error: 'errorHttp',
  malformed_response: 'errorMalformed', unsupported: 'errorUnsupported', vision_unsupported: 'visionRequired', attachment_unavailable: 'attachmentUnavailable',
};

export const ChatMessageItem = memo(function ChatMessageItem({ message, onRetry, onEdit, onDelete }: { message: ChatMessage; onRetry?: () => void; onEdit?: (text: string) => void; onDelete?: () => void }) {
  const { t } = useTranslation();
  const [editing, setEditing] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const videoIds = Array.from(message.content.matchAll(/\[\[video:([\w-]+)\]\]/g), match => match[1]!);
  const body = videoIds.length ? message.content.replace(/\s*\[\[video:[\w-]+\]\]/g, '') : message.content;
  const copy = () => { void navigator.clipboard?.writeText(message.content).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }).catch(() => undefined); };
  const usePersianDigits = useAppStore((state) => state.settings.usePersianDigits);
  const isUser = message.role === 'user';
  return (
    <article className={`message-row ${isUser ? 'message-user' : 'message-assistant'}`}>
      <div className={`message-avatar ${isUser ? 'avatar-user' : 'avatar-assistant'}`}>{isUser ? <User size={17} /> : <LogoA size={17} />}</div>
      <div className="message-content">
        <div className="message-author">{isUser ? t('you') : t('assistant')}</div>
        {message.attachments?.length ? <div className="attachment-message-list">{message.attachments.map(item => <span key={item.id} dir="auto">{item.name}{item.truncated ? ` · ${t('attachmentTruncated')}` : ''}</span>)}</div> : null}
        {message.status === 'error' && message.content && <div className="stream-text" dir="auto">{message.content}</div>}
        {message.status === 'error' ? (
          <div className="message-error"><div className="message-error-copy"><span>{t(errorKeys[message.errorCode ?? ''] ?? 'unknownError')}</span>{message.errorMessage && <small dir="ltr">{message.errorMessage}</small>}</div>{onRetry && <button onClick={onRetry}><RotateCcw size={14} />{t('retry')}</button>}</div>
        ) : (
          <div className="markdown-body">
            {body ? message.status === 'streaming' ? <div className="stream-text" dir="auto">{body}</div> : <Suspense fallback={<div className="stream-text" dir="auto">{body}</div>}><MarkdownBody text={body} /></Suspense> : message.status === 'streaming' ? <span className="typing-indicator"><i /><i /><i /></span> : message.attachments?.length || videoIds.length ? null : <span className="muted">{t('emptyResponse')}</span>}
          </div>
        )}
        {videoIds.map(id => { const video = getVideo(id); return video ? <div key={id} className="video-result"><video src={video.url} controls playsInline /><a className="video-download" href={video.url} download={video.name}><Download size={13} />{video.name}</a></div> : <div key={id} className="muted">{t('videoUnavailable')}</div>; })}
        {isUser && editing === null && message.status !== 'streaming' && <div className="message-actions">
          <button type="button" onClick={copy} title={t('copy')} aria-label={t('copy')}>{copied ? <Check size={13} /> : <Copy size={13} />}</button>
          {onEdit && <button type="button" onClick={() => setEditing(message.content)} title={t('edit')} aria-label={t('edit')}><Pencil size={13} /></button>}
          {onDelete && <button type="button" onClick={onDelete} title={t('delete')} aria-label={t('delete')}><Trash2 size={13} /></button>}
        </div>}
        {isUser && editing !== null && <div className="message-edit"><textarea dir="auto" value={editing} autoFocus onChange={event => setEditing(event.target.value)} /><div className="message-actions"><button type="button" onClick={() => { const text = editing.trim(); setEditing(null); if (text) onEdit?.(text); }}>{t('save')}</button><button type="button" onClick={() => setEditing(null)}>{t('cancel')}</button></div></div>}
        {message.usage && <div className="usage-line">{t('tokenUsage')}: {usePersianDigits ? new Intl.NumberFormat('fa-IR').format(message.usage.totalTokens ?? ((message.usage.inputTokens ?? 0) + (message.usage.outputTokens ?? 0))) : (message.usage.totalTokens ?? ((message.usage.inputTokens ?? 0) + (message.usage.outputTokens ?? 0)))} {t('tokenUnit')}{message.usage.cost !== undefined ? ` · ${t('cost')}: ${formatCost(message.usage.cost, message.usage.currency)}` : ''}{message.usage.cacheReadTokens ? ` · ${t('cacheReadTokens')}: ${message.usage.cacheReadTokens}` : ''}{message.usage.cacheCreationTokens ? ` · ${t('cacheCreationTokens')}: ${message.usage.cacheCreationTokens}` : ''}</div>}
      </div>
    </article>
  );
});
