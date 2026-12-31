'use client';
import Link from 'next/link';
import { type FormEvent, useState } from 'react';
import { when } from '@/lib/bell';
import { niceDay } from '@/lib/format';
import { useGet, useSave } from '@/lib/shop';
import { Button, Choice, Dialog, Empty, Field, Input, Load, useToast } from '@/lib/ui';

interface Key { id: string; name: string; ending: string; canWrite: boolean; createdAt: string; lastUsedAt: string | null; byName: string | null }
/** Keys for other software, such as an accounting package or the shop's own website. */
export function Software() {
  const toast = useToast();
  const q = useGet<Key[]>('/api-keys');
  const [open, setOpen] = useState<'new' | Key | { shown: string } | null>(null);
  const drop = useSave<string>((id, call) => call('DELETE', `/api-keys/${id}`), { say: 'Key removed. It stopped working.', then: () => setOpen(null) });
  return <div><p className="max-w-xl">Let your accounting software or your own website read this shop’s customers, items and bills, or add new ones. Each one gets its own key, so you can stop one without touching the others.</p><p className="mt-2 mb-5"><Link href="/developers" target="_blank" className="font-medium text-petrol underline">Instructions for the person who connects it</Link></p>
    <Load q={q}>{q.data?.length ? <><ul className="mb-5 border-b border-line">{q.data.map((k) => <li key={k.id} className="flex items-center justify-between gap-4 border-t border-line py-3"><span><span translate="no" className="block font-medium">{k.name}</span><span className="block text-sm text-muted">{[k.canWrite ? 'Can read and add' : 'Can only read', `ends in ${k.ending}`, k.lastUsedAt ? `last used ${when(k.lastUsedAt)}` : `made ${niceDay(k.createdAt)}, not used yet`].join(', ')}</span></span><Button small tone="danger" onClick={() => setOpen(k)}>Remove</Button></li>)}</ul><Button onClick={() => setOpen('new')}>Make a key</Button></> : <Empty title="No keys" action={<Button onClick={() => setOpen('new')}>Make a key</Button>}>Nothing outside this app can read your shop.</Empty>}</Load>
    {open === 'new' && <Dialog title="Make a key" onClose={() => setOpen(null)}><NewKey done={(shown) => setOpen({ shown })} /></Dialog>}
    {open && typeof open === 'object' && 'shown' in open && <Dialog title="Copy this key now" onClose={() => setOpen(null)}><div className="space-y-4"><p>It is shown only this once. Anyone who has it can use it, so send it only to the person who connects your software.</p><Input readOnly aria-label="Key" value={open.shown} onFocus={(e) => e.target.select()} /><div className="flex gap-2"><Button onClick={() => navigator.clipboard.writeText(open.shown).then(() => toast('Key copied'), () => toast('Select the key and copy it', true))}>Copy key</Button><Button tone="plain" onClick={() => setOpen(null)}>I have copied it</Button></div></div></Dialog>}
    {open && typeof open === 'object' && 'id' in open && <Dialog title={`Remove the key of ${open.name}?`} onClose={() => setOpen(null)}><p translate="no" className="mb-4">{open.name} stops working with this shop at once. What it already added stays.</p><div className="flex gap-2"><Button tone="gave" busy={drop.isPending} onClick={() => drop.mutate(open.id)}>Remove key</Button><Button tone="plain" onClick={() => setOpen(null)}>Keep it</Button></div></Dialog>}</div>;
}
function NewKey({ done }: { done: (key: string) => void }) {
  const [name, setName] = useState(''); const [can, setCan] = useState<'read' | 'write'>('read');
  const make = useSave<void, { key: string }>((_, call) => call('POST', '/api-keys', { name, canWrite: can === 'write' }), { then: (r) => done(r.key) });
  return <form className="space-y-4" onSubmit={(e: FormEvent) => { e.preventDefault(); make.mutate(); }}><Field label="Which software is it for?" hint="Shown in Activity beside everything it adds"><Input required autoFocus maxLength={40} placeholder="Tally, my website" value={name} onChange={(e) => setName(e.target.value)} /></Field><Choice label="What it may do" value={can} onChange={setCan} options={[['read', 'Only read'], ['write', 'Read and add']]} /><p className="text-muted">{can === 'write' ? 'It can add customers, khata entries, bills and payments. It can never change, cancel or delete anything.' : 'It can see customers, khata entries, items and bills. It cannot add anything.'}</p><Button type="submit" className="w-full" disabled={!name.trim()} busy={make.isPending}>Make key</Button></form>;
}
