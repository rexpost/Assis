import { lazy, memo, Suspense } from 'react';
import { RotateCcw, User } from 'lucide-react';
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

export const ChatMessageItem = memo(function ChatMessageItem({ message, onRetry }: { message: ChatMessage; onRetry?: () => void }) {
  const { t } = useTranslation();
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
            {message.content ? message.status === 'streaming' ? <div className="stream-text" dir="auto">{message.content}</div> : <Suspense fallback={<div className="stream-text" dir="auto">{message.content}</div>}><MarkdownBody text={message.content} /></Suspense> : message.status === 'streaming' ? <span className="typing-indicator"><i /><i /><i /></span> : message.attachments?.length ? null : <span className="muted">{t('emptyResponse')}</span>}
          </div>
        )}
        {message.usage && <div className="usage-line">{t('tokenUsage')}: {usePersianDigits ? new Intl.NumberFormat('fa-IR').format(message.usage.totalTokens ?? ((message.usage.inputTokens ?? 0) + (message.usage.outputTokens ?? 0))) : (message.usage.totalTokens ?? ((message.usage.inputTokens ?? 0) + (message.usage.outputTokens ?? 0)))} {t('tokenUnit')}{message.usage.cost !== undefined ? ` · ${t('cost')}: ${formatCost(message.usage.cost, message.usage.currency)}` : ''}{message.usage.cacheReadTokens ? ` · ${t('cacheReadTokens')}: ${message.usage.cacheReadTokens}` : ''}{message.usage.cacheCreationTokens ? ` · ${t('cacheCreationTokens')}: ${message.usage.cacheCreationTokens}` : ''}</div>}
      </div>
    </article>
  );
});
