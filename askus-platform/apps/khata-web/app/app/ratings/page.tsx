'use client';
import Link from 'next/link';
import { type FormEvent, useState } from 'react';
import { when } from '@/lib/bell';
import { useGet, useSave } from '@/lib/shop';
import { Stars } from '@/lib/stars';
import { Button, Empty, Field, Load, PageHead, Tag, Textarea, btn } from '@/lib/ui';

interface Row { id: string; name: string; stars: number; text: string | null; reply: string | null; hidden: boolean; updatedAt: string; partyId: string | null; orderNumber: string | null }
interface Ratings { count: number; average: number | null; stars: { stars: number; count: number }[]; rows: Row[] }
export default function RatingsPage() {
  const [offset, setOffset] = useState(0);
  const q = useGet<Ratings>(`/ratings?offset=${offset}`);
  const d = q.data;
  return <div className="max-w-3xl"><PageHead title="Ratings"><Link href="/app/online?tab=shop" className={btn('plain')}>Show them in the online shop</Link></PageHead>
    <Load q={q}>{d && (d.count ? <>
      <section className="mb-8 grid items-center gap-x-10 gap-y-5 sm:grid-cols-[auto_1fr]"><div><p className="figure text-6xl">{d.average}</p><p className="mt-2 flex items-center gap-2"><Stars n={d.average ?? 0} /><span className="text-muted">{d.count} {d.count === 1 ? 'rating' : 'ratings'}</span></p></div>
        <dl className="space-y-1.5">{d.stars.map((s) => <div key={s.stars} className="grid grid-cols-[4.5rem_1fr_2.5rem] items-center gap-3 text-[15px]"><dt className="text-muted">{s.stars} {s.stars === 1 ? 'star' : 'stars'}</dt><dd aria-hidden className="h-2.5 rounded-r bg-body/75" style={{ width: `${(s.count / d.count) * 100}%`, minWidth: s.count ? 3 : 0 }} /><dd className="text-right font-semibold tabular-nums">{s.count}</dd></div>)}</dl></section>
      <ul className="border-b border-line">{d.rows.map((r) => <One key={r.id} r={r} />)}</ul>
      <div className="mt-3 flex gap-2">{offset > 0 && <Button small tone="plain" onClick={() => setOffset(offset - 50)}>Newer</Button>}{d.rows.length === 50 && <Button small tone="plain" onClick={() => setOffset(offset + 50)}>Older</Button>}</div>
    </> : <Empty title="No ratings yet">Buyers can rate an online order once it is finished, and customers can rate you on the statement link you send them.</Empty>)}</Load></div>;
}
function One({ r }: { r: Row }) {
  const [edit, setEdit] = useState(false);
  const [reply, setReply] = useState(r.reply ?? '');
  const save = useSave<object>((v, call) => call('PATCH', `/ratings/${r.id}`, v), { say: 'Saved', then: () => setEdit(false) });
  return <li className="border-t border-line py-4"><p className="flex flex-wrap items-center gap-x-3 gap-y-1"><span className="font-medium">{r.partyId ? <Link translate="no" href={`/app/khata?id=${r.partyId}`} className="hover:underline">{r.name}</Link> : r.name}</span><Stars n={r.stars} />{r.hidden && <Tag>Words hidden</Tag>}</p><p className="text-sm text-muted">{when(r.updatedAt)}{r.orderNumber && `, order ${r.orderNumber}`}</p>
    {r.text && <p className="mt-2 break-words">{r.text}</p>}
    {edit ? <form className="mt-3 space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); save.mutate({ reply }); }}><Field label="Your answer" hint="They see it on their page, and buyers see it in your online shop"><Textarea autoFocus maxLength={500} value={reply} onChange={(e) => setReply(e.target.value)} /></Field><div className="flex gap-2"><Button small type="submit" busy={save.isPending}>Save answer</Button><Button small tone="plain" onClick={() => setEdit(false)}>Back</Button></div></form>
      : <>{r.reply && <p className="mt-2 border-l-2 border-body pl-3 break-words"><span className="block text-sm text-muted">Your answer</span>{r.reply}</p>}<div className="mt-2 -ml-3.5 flex gap-1"><Button small tone="quiet" onClick={() => setEdit(true)}>{r.reply ? 'Change answer' : 'Answer'}</Button>{r.text && <Button small tone="quiet" busy={save.isPending} onClick={() => save.mutate({ hidden: !r.hidden })}>{r.hidden ? 'Show these words' : 'Hide these words'}</Button>}</div></>}</li>;
}
