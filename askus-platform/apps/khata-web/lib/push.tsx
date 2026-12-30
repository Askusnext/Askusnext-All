'use client';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { api } from './api';
import { at } from './site';
import { Button, useToast } from './ui';

const able = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const here = async () => (await navigator.serviceWorker.getRegistration(at('/')))?.pushManager.getSubscription() ?? null;
const bytes = (k: string) => Uint8Array.from(atob(k.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
/** Stops this browser from getting this person's notifications. Used when they log out. */
export async function stopPush() {
  if (!able()) return;
  const s = await here();
  if (s) { await api('POST', '/auth/push/remove', { token: s.endpoint }).catch(() => {}); await s.unsubscribe(); }
}
/** Notifications that arrive while the page is closed. The browser asks the person first, and only after they press the button. */
export function PushSwitch() {
  const toast = useToast();
  const [can, setCan] = useState<boolean | null>(null);
  useEffect(() => setCan(able()), []);
  const opts = useQuery({ queryKey: ['login-options'], queryFn: () => api<{ pushKey: string | null }>('GET', '/auth/options'), refetchInterval: false });
  const on = useQuery({ queryKey: ['push-here'], queryFn: async () => Notification.permission === 'granted' && !!(await here()), enabled: !!can, refetchInterval: false });
  const turn = useMutation<boolean, Error, boolean>({
    mutationFn: async (want) => {
      if (!want) { await stopPush(); return false; }
      if ((await Notification.requestPermission()) !== 'granted') throw new Error('Notifications are blocked for this site. Allow them in your browser settings, then try again.');
      await navigator.serviceWorker.register(at('/sw.js'));
      const reg = await navigator.serviceWorker.ready;
      const s = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(opts.data!.pushKey!) }));
      const { keys } = s.toJSON();
      await api('POST', '/auth/push', { kind: 'WEB', token: s.endpoint, keys });
      return true;
    },
    onSuccess: (now) => { toast(now ? 'This device will get notifications' : 'Notifications are off on this device'); void on.refetch(); },
    onError: (e) => toast(e.name === 'AbortError' ? 'This browser could not reach its notification service. Try again later.' : e.message, true),
  });
  if (can === null || !opts.data?.pushKey) return null;
  return <section className="mt-10 max-w-xl"><h2 className="text-lg font-semibold">Notifications on this device</h2><p className="mb-3 text-muted">{can ? 'Get new online orders, approvals and answers from support even when this page is closed.' : /iPhone|iPad/.test(navigator.userAgent) ? 'On an iPhone, first add this site to your home screen: press Share, then Add to Home Screen. Open it from there and come back here.' : 'This browser cannot show notifications while the page is closed. Try Chrome, Edge or Firefox.'}</p>
    {can && on.data !== undefined && <Button tone={on.data ? 'plain' : 'ink'} disabled={turn.isPending} onClick={() => turn.mutate(!on.data)}>{on.data ? 'Turn off notifications' : 'Turn on notifications'}</Button>}</section>;
}
