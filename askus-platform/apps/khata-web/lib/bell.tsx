'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { api } from './api';
import { Icon } from './icon';
import { locale } from './lang';
import { useShop } from './shop';
import { Dialog, Empty, Load, cx } from './ui';

interface Notes { unread: number; rows: { id: number; title: string; body: string | null; link: string | null; createdAt: string; unread: boolean }[] }
export const when = (t: string) => new Date(t).toLocaleString(locale(), { numberingSystem: 'latn', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });
export function Bell() {
  const { base } = useShop();
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const q = useQuery<Notes, Error>({ queryKey: [base, 'bell'], queryFn: () => api('GET', `${base}/notifications`), refetchInterval: 60_000 });
  const seen = useMutation({ mutationFn: () => api('POST', `${base}/notifications/seen`) });
  const n = q.data?.unread ?? 0;
  const close = () => { setOpen(false); void client.invalidateQueries({ queryKey: [base, 'bell'] }); };
  return <><button type="button" onClick={() => { setOpen(true); if (n) seen.mutate(); }} aria-label={n ? `Notifications, ${n} new` : 'Notifications'} className="relative grid size-11 shrink-0 cursor-pointer place-items-center rounded-lg border border-line bg-white text-muted hover:border-muted/50"><Icon name="bell" />{n > 0 && <span aria-hidden className="absolute -top-1.5 -right-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-marigold px-1 text-sm font-semibold text-body">{n}</span>}</button>
    {open && <Dialog side title="Notifications" onClose={close}><Load q={q}>{q.data?.rows.length ? <ul>{q.data.rows.map((r) => { const body = <><span className={cx('block', r.unread ? 'font-semibold' : 'font-medium')}>{r.unread && <i aria-hidden className="mr-2 inline-block size-2 rounded-full bg-marigold" />}{r.title}</span>{r.body && <span className="block text-[15px]">{r.body}</span>}<span className="block text-sm text-muted">{when(r.createdAt)}</span></>; return <li key={r.id} className="border-b border-line">{r.link ? <Link href={r.link} onClick={close} className="block py-3 hover:bg-paper">{body}</Link> : <div className="py-3">{body}</div>}</li>; })}</ul>
      : <Empty title="Nothing yet">New online orders, reminders to send and your evening summary show here.</Empty>}</Load></Dialog>}</>;
}
