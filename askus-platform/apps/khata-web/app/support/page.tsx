'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { type FormEvent, useEffect, useState } from 'react';
import { ApiError, api, session } from '@/lib/api';
import { when } from '@/lib/bell';
import { Brand } from '@/lib/brand';
import { Shown } from '@/lib/photo';
import { Talk } from '@/lib/talk';
import { TOPIC, type Ticket } from '@/lib/types';
import { Back, Button, Empty, Field, Load, Tabs, Tag, Textarea, useToast } from '@/lib/ui';
import { at } from '@/lib/site';

type Show = 'OPEN' | 'ANSWERED' | 'CLOSED';
/** For the people of Askus who answer. The server refuses everyone else, so this page shows them nothing. */
export default function Support() {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [show, setShow] = useState<Show>('OPEN');
  const [id, setId] = useState<string | null>(null);
  useEffect(() => { if (!session.get()) router.replace('/login'); else { setId(new URLSearchParams(location.search).get('id')); setReady(true); } }, [router]);
  const q = useQuery<Ticket[], ApiError>({ queryKey: ['desk', show], queryFn: () => api('GET', `/support/tickets?status=${show}`), enabled: ready });
  return <main className="mx-auto min-h-dvh max-w-3xl bg-white px-5 py-6 sm:my-4 sm:min-h-0 sm:rounded-2xl sm:px-8 sm:shadow-page"><div className="mb-6"><Brand href="/app" /></div>
    {id ? <One id={id} back={() => { setId(null); history.replaceState(null, '', at('/support')); }} /> : <><h1 className="mb-4 text-[26px] font-semibold">Questions from shops</h1><Tabs label="Show" value={show} onChange={setShow} options={[['OPEN', 'To answer'], ['ANSWERED', 'Answered'], ['CLOSED', 'Closed']]} />
      <div className="pt-3"><Load q={{ ...q, isPending: q.isPending && !q.error }}>{q.data?.length ? <ul className="border-b border-line">{q.data.map((t) => <li key={t.id} className="border-t border-line first:border-t-0"><button type="button" onClick={() => setId(t.id)} className="flex w-full cursor-pointer items-center justify-between gap-4 px-1 py-3 text-left hover:bg-paper/60"><span className="min-w-0"><span className="block truncate font-medium">{t.subject}</span><span className="block text-sm text-muted">Number {t.ticketNo}, {t.shopName}, {when(t.updatedAt)}</span></span><Tag waits={t.topic === 'PROBLEM' || t.topic === 'MONEY'}>{TOPIC[t.topic]}</Tag></button></li>)}</ul> : <Empty title={show === 'OPEN' ? 'Every question is answered' : 'Nothing here'} />}</Load></div></>}</main>;
}
function One({ id, back }: { id: string; back: () => void }) {
  const toast = useToast();
  const client = useQueryClient();
  const [text, setText] = useState('');
  const q = useQuery<Ticket, ApiError>({ queryKey: ['desk', 'one', id], queryFn: () => api('GET', `/support/tickets/${id}`) });
  const after = (say: string) => async () => { toast(say); setText(''); await client.invalidateQueries({ queryKey: ['desk'] }); };
  const fail = (e: ApiError) => toast(e.message, true);
  const send = useMutation<unknown, ApiError>({ mutationFn: () => api('POST', `/support/tickets/${id}/messages`, { text }), onSuccess: after('Answer sent'), onError: fail });
  const close = useMutation<unknown, ApiError>({ mutationFn: () => api('POST', `/support/tickets/${id}/close`), onSuccess: after('Closed'), onError: fail });
  const t = q.data;
  return <><Back onClick={back}>All questions</Back><Load q={q}>{t && <div className="space-y-5"><div><h1 className="text-[26px] leading-tight font-semibold">{t.subject}</h1><p className="text-muted">Number {t.ticketNo}, {TOPIC[t.topic].toLowerCase()}. {t.byName} of {t.shopName}{t.byMobile && <>, <a className="underline" href={`tel:${t.byMobile}`}>{t.byMobile}</a></>}</p></div>
    <Talk mine="support" messages={t.messages!} file={(f) => <Shown path={`/support/tickets/${id}/files/${f}`} className="max-h-80 rounded-lg" />} />
    <form className="space-y-3 border-t border-line pt-4" onSubmit={(e: FormEvent) => { e.preventDefault(); send.mutate(); }}><Field label="Your answer" hint="Never ask a shop for its login code, PIN or password"><Textarea required maxLength={4000} value={text} onChange={(e) => setText(e.target.value)} /></Field><div className="flex gap-2"><Button type="submit" disabled={!text.trim() || send.isPending}>{send.isPending ? 'Sending…' : 'Send answer'}</Button>{t.status !== 'CLOSED' && <Button tone="plain" disabled={close.isPending} onClick={() => close.mutate()}>Close</Button>}</div></form></div>}</Load></>;
}
