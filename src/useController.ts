import { useCallback, useEffect, useRef, useState } from 'react';
import type { Inputs, Status } from './types';

async function request(path: string, method = 'GET', body?: unknown) {
  const response = await fetch(`/api/${path}`, {
    method,
    credentials: 'same-origin',
    cache: 'no-store',
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Request failed. Please retry.');
  return data;
}
export function useController() {
  const [status, setStatus] = useState<Status>({ configured: false, authenticated: false });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [networkError, setNetworkError] = useState('');
  const [receivedAt, setReceivedAt] = useState<number | null>(null);
  const revision = useRef(-1);
  const writeLock = useRef(false);
  const accept = useCallback((next: Status) => {
    if (!next.authenticated) {
      revision.current = -1;
      setStatus(next);
      return;
    }
    if ((next.revision ?? 0) < revision.current) return;
    revision.current = next.revision ?? 0;
    setStatus(next);
    setReceivedAt(Date.now());
  }, []);
  const refresh = useCallback(async () => {
    try {
      accept(await request('status'));
      setNetworkError('');
    } catch {
      setNetworkError('Connection interrupted. Displayed feedback may be out of date.');
    } finally {
      setLoading(false);
    }
  }, [accept]);
  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => {
      if (!document.hidden) void refresh();
    }, 3000);
    const onFocus = () => void refresh();
    window.addEventListener('focus', onFocus);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [refresh]);
  const send = useCallback(
    async (action: string, inputs?: Inputs) => {
      if (writeLock.current) return;
      writeLock.current = true;
      setBusy(true);
      setError('');
      try {
        accept(
          await request('control', 'POST', {
            action,
            ...(inputs ? { inputs, expectedRevision: revision.current } : {}),
          }),
        );
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : 'Command failed.');
        await refresh();
      } finally {
        writeLock.current = false;
        setBusy(false);
      }
    },
    [accept, refresh],
  );
  useEffect(() => {
    if (!status.control?.owned) return;
    const timer = window.setInterval(async () => {
      if (document.hidden || writeLock.current) return;
      try {
        accept(await request('control', 'POST', { action: 'heartbeat' }));
      } catch {
        setNetworkError(
          'Control heartbeat failed. The session will expire unless the connection recovers.',
        );
      }
    }, 5000);
    return () => clearInterval(timer);
  }, [status.control?.owned, accept]);
  const login = async (password: string) => {
    await request('session', 'POST', { password });
    await refresh();
  };
  const logout = async () => {
    try {
      await request('session', 'DELETE');
      accept({ configured: true, authenticated: false });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Sign-out failed.');
    }
  };
  return {
    status,
    loading,
    busy,
    error,
    networkError,
    receivedAt,
    send,
    refresh,
    login,
    logout,
    clearError: () => setError(''),
  };
}
