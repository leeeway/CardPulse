import { useEffect, useRef, useState } from 'react';

export default function useRecoveryCheckpoint(enabled, snapshot, checkpoint) {
  const queue = useRef(Promise.resolve());
  const mayHaveDraft = useRef(false);
  const [result, setResult] = useState(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    // A manual save or password change can stage this snapshot before the
    // timer runs. A later cancellation still needs to clear it from disk.
    if (snapshot) mayHaveDraft.current = true;
    if (!enabled || (!snapshot && !mayHaveDraft.current)) return;
    const controller = new AbortController();
    const { signal } = controller;
    const timer = setTimeout(() => {
      queue.current = queue.current.then(async () => {
        if (signal.aborted) return;
        try {
          await checkpoint(snapshot, signal);
          if (!signal.aborted) {
            mayHaveDraft.current = Boolean(snapshot);
            setResult({ snapshot, retry, status: 'saved' });
          }
        } catch {
          if (!signal.aborted) setResult({ snapshot, retry, status: 'failed' });
        }
      });
    }, 200);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [enabled, snapshot, checkpoint, retry]);

  return {
    status:
      result?.snapshot === snapshot && result.retry === retry
        ? result.status
        : 'pending',
    retry: () => setRetry((value) => value + 1),
  };
}
