'use client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useRef, useState } from 'react';
import { type ApiError, api } from './api';
import { niceDay } from './format';
import { fileLook } from './photo';
import { Button, Field } from './ui';

interface Loaded { id: string; name: string; made: string; parties: number; items: number; bills: number; entries: number }
/** Loads a backup file. It always becomes another shop, so nothing that is there now can be written over. */
export function LoadBackup({ open }: { open: (id: string) => void }) {
  const client = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [name, setName] = useState('');
  const load = useMutation<Loaded, ApiError>({ mutationFn: () => { const f = new FormData(); f.append('file', input.current!.files![0]); return api('POST', '/businesses/restore', f); }, onSuccess: () => client.invalidateQueries({ queryKey: ['shops'] }) });
  const r = load.data;
  const n = (x: number, one: string, many = `${one}s`) => `${x.toLocaleString('en-IN')} ${x === 1 ? one : many}`;
  if (r) return <div className="space-y-4"><p><b translate="no" className="font-semibold">{r.name}</b> is ready, as it was on {niceDay(r.made)}: {n(r.parties, 'customer or supplier', 'customers and suppliers')}, {n(r.items, 'item')}, {n(r.bills, 'bill')} and {n(r.entries, 'khata entry', 'khata entries')}.</p><p className="text-muted">Photos, your team and your online shop’s address do not come back. Automatic reminders and monthly costs that add themselves are off until you turn them on.</p><Button onClick={() => open(r.id)}>Open this shop</Button></div>;
  return <form className="space-y-4" onSubmit={(e: FormEvent) => { e.preventDefault(); if (name) load.mutate(); }}><p>Loading a backup makes a new shop beside the ones you have. Nothing is written over.</p>
    <Field label="Backup file" hint="It ends in .khata. Only the login that made it can load it."><input ref={input} type="file" accept=".khata" required onChange={(e) => { setName(e.target.files?.[0]?.name ?? ''); load.reset(); }} className={fileLook} /></Field>
    {load.error && <p role="alert" className="text-gave">{load.error.message}</p>}
    <Button type="submit" disabled={!name || load.isPending}>{load.isPending ? 'Loading. A large shop takes a minute.' : 'Load backup'}</Button></form>;
}
