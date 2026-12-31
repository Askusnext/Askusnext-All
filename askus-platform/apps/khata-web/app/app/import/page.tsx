'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { type ApiError, api } from '@/lib/api';
import { niceDay, qty, rupees } from '@/lib/format';
import { useSave, useShop } from '@/lib/shop';
import type { Party } from '@/lib/types';
import { Button, Choice, Empty, Field, PageHead, Select, Tabs, btn, cx, useToast } from '@/lib/ui';
import { fileLook } from '@/lib/photo';
import { ImportForm } from '../khata/forms';

type What = 'items' | 'bills' | 'contacts';
interface Found { headings: string[]; columns: Record<string, number>; fields: string[]; must: string[]; need: string[]; rowCount: number; ready: Record<string, unknown>[]; readyCount: number; problems: { row: number; name: string; reason: string }[]; problemCount: number; saved: number | null }
const NAMES: Record<string, string> = { name: 'Item name', salePrice: 'Sale price', purchasePrice: 'Purchase price', stock: 'Stock now', unit: 'Unit', hsn: 'HSN code', gst: 'GST rate', barcode: 'Barcode', sku: 'Item code', category: 'Category', lowStock: 'Low stock level', number: 'Bill number', date: 'Bill date', party: 'Customer or supplier', total: 'Bill total', paid: 'Amount paid', left: 'Amount left', item: 'Item name', qty: 'Quantity', rate: 'Price of one' };

export default function ImportPage() {
  const asked = useSearchParams().get('what');
  const { can } = useShop();
  const tabs = ([['items', 'Items', can('items')], ['contacts', 'Customers', true], ['bills', 'Old bills', can('bills')]] as [What, string, boolean][]).filter(([, , ok]) => ok).map(([k, name]) => [k, name] as [What, string]);
  const [what, setWhat] = useState<What>(tabs.find(([k]) => k === asked)?.[0] ?? tabs[0][0]);
  return <div className="max-w-4xl"><PageHead title="Bring things in" note="Move here from another app or from Excel." />
    <Tabs label="What to bring in" value={what} onChange={setWhat} options={tabs} />
    <div className="mt-6">{what === 'contacts' ? <Contacts /> : <Sheet key={what} kind={what} />}</div></div>;
}
function Contacts() {
  const [type, setType] = useState<Party['type']>('CUSTOMER');
  const [round, setRound] = useState(0);
  return <div className="max-w-lg space-y-5"><Choice label="Who is in the file" value={type} onChange={setType} options={[['CUSTOMER', 'Customers'], ['SUPPLIER', 'Suppliers']]} /><ImportForm key={`${type}${round}`} type={type} done={() => setRound(round + 1)} /></div>;
}
/** Choose a file, check what was found, then save. The file is only kept as items or old bills, never as a file. */
function Sheet({ kind }: { kind: 'items' | 'bills' }) {
  const { base } = useShop();
  const toast = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [type, setType] = useState<'SALE' | 'PURCHASE'>('SALE');
  const [found, setFound] = useState<Found | null>(null);
  const [reading, setReading] = useState(false);
  const pick = useRef<HTMLInputElement>(null);
  const form = (columns?: Record<string, number>, save?: boolean) => { const f = new FormData(); f.append('file', file!, 'sheet'); if (columns) f.append('columns', JSON.stringify(columns)); if (save) f.append('save', 'true'); if (kind === 'bills') f.append('type', type); return f; };
  const look = async (columns?: Record<string, number>) => { setReading(true); try { setFound(await api<Found>('POST', `${base}/import/${kind}`, form(columns))); } catch (e) { toast((e as ApiError).message, true); if (!columns) { setFound(null); setFile(null); if (pick.current) pick.current.value = ''; } } finally { setReading(false); } };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (file) void look(); }, [file, type]);
  const save = useSave<void, Found>((_, call) => call('POST', `/import/${kind}`, form(found!.columns, true)), { then: setFound });
  const again = () => { setFile(null); setFound(null); };
  if (found?.saved != null) return <Empty title={found.saved ? `${found.saved} ${kind === 'items' ? 'items added' : 'old bills added'}` : 'Nothing new was added'} action={<div className="flex justify-center gap-2"><Link href={kind === 'items' ? '/app/items' : '/app/bills?tab=old'} className={btn('ink')}>{kind === 'items' ? 'See items' : 'See old bills'}</Link><Button tone="plain" onClick={again}>Another file</Button></div>}>{found.problemCount ? `Rows left out: ${found.problemCount}` : 'Everything in the file is here now.'}</Empty>;
  return <div className="space-y-6">
    <div className="max-w-xl space-y-4">{kind === 'items' ? <p>In your old app, download the item list or stock report as Excel or CSV. Then choose that file here.</p> : <><p>In your old app, download the sale or purchase report as Excel or CSV. The bills are kept to look up. They do not change balances or stock, so nothing is counted twice.</p><Choice label="Which bills" value={type} onChange={setType} options={[['SALE', 'Sale bills'], ['PURCHASE', 'Purchase bills']]} /></>}
      <input ref={pick} type="file" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" aria-label="Excel or CSV file" className={fileLook} onChange={(e) => { setFound(null); setFile(e.target.files?.[0] ?? null); }} /></div>
    {reading && !found && <p role="status" className="wait font-medium">Reading the file…</p>}
    {found && <div className={cx('space-y-6', reading && 'opacity-60')}>
      <section><h2 className="mb-1 text-lg font-semibold">1. Which column is what?</h2><p className="mb-3 text-muted">We matched the headings we know. Correct any that are wrong.</p><div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">{found.fields.map((f) => <Field key={f} label={NAMES[f]} error={found.need.includes(f) ? 'Choose a column' : null}><Select disabled={reading} value={found.columns[f] ?? ''} onChange={(e) => { const c = { ...found.columns }; if (e.target.value === '') delete c[f]; else c[f] = Number(e.target.value); void look(c); }}><option value="">{found.must.includes(f) ? 'Choose' : 'Not in the file'}</option>{found.headings.map((h, i) => h && <option key={i} value={i} translate="no">{h}</option>)}</Select></Field>)}</div></section>
      {!found.need.length && <><section><h2 className="mb-1 text-lg font-semibold">2. Check what was read</h2><p className="mb-3 text-muted">{found.readyCount} ready{found.readyCount > found.ready.length && `, the first ${found.ready.length} are shown`}.</p>
        {found.ready.length > 0 && <div className="max-h-96 overflow-auto rounded-xl border border-line"><table className="w-full tabular-nums"><tbody>{found.ready.map((r, i) => <tr key={i} className="border-b border-line last:border-0">{kind === 'items'
          ? <><td className="px-4 py-2"><span translate="no" className="font-medium">{r.name as string}</span><span className="block text-sm text-muted">{[r.category, r.hsn && `HSN ${r.hsn}`, r.barcode].filter(Boolean).join(', ')}</span></td><td className="px-4 text-right whitespace-nowrap">{rupees((r.salePricePaise as number) ?? 0)}</td><td className="px-4 text-right whitespace-nowrap">{qty((r.openingMilli as number) ?? 0)} {r.unit as string}</td><td className="px-4 text-right">{((r.gstBps as number) ?? 0) / 100}%</td></>
          : <><td className="px-4 py-2"><span translate="no" className="font-medium">{r.partyName as string}</span><span className="block text-sm text-muted">{!r.partyId && 'Not in your khata'}</span></td><td className="px-4 whitespace-nowrap" translate="no">{r.number as string}</td><td className="px-4 whitespace-nowrap">{niceDay(r.billDate as string)}</td><td className="px-4 text-right whitespace-nowrap">{rupees(r.totalPaise as number)}</td></>}</tr>)}</tbody></table></div>}</section>
        {found.problemCount > 0 && <section className="rounded-xl bg-marigold-soft p-5"><h2 className="font-semibold">{found.problemCount === 1 ? 'Look at this row' : `Look at these ${found.problemCount} rows`}</h2><ul className="mt-2 max-h-60 space-y-1 overflow-y-auto text-[15px]">{found.problems.map((p, i) => <li key={i}>Row {p.row}{p.name && <span translate="no"> ({p.name})</span>}: {p.reason}</li>)}</ul>{found.problemCount > found.problems.length && <p className="mt-2 text-[15px]">Only the first {found.problems.length} are shown.</p>}</section>}
        <Button disabled={!found.readyCount || reading} busy={save.isPending} onClick={() => save.mutate()}>{kind === 'items' ? `Add ${found.readyCount} items` : `Add ${found.readyCount} old bills`}</Button></>}
    </div>}
  </div>;
}
