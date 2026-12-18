import { memo, useCallback, useEffect, useRef } from 'react';
import { Virtuoso, type VirtuosoHandle } from 'react-virtuoso';
import type { ChatMessage } from '@forge-ai/core';
import { ChatMessageItem } from './ChatMessageItem';

const nearBottom = (element: HTMLElement) => element.scrollHeight - element.clientHeight - element.scrollTop <= 72;

export const ChatTimeline = memo(function ChatTimeline({ messages, retry, onEdit, onDelete }: { messages: ChatMessage[]; retry: () => void; onEdit?: (id: string, text: string) => void; onDelete?: (id: string) => void }) {
  const list = useRef<VirtuosoHandle>(null);
  const scroller = useRef<HTMLElement | null>(null);
  const following = useRef(true);
  const resumeIntent = useRef(false);
  const lastTop = useRef(0);
  const frame = useRef<number | null>(null);
  const content = useCallback((index: number, message: ChatMessage) => <div className="virtual-message"><ChatMessageItem message={message} onRetry={message.status === 'error' && index === messages.length - 1 ? retry : undefined} onEdit={onEdit && (text => onEdit(message.id, text))} onDelete={onDelete && (() => onDelete(message.id))} /></div>, [retry, messages.length, onEdit, onDelete]);

  const pause = useCallback(() => {
    following.current = false;
    resumeIntent.current = false;
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
  }, []);
  const observePosition = useCallback(() => {
    const element = scroller.current;
    if (!element) return;
    if (following.current && element.scrollTop < lastTop.current - 1 && !nearBottom(element)) pause();
    // Resize and virtualization events alone cannot turn following back on.
    if (!following.current && resumeIntent.current && nearBottom(element)) {
      following.current = true;
      resumeIntent.current = false;
    }
    lastTop.current = element.scrollTop;
  }, [pause]);
  const scheduleFollow = useCallback(() => {
    if (frame.current !== null || !following.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      const element = scroller.current;
      if (!element || !following.current) return;
      observePosition();
      if (!following.current) return;
      element.scrollTop = element.scrollHeight;
      lastTop.current = element.scrollTop;
    });
  }, [observePosition]);
  const setScroller = useCallback((element: HTMLElement | Window | null) => {
    scroller.current = element instanceof HTMLElement ? element : null;
    if (scroller.current) scroller.current.tabIndex = 0;
  }, []);
  const jump = (end: boolean) => {
    pause();
    if (end) { following.current = true; resumeIntent.current = true; }
    list.current?.scrollToIndex({ index: end ? Math.max(0, messages.length - 1) : 0, align: end ? 'end' : 'start', behavior: 'auto' });
  };
  // Keyboard opening/closing resizes the viewport: stay glued to the newest message.
  const last = messages.length - 1;
  useEffect(() => {
    const toEnd = () => {
      following.current = true;
      const run = () => { list.current?.scrollToIndex({ index: Math.max(0, last), align: 'end', behavior: 'auto' }); const element = scroller.current; if (element) element.scrollTop = element.scrollHeight; };
      requestAnimationFrame(run); setTimeout(run, 120); setTimeout(run, 350);
    };
    const viewport = window.visualViewport;
    viewport?.addEventListener('resize', toEnd);
    window.addEventListener('resize', toEnd);
    return () => { viewport?.removeEventListener('resize', toEnd); window.removeEventListener('resize', toEnd); };
  }, [last]);
  useEffect(() => () => { if (frame.current !== null) cancelAnimationFrame(frame.current); frame.current = null; }, []);
  return <div style={{ height: '100%' }} onScrollCapture={event => { if (event.target === scroller.current) observePosition(); }}
    onWheelCapture={event => { if (event.deltaY < 0) pause(); else if (event.deltaY > 0) resumeIntent.current = true; }}
    onTouchStartCapture={pause}
    onTouchEndCapture={() => { resumeIntent.current = true; }}
    onKeyDownCapture={event => {
      // Do not steal navigation keys from interactive content.
      if (event.target !== scroller.current) return;
      if (event.key === 'Home' || event.key === 'End') { event.preventDefault(); jump(event.key === 'End'); }
      else if (['ArrowUp', 'PageUp'].includes(event.key)) pause();
      else if (['ArrowDown', 'PageDown'].includes(event.key)) resumeIntent.current = true;
    }}>
    <Virtuoso className="virtual-timeline" ref={list} scrollerRef={setScroller} data={messages} computeItemKey={(_index, message) => message.id} itemContent={content}
      initialTopMostItemIndex={{ index: Math.max(0, messages.length - 1), align: 'end' }} followOutput={false}
      totalListHeightChanged={scheduleFollow} increaseViewportBy={200} />
  </div>;
});
