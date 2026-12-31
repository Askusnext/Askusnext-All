'use client';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { download } from '@/lib/api';
import { when } from '@/lib/bell';
import { niceDay, qty, rupees, today } from '@/lib/format';
import { Icon } from '@/lib/icon';
import { PartyPick } from '@/lib/pick';
import { LoadBackup } from '@/lib/restore';
import { useGet, useSave, useShop } from '@/lib/shop';
import type { ColType, Party, Report } from '@/lib/types';
import { Button, Dialog, Empty, Load, PageHead, Range, Tag, cx, monthStart, useToast } from '@/lib/ui';
import { GstReturn, TallyFiles } from './accountant';

const show = (v: unknown, t: ColType) => v === null || v === undefined || v === '' ? '' : t === 'money' ? rupees(v as number) : t === 'date' ? niceDay(v as string) : t === 'qty' ? qty(v as number) : t === 'percent' ? `${(v as number) / 100}%` : String(v);
export default function Reports() {
  const params = useSearchParams(), key = params.get('r');
  const router = useRouter();
  const list = useGet<{ key: string; name: string; group: string; needs?: string }[]>('/reports');
  const groups = [...new Set(list.data?.map((r) => r.group))];
  if (key === 'gst-return') return <GstReturn back={() => router.push('/app/reports')} />;
  if (key === 'tally') return <TallyFiles back={() => router.push('/app/reports')} />;
  if (key === 'files') return <Files back={() => router.push('/app/reports')} />;
  if (key) return <View key={`${key}${params.get('from')}`} k={key} span={{ from: params.get('from'), to: params.get('to') }} name={list.data?.find((r) => r.key === key)?.name ?? 'Report'} back={() => router.push('/app/reports')} />;
  return <><PageHead title="Reports"><Button tone="plain" onClick={() => router.push('/app/reports?r=files')}>Downloads</Button></PageHead><Load q={list}><div className="grid grid-cols-1 gap-x-12 gap-y-8 sm:grid-cols-2 xl:grid-cols-3">{groups.map((g) => <section key={g}><h2 className="mb-2 text-lg font-semibold">{g}</h2><ul className="border-t-2 border-body">{list.data!.filter((r) => r.group === g).map((r) => <li key={r.key}><button type="button" onClick={() => router.push(`/app/reports?r=${r.key}`)} className="flex w-full cursor-pointer items-center justify-between border-b border-line px-1 py-3 text-left font-medium hover:bg-paper">{r.name}<Icon name="right" className="size-4 text-muted" /></button></li>)}</ul></section>)}
    <section><h2 className="mb-2 text-lg font-semibold">For your accountant</h2><ul className="border-t-2 border-body">{[['gst-return', 'GST return file (GSTR-1)'], ['tally', 'Files for Tally']].map(([k, name]) => <li key={k}><button type="button" onClick={() => router.push(`/app/reports?r=${k}`)} className="flex w-full cursor-pointer items-center justify-between border-b border-line px-1 py-3 text-left font-medium hover:bg-paper">{name}<Icon name="right" className="size-4 text-muted" /></button></li>)}</ul></section></div></Load></>;
}
function View({ k, name, span, back }: { k: string; name: string; span: { from: string | null; to: string | null }; back: () => void }) {
  const { base } = useShop();
  const toast = useToast();
  const [r, setR] = useState({ from: span.from ?? monthStart(), to: span.to ?? today() });
  const [party, setParty] = useState<Party | null>(null);
  const partyId = party?.id;
  const [busy, setBusy] = useState('');
  const ready = r.from && r.to && r.from <= r.to && (k !== 'statement' || partyId);
  const path = `/reports/${k}?${new URLSearchParams({ from: r.from, to: r.to, ...(partyId ? { partyId } : {}) })}`;
  const q = useGet<Report>(ready ? path : null);
  const d = q.data;
  const save = async (format: string) => { setBusy(format); try { if ((await download(`${base}${path}&format=${format}`)) === 'queued') toast('This report is long. It will be under Downloads in a minute.'); } catch (e) { toast((e as Error).message, true); } finally { setBusy(''); } };
  return <><button type="button" onClick={back} className="mb-2 -ml-1.5 flex cursor-pointer items-center gap-0.5 font-medium text-petrol"><Icon name="left" />All reports</button>
    <PageHead title={name}><Button tone="plain" disabled={!d || !!busy} onClick={() => save('xlsx')}>{busy === 'xlsx' ? 'Preparing…' : 'Excel'}</Button><Button disabled={!d || !!busy} onClick={() => save('pdf')}>{busy === 'pdf' ? 'Preparing…' : 'PDF'}</Button></PageHead>
    <div className="mb-6 flex flex-wrap gap-3">{!['stock', 'balances', 'stock-place', 'expiry'].includes(k) && <Range from={r.from} to={r.to} set={(from, to) => setR({ from, to })} />}{k === 'statement' && <div className="w-full max-w-xs"><PartyPick label="Customer or supplier" party={party} onPick={setParty} /></div>}</div>
    {!ready ? <Empty title={k === 'statement' && !partyId ? 'Choose a customer or supplier' : 'Choose a start and end date'} /> : <Load q={q}>{d && <>
      {d.summary.length > 0 && <dl className="mb-6 flex flex-wrap gap-x-12 gap-y-4">{d.summary.map((s) => <div key={s.label}><dt className="text-muted">{s.label}</dt><dd className="figure mt-1.5 text-3xl">{show(s.value, s.type)}</dd></div>)}</dl>}
      {d.rows.length ? <div className="overflow-x-auto rounded-xl border border-line"><table className="w-full tabular-nums"><thead><tr className="bg-paper text-left text-sm text-muted">{d.columns.map((c) => <th key={c.key} className={cx('px-4 py-2 font-medium whitespace-nowrap', c.type !== 'text' && c.type !== 'date' && 'text-right')}>{c.label}</th>)}</tr></thead>
        <tbody>{d.rows.map((row, i) => <tr key={i} className="border-t border-line">{d.columns.map((c) => <td key={c.key} className={cx('px-4 py-2', c.type === 'text' ? 'min-w-24' : 'whitespace-nowrap', c.type !== 'text' && c.type !== 'date' && 'text-right')}>{show(row[c.key], c.type)}</td>)}</tr>)}</tbody>
        {d.totals && <tfoot><tr className="border-t-2 border-body font-semibold">{d.columns.map((c, i) => <td key={c.key} className={cx('px-4 py-2.5 whitespace-nowrap', c.type !== 'text' && c.type !== 'date' && 'text-right')}>{i === 0 ? 'Total' : c.key in d.totals! ? show(d.totals![c.key], c.type) : ''}</td>)}</tr></tfoot>}</table>{(d.rowCount ?? 0) > d.rows.length && <p className="border-t border-line px-4 py-3 text-muted">Showing the first {d.rows.length.toLocaleString('en-IN')} of {d.rowCount!.toLocaleString('en-IN')} rows. Download it to get them all.</p>}</div>
        : <Empty title="No records in this period">Choose other dates to see more.</Empty>}</>}</Load>}</>;
}
interface File { id: string; title: string; format: string; status: 'WAITING' | 'READY' | 'FAILED'; createdAt: string; size: number | null }
function Files({ back }: { back: () => void }) {
  const { base, shop, can, choose } = useShop();
  const toast = useToast();
  const [loading, setLoading] = useState(false);
  const q = useGet<File[]>('/exports');
  const waiting = q.data?.some((f) => f.status === 'WAITING');
  const { refetch } = q;
  useEffect(() => { if (!waiting) return; const t = setInterval(() => void refetch(), 4000); return () => clearInterval(t); }, [waiting, refetch]);
  const all = useSave<void>((_, call) => call('POST', '/exports', { report: 'everything', format: 'xlsx' }), { say: 'Your file is being made' });
  const backup = useSave<void>((_, call) => call('POST', '/exports', { report: 'backup' }), { say: 'Your backup is being made' });
  return <div className="max-w-3xl"><button type="button" onClick={back} className="mb-2 -ml-1.5 flex cursor-pointer items-center gap-0.5 font-medium text-petrol"><Icon name="left" />All reports</button><PageHead title="Downloads" />
    {shop.role !== 'STAFF' && <div className="mb-8 flex flex-wrap items-center justify-between gap-4 rounded-xl bg-paper p-5"><p className="max-w-md"><b className="block font-semibold">Everything in this shop</b><span className="text-muted">One Excel file with every customer, entry, bill, item, stock change, cash entry and salary. Your records are yours, on every plan.</span></p><Button busy={all.isPending} disabled={waiting} onClick={() => all.mutate()}>Make the file</Button></div>}
    {can('owner') && <div className="-mt-4 mb-8 flex flex-wrap items-center justify-between gap-4 rounded-xl bg-paper p-5"><p className="max-w-md"><b className="block font-semibold">Backup of this shop</b><span className="text-muted">One locked file that only your login can load back, as a new shop. Keep it on your computer or in your email. Photos and your team are not in it.</span></p><span className="flex flex-wrap gap-2"><Button busy={backup.isPending} disabled={waiting} onClick={() => backup.mutate()}>Make a backup</Button><Button tone="plain" onClick={() => setLoading(true)}>Load a backup</Button></span></div>}
    {loading && <Dialog title="Load a backup" onClose={() => setLoading(false)}><LoadBackup open={choose} /></Dialog>}
    <Load q={q}>{q.data?.length ? <ul className="border-b border-line">{q.data.map((f) => <li key={f.id} className="flex items-center justify-between gap-4 border-t border-line py-3"><span><span className="block font-medium">{f.title}</span><span className="text-sm text-muted">{when(f.createdAt)}, {f.format === 'pdf' ? 'PDF' : f.format === 'bak' ? 'backup' : 'Excel'}{f.size ? `, ${f.size > 1_048_576 ? `${(f.size / 1_048_576).toFixed(1)} MB` : `${Math.ceil(f.size / 1024)} KB`}` : ''}</span></span>{f.status === 'READY' ? <Button small tone="plain" onClick={() => download(`${base}/exports/${f.id}/file`).catch((e) => toast(e.message, true))}>Download</Button> : <Tag waits={f.status === 'WAITING'}>{f.status === 'WAITING' ? 'Being made' : 'Could not be made'}</Tag>}</li>)}</ul> : <Empty title="No files">Long reports are made here in the background. Files are kept for 7 days.</Empty>}</Load></div>;
}
