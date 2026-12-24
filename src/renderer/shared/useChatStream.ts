import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChatCompleteEvent } from '@shared/types';

let counter = 0;
export function newRequestId(prefix = 'r'): string {
  counter += 1;
  return `${prefix}-${Date.now().toString(36)}-${counter.toString(36)}`;
}

/**
 * N-06: collects streamed reply text for the request this component started (or adopted).
 * Deltas for other requests are ignored.
 */
export function useChatStream(onComplete?: (event: ChatCompleteEvent) => void) {
  const [text, setText] = useState('');
  const [active, setActive] = useState(false);
  const requestRef = useRef<string | null>(null);
  const completeRef = useRef(onComplete);
  completeRef.current = onComplete;

  useEffect(() => {
    const offDelta = window.genieAPI.onChatDelta((evt) => {
      if (evt.requestId === requestRef.current) setText((prev) => prev + evt.delta);
    });
    const offComplete = window.genieAPI.onChatComplete((evt) => {
      if (evt.requestId !== requestRef.current) return;
      completeRef.current?.(evt);
    });
    return () => {
      offDelta();
      offComplete();
    };
  }, []);

  const begin = useCallback((requestId: string = newRequestId()) => {
    requestRef.current = requestId;
    setText('');
    setActive(true);
    return requestId;
  }, []);

  const finish = useCallback(() => {
    requestRef.current = null;
    setActive(false);
    setText('');
  }, []);

  return { text, active, begin, finish };
}
