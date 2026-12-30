import { useEffect, useRef, useState } from 'react';

/**
 * Dual-mode live sync:
 * - 'sse': EventSource push (persistent local/VPS Node server)
 * - 'poll': Lightweight visibility-aware /api/pulse polling (Vercel + Upstash Redis)
 */
export function useEventStream(onRefresh, enabled = true, mode = 'poll') {
  const cbRef = useRef(onRefresh);
  cbRef.current = onRefresh;
  const lastPulseKeyRef = useRef('');
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    if (!enabled) return undefined;
    let closed = false;

    if (mode === 'sse') {
      let source = null;
      let retryTimer = null;
      let jitterTimer = null;

      const triggerRefresh = (payload, immediate = false) => {
        if (jitterTimer) clearTimeout(jitterTimer);
        if (immediate) {
          cbRef.current?.(payload);
          return;
        }
        jitterTimer = setTimeout(() => cbRef.current?.(payload), Math.floor(Math.random() * 200));
      };

      const connect = () => {
        if (closed) return;
        try {
          source = new EventSource('/api/events');
          source.onopen = () => setConnected(true);
          source.onmessage = (evt) => {
            try {
              const msg = JSON.parse(evt.data);
              if (msg?.type === 'refresh') {
                const immediate =
                  msg.reason === 'timer_ended' || msg.reason === 'results_approved' || msg.reason === 'timer_start';
                triggerRefresh(msg, immediate);
              }
            } catch {
              // ignore keepalive parse errors
            }
          };
          source.onerror = () => {
            setConnected(false);
            if (source) {
              source.close();
              source = null;
            }
            if (!closed) retryTimer = setTimeout(connect, 2500);
          };
        } catch {
          setConnected(false);
          retryTimer = setTimeout(connect, 3500);
        }
      };

      connect();
      return () => {
        closed = true;
        if (retryTimer) clearTimeout(retryTimer);
        if (jitterTimer) clearTimeout(jitterTimer);
        if (source) source.close();
      };
    }

    // Serverless-safe /api/pulse polling (reads only tiny gfd:meta key on Upstash Redis)
    let pollTimer = null;
    const pollOnce = async () => {
      if (closed) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      try {
        const res = await fetch('/api/pulse', { cache: 'no-store', credentials: 'same-origin' });
        if (!res.ok) throw new Error('pulse failed');
        const pulse = await res.json();
        if (closed) return;
        setConnected(true);
        const key = `${pulse.seq}|${pulse.phase}|${pulse.timer?.status}|${pulse.timer?.endsAt || ''}|${pulse.resultsApproved}`;
        if (lastPulseKeyRef.current && key !== lastPulseKeyRef.current) {
          cbRef.current?.(pulse);
        }
        lastPulseKeyRef.current = key;
      } catch {
        if (!closed) setConnected(false);
      }
    };

    const schedule = () => {
      if (closed) return;
      const jitter = Math.floor(Math.random() * 450);
      pollTimer = setTimeout(async () => {
        await pollOnce();
        schedule();
      }, 2500 + jitter);
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        pollOnce();
      }
    };

    pollOnce();
    schedule();
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      closed = true;
      if (pollTimer) clearTimeout(pollTimer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [enabled, mode]);

  return { connected };
}

/**
 * Computes a smooth, drift-free remaining millisecond countdown
 * synchronized against serverNow offset.
 */
export function useSyncedCountdown(timer, serverOffsetMs = 0) {
  const [remainingMs, setRemainingMs] = useState(timer?.remainingMs ?? 300_000);

  useEffect(() => {
    if (!timer) return undefined;
    if (timer.status !== 'running' || !timer.endsAt) {
      setRemainingMs(timer.remainingMs ?? 0);
      return undefined;
    }

    const update = () => {
      const approxServerNow = Date.now() + serverOffsetMs;
      setRemainingMs(Math.max(0, timer.endsAt - approxServerNow));
    };
    update();
    const id = setInterval(update, 200);
    return () => clearInterval(id);
  }, [timer?.status, timer?.endsAt, timer?.remainingMs, serverOffsetMs]);

  return remainingMs;
}
