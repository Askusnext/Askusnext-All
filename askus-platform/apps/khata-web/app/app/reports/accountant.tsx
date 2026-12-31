'use client';
import Link from 'next/link';
import { type ReactNode, useState } from 'react';
import { download } from '@/lib/api';
import { niceDay, rupees, shiftDay, today } from '@/lib/format';
import { useGet, useShop } from '@/lib/shop';
import { Back, Button, Empty, Field, Load, PageHead, Range, Select, useToast } from '@/lib/ui';

interface Tax { taxablePaise: number; igstPaise: number; cgstPaise: number; sgstPaise: number }
interface Gst { month: string; shop: { name: string; gstin: string }; billCount: number; sales: Tax; purchases: Tax; checks: { title: string; text: string }[]; tables: { name: string; about: string; rowCount: number; totals: [string, number][] }[] }

function useFile() {
  const { base } = useShop();
  const toast = useToast();
  const [busy, setBusy] = useState('');
  return { busy, get: async (path: string) => { setBusy(path); try { await download(base + path); } catch (e) { toast((e as Error).message, true); } finally { setBusy(''); } } };
}
const Steps = ({ children }: { children: ReactNode[] }) => <ol className="list-decimal space-y-1.5 pl-5 marker:font-semibold marker:text-petrol">{children.map((c, i) => <li key={i} className="pl-1">{c}</li>)}</ol>;

/** The sales of one month, laid out in the tables of GSTR-1 for the person who files it. */
export function GstReturn({ back }: { back: () => void }) {
  const { shop, can } = useShop();
  const months = [...Array(18)].map((_, i) => { const [y, m] = today().split('-').map(Number); return new Date(Date.UTC(y, m - 1 - i, 1)).toISOString().slice(0, 7); });
  const [month, setMonth] = useState(months[1]);
  const file = useFile();
  const q = useGet<Gst>(shop.gstin ? `/gst-return?month=${month}` : null);
  const d = q.data, path = `/gst-return/file?month=${month}`;
  return <div className="max-w-4xl"><Back onClick={back}>All reports</Back><PageHead title="GST return file" note="Your sales of a month in the tables of GSTR-1, for your accountant.">{shop.gstin && <Button disabled={!d?.billCount || !!file.busy} onClick={() => file.get(path)}>{file.busy ? 'Preparing…' : 'Download Excel'}</Button>}</PageHead>
    {!shop.gstin ? <Empty title="Add your GSTIN first" action={can('shop') && <Link href="/app/settings?tab=shop" className="font-medium text-petrol underline">Open Shop details</Link>}>This file is for shops that are registered for GST.</Empty> : <>
      <div className="mb-6 max-w-56"><Field label="Month"><Select value={month} onChange={(e) => setMonth(e.target.value)}>{months.map((m) => <option key={m} value={m}>{niceDay(`${m}-01`, { month: 'long', year: 'numeric' })}</option>)}</Select></Field></div>
      <Load q={q}>{d && (d.billCount ? <>
        <div className="overflow-x-auto rounded-xl border border-line"><table className="w-full tabular-nums"><thead><tr className="bg-paper text-left text-sm text-muted">{['', 'Taxable amount', 'IGST', 'CGST', 'SGST'].map((h, i) => <th key={h} className={`px-4 py-2 font-medium whitespace-nowrap ${i ? 'text-right' : ''}`}>{h}</th>)}</tr></thead><tbody>
          {([['Sales, less returns', d.sales], ['Purchases, less returns', d.purchases]] as const).map(([name, t]) => <tr key={name} className="border-t border-line"><td className="px-4 py-2.5 font-medium">{name}</td>{[t.taxablePaise, t.igstPaise, t.cgstPaise, t.sgstPaise].map((v, i) => <td key={i} className="px-4 text-right">{rupees(v)}</td>)}</tr>)}</tbody></table></div>
        <section className="mt-8 rounded-xl bg-marigold-soft p-5"><h2 className="mb-2 font-semibold">Check before you file</h2><ul className="space-y-3">{d.checks.map((c) => <li key={c.title}><b className="font-semibold">{c.title}</b><span className="block text-[15px]">{c.text}</span></li>)}</ul></section>
        <h2 className="mt-8 mb-2 text-lg font-semibold">What is in the file</h2><ul className="border-b border-line">{d.tables.map((t) => <li key={t.name} className="flex items-baseline justify-between gap-4 border-t border-line py-2.5"><span><span className="font-medium">{t.about}</span><span translate="no" className="block text-sm text-muted">{t.name}</span></span><span className="text-muted tabular-nums">{t.rowCount} {t.rowCount === 1 ? 'row' : 'rows'}</span></li>)}</ul>
        <p className="mt-6 text-[15px] text-muted">The file is made from the bills in this app. It is not filed from here, and it is not tax advice. Let your accountant check it before the return goes in.</p></>
        : <Empty title="No bills in this month">Choose another month.</Empty>)}</Load></>}</div>;
}

/** Two files for Tally: first the accounts, then what happened. */
export function TallyFiles({ back }: { back: () => void }) {
  const [y, m] = today().split('-').map(Number), start = `${m >= 4 ? y : y - 1}-04-01`;
  const [r, setR] = useState({ from: start, to: today() });
  const file = useFile();
  const ok = !!r.from && !!r.to && r.from <= r.to;
  const span = new URLSearchParams(r).toString();
  const q = useGet<{ from: string; to: string; partyCount: number; billCount: number; cashCount: number; dryCount: number }>(ok ? `/tally?${span}` : null);
  const d = q.data, n = d ? d.billCount + d.cashCount + d.dryCount : 0;
  const button = (path: string, label: string) => <Button tone="plain" disabled={!d || !!file.busy} onClick={() => file.get(`/tally/${path}?${span}`)}>{file.busy.startsWith(`/tally/${path}`) ? 'Preparing…' : label}</Button>;
  return <div className="max-w-3xl"><Back onClick={back}>All reports</Back><PageHead title="Files for Tally" note="Bills, payments and khata entries, so nobody has to type them again." />
    <div className="mb-6"><Range from={r.from} to={r.to} set={(from, to) => setR({ from, to })} /></div>
    {!ok ? <Empty title="Choose a start and end date" /> : <Load q={q}>{d && <>
      <p className="mb-5">{d.partyCount} customers and suppliers, {n} entries. Balances from before {niceDay(d.from)} go in as opening balances.</p>
      <div className="mb-8 flex flex-wrap gap-2">{button('accounts', '1. Accounts')}{button('entries', '2. Entries')}</div>
      <section className="rounded-xl bg-paper p-5"><h2 className="mb-2 font-semibold">In Tally</h2><Steps>{[
        <>Take a backup of your company in Tally, or try it in a new company first.</>,
        <>Open Import, then Masters, and choose the first file. It adds customers, suppliers, sales, purchase and GST accounts.</>,
        <>Open Import, then Transactions, and choose the second file.</>,
        <>Compare the closing balances with the report “Customer and supplier balances” here.</>]}</Steps>
        <p className="mt-4 text-[15px] text-muted">Bring in each period only once, or its entries can come twice. Next time start from {niceDay(shiftDay(d.to, 1))}. Stock items are not in the file, only amounts.</p></section></>}</Load>}</div>;
}
