import { memo, useCallback, useRef } from 'react';
import { Virtuoso, type VirtuosoHandle } from 'react-virtuoso';
import type { ChatMessage } from '@forge-ai/core';
import { ChatMessageItem } from './ChatMessageItem';

export const ChatTimeline = memo(function ChatTimeline({ messages, retry }: { messages: ChatMessage[]; retry: () => void }) {
  const list = useRef<VirtuosoHandle>(null);
  const atBottom = useRef(true);
  const content = useCallback((index: number, message: ChatMessage) => <div className="virtual-message"><ChatMessageItem message={message} onRetry={message.status === 'error' && index === messages.length - 1 ? retry : undefined} /></div>, [retry, messages.length]);
  return <Virtuoso className="virtual-timeline" ref={list} data={messages} computeItemKey={(_index, message) => message.id} itemContent={content}
    initialTopMostItemIndex={{ index: Math.max(0, messages.length - 1), align: 'end' }} followOutput="auto" atBottomThreshold={72}
    atBottomStateChange={value => { atBottom.current = value; }} totalListHeightChanged={() => { if (atBottom.current) list.current?.autoscrollToBottom(); }} increaseViewportBy={200} />;
});
