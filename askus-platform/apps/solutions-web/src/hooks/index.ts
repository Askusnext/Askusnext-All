import { useState, useEffect, useCallback } from 'react';
import { api } from '../api/mockApi';
import type { Ticket, DashboardKPIs, PaginatedResponse } from '../types';

// Generic async hook
function useAsync<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // `silent`: a background refetch (polling, or coming back to the tab) that should not flash the loading
  // skeleton over data that is already on screen — only the first load, and a userId/filter change, show it.
  const run = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError(null);
    try {
      setData(await fn());
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Error');
    } finally {
      if (!silent) setLoading(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  useEffect(() => { run(); }, [run]);
  return { data, loading, error, refetch: run };
}

// ── Dashboard ────────────────────────────────────────────────────────────────
export function useKPIs(userId?: string) {
  return useAsync<DashboardKPIs>(() => api.getKPIs(userId), [userId]);
}

export function useExpiryAlerts(days = 30, userId?: string) {
  return useAsync<Ticket[]>(() => api.getExpiryAlerts(days, userId), [days, userId]);
}

export function useMonthlyData(userId?: string) {
  return useAsync(() => api.getMonthlyData(userId), [userId]);
}

// ── Tickets ──────────────────────────────────────────────────────────────────
export function useTickets(params: { search?: string; status?: string; priority?: string; insurer?: string; ticketType?: string; excludeType?: string; createdById?: string; assignedToId?: string; page?: number; pageSize?: number; drafts?: boolean; activityDate?: string; hideClosed?: boolean }) {
  const key = JSON.stringify(params);
  return useAsync<PaginatedResponse<Ticket>>(
    () => api.getTickets(params),
    [key]
  );
}

export function useTicket(id: string) {
  const [ticket, setTicket] = useState<Ticket | null>(null);
  // Which id has been loaded: `loading` is only for the first load of a work item. A refetch after a save keeps the
  // page on screen, so the open tab and what is typed in it are not lost.
  const [loadedId, setLoadedId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const t = await api.getTicketById(id);
    // A copy, so a source that changes the same object (the mock) still redraws.
    setTicket(t ? { ...t } : t);
    setLoadedId(id);
  }, [id]);

  useEffect(() => {
    load().catch((e: unknown) => {
      // One that is gone, or that this person may not see: say so instead of loading for ever.
      if (!(e instanceof Error) || e.message !== 'Not found') throw e;
      setTicket(null);
      setLoadedId(id);
    });
  }, [load, id]);
  return { ticket, loading: loadedId !== id, refetch: load, setTicket };
}

// ── Mutations ────────────────────────────────────────────────────────────────
export function useMutation<TArgs extends unknown[], TResult>(fn: (...args: TArgs) => Promise<TResult>) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mutate = async (...args: TArgs): Promise<TResult | null> => {
    setLoading(true);
    setError(null);
    try {
      const result = await fn(...args);
      return result;
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Error');
      return null;
    } finally {
      setLoading(false);
    }
  };

  return { mutate, loading, error };
}
