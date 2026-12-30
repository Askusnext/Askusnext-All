'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, useContext } from 'react';
import { ApiError, api } from './api';
import type { Permission, Shop } from './types';
import { useToast } from './ui';

interface Ctx { shop: Shop; shops: Shop[]; choose: (id: string) => void }
export const ShopContext = createContext<Ctx | null>(null);

export function useShop() {
  const c = useContext(ShopContext)!;
  return { ...c, base: `/businesses/${c.shop.id}`, can: (p: Permission | 'owner') => (p === 'owner' ? c.shop.role === 'OWNER' : c.shop.permissions.includes(p)) };
}
/** Reads from the current shop. `path` null means wait. */
export function useGet<T>(path: string | null) {
  const { base } = useShop();
  return useQuery<T, ApiError>({ queryKey: [base, path], queryFn: () => api<T>('GET', base + path), enabled: path !== null, placeholderData: (prev, q) => (q?.queryKey[0] === base && String(q.queryKey[1]).split('?')[0] === path?.split('?')[0] ? prev : undefined) });
}
/** Writes to the current shop, then refreshes everything shown, because one entry can change balances, cash and stock. */
export function useSave<V, R = unknown>(run: (v: V, call: <T = R>(method: string, path: string, body?: unknown) => Promise<T>) => Promise<R>, done?: { say?: string; then?: (r: R) => void; /** Answers true when the page deals with the refusal itself. */ refused?: (e: ApiError) => boolean }) {
  const { base } = useShop();
  const client = useQueryClient();
  const toast = useToast();
  return useMutation<R, ApiError, V>({
    mutationFn: (v) => run(v, (m, p, b) => api(m, base + p, b)),
    onSuccess: async (r) => { await client.invalidateQueries({ queryKey: [base] }); if (done?.say) toast(done.say); done?.then?.(r); },
    onError: (e) => { if (!done?.refused?.(e)) toast(e.message, true); },
  });
}
