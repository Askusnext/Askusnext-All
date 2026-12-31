'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { QRCodeSVG } from 'qrcode.react';
import { type FormEvent, Suspense, useState } from 'react';
import { ApiError, api, download } from '@/lib/api';
import { APP_NAME, niceDay, rupees } from '@/lib/format';
import { RateBox } from '@/lib/stars';
import type { Entry, Rating } from '@/lib/types';
import { Button, Field, Input, Load, btn, useToast } from '@/lib/ui';

interface Statement { name: string; shopName: string; shopPhone: string | null; shopAddress: string | null; balancePaise: number; upiUrl: string | null; canRate: boolean; rating: Rating | null; entries: Entry[] }
/** Opened by the shop's customer, so "gave" and "got" are written from their side. */
function View() {
  const token = useSearchParams().get('t') ?? '';
  const path = `/public/statement/${encodeURIComponent(token || '0')}`;
  const [pin, setPin] = useState('');
  const client = useQueryClient();
  const toast = useToast();
  const q = useQuery<Statement, ApiError>({ queryKey: ['public', token], queryFn: () => api<Statement>('GET', path), retry: false, staleTime: Infinity });
  // The PIN goes in the body, never in the address, so it is not kept in browser history or server logs.
  const unlock = useMutation<Statement, ApiError>({ mutationFn: () => api('POST', path, { pin }), onSuccess: (s) => client.setQueryData(['public', token], s) });
  const d = q.data;
  if (q.error?.status === 403 && !d) return <div className="grid min-h-dvh place-items-center bg-paper p-4"><form onSubmit={(e: FormEvent) => { e.preventDefault(); unlock.mutate(); }} className="w-full max-w-sm space-y-4 rounded-2xl bg-white p-6 shadow-page"><h1 className="text-2xl font-semibold">Enter your PIN</h1><p className="text-muted">The shop gave you a PIN to open this page.</p><Field label="PIN" error={unlock.error?.message ?? (q.error.message.startsWith('PIN') ? null : q.error.message)}><Input required autoFocus inputMode="numeric" type="password" autoComplete="off" pattern="\d{4,6}" title="4 to 6 digits" maxLength={6} value={pin} onChange={(e) => setPin(e.target.value)} /></Field><Button type="submit" className="w-full" disabled={unlock.isPending}>{unlock.isPending ? 'Checking…' : 'Open'}</Button></form></div>;
  return (
    <div className="min-h-dvh bg-paper">
      <main className="mx-auto max-w-xl bg-white pb-10 sm:my-6 sm:rounded-2xl sm:shadow-page">
        <Load q={q}>{d && <>
          <header className="border-b border-line p-6"><h1 className="text-2xl font-semibold">{d.shopName}</h1><p className="text-muted">{[d.shopAddress, d.shopPhone].filter(Boolean).join(', ')}</p></header>
          <section className="p-6">
            <p translate="no" className="text-lg">{d.name}, {d.balancePaise > 0 ? 'you have to pay' : d.balancePaise < 0 ? 'the shop has to give you' : 'nothing is due'}</p>
            <p className="figure mt-2 text-5xl">{rupees(Math.abs(d.balancePaise))}</p>
            {d.upiUrl && <div className="mt-5 flex flex-wrap items-center gap-5"><div className="hidden sm:block"><QRCodeSVG value={d.upiUrl} size={148} /></div><div><a href={d.upiUrl} className={btn('ink')}>Pay by UPI</a><p className="mt-2 max-w-60 text-sm text-muted">The money goes straight to {d.shopName}. They update this page after they receive it.</p></div></div>}
          </section>
          <div className="px-6 pb-4"><Button small tone="plain" onClick={() => download(`${path}/pdf`, pin ? { pin } : {}).catch((e) => toast(e.message, true))}>Download PDF</Button></div>
          <table className="w-full tabular-nums"><thead><tr className="bg-paper text-left text-sm text-muted"><th className="px-6 py-2 font-medium">Date</th><th className="border-r-2 border-body px-3 text-right font-medium">You took</th><th className="px-6 text-right font-medium">You paid</th></tr></thead>
            <tbody>{d.entries.map((e) => <tr key={e.id} className="border-b border-line"><td className="px-6 py-2.5">{niceDay(e.entryDate)}{e.note && <span className="block text-sm text-muted">{e.note}</span>}</td><td className="money border-r-2 border-r-body px-3 text-right">{e.kind === 'GAVE' && rupees(e.amountPaise)}</td><td className="money px-6 text-right text-got">{e.kind === 'GOT' && rupees(e.amountPaise)}</td></tr>)}</tbody></table>
          {d.canRate && <div className="mx-6 mt-6 rounded-xl bg-paper p-5"><RateBox path={`${path}/rating`} shop={d.shopName} mine={d.rating} pin={pin || undefined} /></div>}
          <p className="p-6 text-sm text-muted">Something wrong? Ask {d.shopName}{d.shopPhone && <> on <a className="underline" href={`tel:${d.shopPhone}`}>{d.shopPhone}</a></>}. Kept with {APP_NAME}.</p>
        </>}</Load>
      </main>
    </div>
  );
}
export default function Page() { return <Suspense><View /></Suspense>; }
