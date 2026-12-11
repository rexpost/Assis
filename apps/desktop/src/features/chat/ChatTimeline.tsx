import { memo, useCallback, useEffect, useRef } from 'react';
import { Virtuoso } from 'react-virtuoso';
import type { ChatMessage } from '@forge-ai/core';
import { ChatMessageItem } from './ChatMessageItem';

const nearBottom = (element: HTMLElement) => element.scrollHeight - element.clientHeight - element.scrollTop <= 72;

export const ChatTimeline = memo(function ChatTimeline({ messages, retry }: { messages: ChatMessage[]; retry: () => void }) {
  const scroller = useRef<HTMLElement | null>(null);
  const following = useRef(true);
  const lastTop = useRef(0);
  const frame = useRef<number | null>(null);
  const content = useCallback((index: number, message: ChatMessage) => <div className="virtual-message"><ChatMessageItem message={message} onRetry={message.status === 'error' && index === messages.length - 1 ? retry : undefined} /></div>, [retry, messages.length]);

  const observePosition = useCallback(() => {
    const element = scroller.current;
    if (!element) return;
    if (nearBottom(element)) following.current = true;
    else if (element.scrollTop < lastTop.current - 1) following.current = false;
    lastTop.current = element.scrollTop;
  }, []);
  const cancelFollow = useCallback(() => {
    following.current = false;
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
  }, []);
  const scheduleFollow = useCallback(() => {
    if (frame.current !== null || !following.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      const element = scroller.current;
      if (!element) return;
      // A user scroll may precede the browser's queued scroll event.
      observePosition();
      if (!following.current) return;
      element.scrollTop = element.scrollHeight;
      lastTop.current = element.scrollTop;
    });
  }, [observePosition]);
  const setScroller = useCallback((element: HTMLElement | Window | null) => {
    scroller.current = element instanceof HTMLElement ? element : null;
  }, []);
  useEffect(() => () => { if (frame.current !== null) cancelAnimationFrame(frame.current); frame.current = null; }, []);
  return <div style={{ height: '100%' }} onScrollCapture={event => { if (event.target === scroller.current) observePosition(); }}
    onWheelCapture={event => { if (event.deltaY < 0) cancelFollow(); }}
    onTouchStartCapture={cancelFollow}
    onKeyDownCapture={event => { if (['ArrowUp', 'PageUp', 'Home'].includes(event.key)) cancelFollow(); }}>
    <Virtuoso className="virtual-timeline" scrollerRef={setScroller} data={messages} computeItemKey={(_index, message) => message.id} itemContent={content}
      initialTopMostItemIndex={{ index: Math.max(0, messages.length - 1), align: 'end' }} followOutput={false}
      totalListHeightChanged={scheduleFollow} increaseViewportBy={200} />
  </div>;
});
