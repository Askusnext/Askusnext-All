'use client';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { api } from '@/lib/api';
import { when } from '@/lib/bell';
import { Icon } from '@/lib/icon';
import { Picture, usePhoto } from '@/lib/photo';
import { useGet, useSave } from '@/lib/shop';
import { Talk } from '@/lib/talk';
import { TOPIC, type Ticket } from '@/lib/types';
import { Button, Dialog, Empty, Field, Input, Load, PageHead, SearchInput, Select, Tag, Textarea, btn } from '@/lib/ui';

const STATE: Record<Ticket['status'], [string, boolean]> = { OPEN: ['Askus will answer', false], ANSWERED: ['Answered', true], CLOSED: ['Closed', false] };
export default function Help() {
  const router = useRouter();
  const id = useSearchParams().get('id');
  const [search, setSearch] = useState('');
  const [asking, setAsking] = useState(false);
  const help = useQuery<{ topic: string; q: string; a: string }[], Error>({ queryKey: ['help'], queryFn: () => api('GET', '/public/help'), staleTime: 3_600_000, refetchInterval: false });
  const me = useQuery({ queryKey: ['me'], queryFn: () => api<{ support: boolean }>('GET', '/auth/me') });
  const tickets = useGet<Ticket[]>('/tickets');
  const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const hits = (help.data ?? []).filter((h) => words.every((w) => `${h.topic} ${h.q} ${h.a}`.toLowerCase().includes(w)));
  return <div className="max-w-3xl"><PageHead title="Help">{me.data?.support && <Link href="/support" className={btn('plain')}>Support desk</Link>}<Button onClick={() => setAsking(true)}>Ask Askus</Button></PageHead>
    {!!tickets.data?.length && <section className="mb-8"><h2 className="mb-1 text-lg font-semibold">Your questions</h2><ul className="border-b border-line">{tickets.data.map((t) => <li key={t.id} className="border-t border-line"><Link href={`/app/help?id=${t.id}`} scroll={false} className="flex items-center justify-between gap-4 py-3 hover:underline"><span className="min-w-0"><span className="block truncate font-medium">{t.subject}</span><span className="block text-sm text-muted">Number {t.ticketNo}, {when(t.updatedAt)}{t.byName && `, ${t.byName}`}</span></span><Tag waits={STATE[t.status][1]}>{STATE[t.status][0]}</Tag></Link></li>)}</ul></section>}
    <section><h2 className="mb-3 text-lg font-semibold">Common questions</h2><SearchInput aria-label="Search help" placeholder="Search, like coupon or barcode" value={search} onChange={(e) => setSearch(e.target.value)} className="mb-3" />
      <Load q={help}>{hits.length ? <div className="border-b border-line">{hits.map((h) => <details key={h.q} open={hits.length <= 2} className="group border-t border-line"><summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-3 font-medium [&::-webkit-details-marker]:hidden">{h.q}<Icon name="down" className="text-muted transition-transform group-open:rotate-180" /></summary><p className="max-w-[65ch] pb-4">{h.a}</p></details>)}</div>
        : <Empty title="No answer here for that" action={<Button onClick={() => setAsking(true)}>Ask Askus</Button>}>Write to us and a person will answer you.</Empty>}</Load></section>
    {asking && <Dialog title="Ask Askus" onClose={() => setAsking(false)}><Ask done={(t) => { setAsking(false); router.push(`/app/help?id=${t.id}`, { scroll: false }); }} /></Dialog>}
    {id && <Dialog side title="Your question" onClose={() => router.push('/app/help', { scroll: false })}><One key={id} id={id} /></Dialog>}</div>;
}
function Ask({ done }: { done: (t: Ticket) => void }) {
  const [v, setV] = useState({ topic: 'HELP' as Ticket['topic'], subject: '', text: '' });
  const photo = usePhoto(null);
  const send = useSave<void, Ticket>(async (_, call) => call('POST', '/tickets', { ...v, fileId: await photo.upload() }), { say: 'Sent. You get a notification when we answer.', then: done });
  return <form className="space-y-4" onSubmit={(e: FormEvent) => { e.preventDefault(); send.mutate(); }}><Field label="It is about"><Select value={v.topic} onChange={(e) => setV({ ...v, topic: e.target.value as Ticket['topic'] })}>{Object.entries(TOPIC).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
    <Field label="In a few words"><Input required autoFocus minLength={3} maxLength={120} placeholder="My bill shows the wrong GST" value={v.subject} onChange={(e) => setV({ ...v, subject: e.target.value })} /></Field><Field label="Tell us more" hint="Never write a login code, PIN or password here. We never ask for them."><Textarea required maxLength={4000} value={v.text} onChange={(e) => setV({ ...v, text: e.target.value })} /></Field><Field label="Picture of the screen">{photo.input}</Field>
    <Button type="submit" className="w-full" busy={send.isPending}>Send</Button><p className="text-sm text-muted">Askus sees this message, your shop’s name and your number. We do not see your khata or bills.</p></form>;
}
function One({ id }: { id: string }) {
  const q = useGet<Ticket>(`/tickets/${id}`);
  const [text, setText] = useState('');
  const photo = usePhoto(null);
  const [n, setN] = useState(0);
  const send = useSave<void>(async (_, call) => call('POST', `/tickets/${id}/messages`, { text, fileId: await photo.upload() }), { say: 'Sent', then: () => { setText(''); setN(n + 1); void photo.hold(null); } });
  const close = useSave<void>((_, call) => call('POST', `/tickets/${id}/close`), { say: 'Closed. Write here to open it again.' });
  const t = q.data;
  return <Load q={q}>{t && <div className="space-y-5"><div><p className="text-lg font-semibold">{t.subject}</p><p className="flex items-center gap-2 text-[15px] text-muted">Number {t.ticketNo}<Tag waits={STATE[t.status][1]}>{STATE[t.status][0]}</Tag></p></div><Talk mine="shop" messages={t.messages!} file={(f) => <Picture id={f} className="max-h-48 rounded-lg" />} />
    <form className="space-y-3 border-t border-line pt-4" onSubmit={(e: FormEvent) => { e.preventDefault(); send.mutate(); }}><Field label={t.status === 'CLOSED' ? 'Write to open it again' : 'Write back'}><Textarea required maxLength={4000} value={text} onChange={(e) => setText(e.target.value)} /></Field><div key={n}>{photo.input}</div><div className="flex gap-2"><Button type="submit" disabled={!text.trim()} busy={send.isPending}>Send</Button>{t.status !== 'CLOSED' && <Button tone="plain" disabled={close.isPending} onClick={() => close.mutate()}>This is solved</Button>}</div></form></div>}</Load>;
}
