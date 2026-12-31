'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { type FormEvent, Fragment, useDeferredValue, useEffect, useState } from 'react';
import { api, download } from '@/lib/api';
import { niceDay, rupees, toPaise, today } from '@/lib/format';
import { Icon } from '@/lib/icon';
import { useGet, useSave, useShop } from '@/lib/shop';
import { PayLinkForm, usePayLinks } from '@/lib/pay-link';
import { Picture } from '@/lib/photo';
import { useTell } from '@/lib/tell';
import type { Entry, Party, PartyList } from '@/lib/types';
import { AmountInput, Avatar, Balance, Button, Choice, DateInput, Dialog, Empty, Facts, Input, Load, SearchInput, Select, Tabs, Tag, balanceWord, btn, cx, useToast } from '@/lib/ui';
import { About } from './about';
import { EntryForm, ImportForm, LinkForm, PartyForm, useClientId } from './forms';

type Filter = 'all' | 'get' | 'give' | 'settled' | 'due' | 'quiet' | 'archived';
const PAGE = 50;

export default function Khata() {
  const params = useSearchParams();
  const router = useRouter();
  const { can } = useShop();
  const id = params.get('id');
  const [type, setType] = useState<'CUSTOMER' | 'SUPPLIER'>('CUSTOMER');
  const [filter, setFilter] = useState<Filter>((params.get('filter') as Filter) ?? 'all');
  const [sort, setSort] = useState('recent');
  const [search, setSearch] = useState('');
  const term = useDeferredValue(search);
  const [open, setOpen] = useState<'add' | 'import' | 'remind' | null>(params.get('add') ? 'add' : null);
  const [tag, setTag] = useState('');
  const [limit, setLimit] = useState(100);
  const tags = useGet<string[]>('/tags');
  const q = useGet<PartyList>(`/parties?${new URLSearchParams({ type, filter, sort, q: term, limit: String(limit), ...(tag ? { tag } : {}) })}`);
  const go = (pid: string | null) => router.push(pid ? `/app/khata?id=${pid}` : '/app/khata', { scroll: false });
  const noun = type === 'CUSTOMER' ? 'customer' : 'supplier';
  useEffect(() => setLimit(100), [type, filter, sort, term, tag]);
  // On a wide screen the first khata opens by itself. It then stays put, so a refresh never swaps the page someone is writing on.
  const [wide, setWide] = useState(false);
  useEffect(() => { const m = matchMedia('(min-width: 64rem)'); const set = () => setWide(m.matches); set(); m.addEventListener('change', set); return () => m.removeEventListener('change', set); }, []);
  const [first, setFirst] = useState<string | null>(null);
  if (!first && q.data?.rows.length && !q.isPlaceholderData) setFirst(q.data.rows[0].id);
  const shown = id ?? (wide ? first : null);
  // A khata opened by a link or search brings its own list with it.
  const linked = useGet<Party>(id ? `/parties/${id}` : null).data;
  const [synced, setSynced] = useState<string | null>(null);
  if (linked && linked.id === id && synced !== id) { setSynced(id); if (linked.type !== type) { setType(linked.type); setFirst(null); } }
  const pickType = (t: typeof type) => { setType(t); setFirst(null); if (id) go(null); };
  return (
    <div className="lg:grid lg:grid-cols-[minmax(310px,360px)_1fr] lg:gap-8">
      <section className={cx(id && 'hidden lg:block')} aria-label="Customers and suppliers">
        <div className="mb-4 flex items-center justify-between gap-3"><h1 className="text-[26px] font-semibold">Khata</h1><Button small onClick={() => setOpen('add')}><Icon name="plus" />Add {noun}</Button></div>
        <Choice label="Show" value={type} onChange={pickType} options={[['CUSTOMER', 'Customers'], ['SUPPLIER', 'Suppliers']]} />
        {q.data && <dl className="relative my-4 grid grid-cols-2 text-center"><span aria-hidden className="absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 bg-body" />{([["You'll get", q.data.getPaise, 'text-gave'], ["You'll give", q.data.givePaise, 'text-got']] as const).map(([l, v, c]) => <div key={l} className="px-2 py-1"><dt className="text-sm text-muted">{l}</dt><dd className={cx('figure mt-1 text-2xl', c)}>{rupees(v)}</dd></div>)}</dl>}
        <div className="mb-3 flex gap-2"><SearchInput aria-label="Search by name or number" placeholder="Name or number" value={search} onChange={(e) => setSearch(e.target.value)} className="min-w-0 flex-1" />
          <Select aria-label="Sort by" value={sort} onChange={(e) => setSort(e.target.value)} className="!w-30"><option value="recent">Newest</option><option value="highest">Highest</option><option value="name">Name</option><option value="oldest">Oldest</option></Select></div>
        <Tabs label="Filter" value={filter} onChange={setFilter} options={[['all', 'All'], ['get', "You'll get"], ['give', "You'll give"], ['due', 'Due now'], ['quiet', 'Quiet for 30 days'], ['settled', 'Settled'], ['archived', 'Archived']]} />
        {!!tags.data?.length && <div className="mt-3 flex gap-1.5 overflow-x-auto [scrollbar-width:none]" role="group" aria-label="Tags">{tags.data.map((t) => <button key={t} type="button" aria-pressed={t === tag} onClick={() => setTag(t === tag ? '' : t)} className={cx('h-8 cursor-pointer rounded-md px-3 text-[15px] font-medium whitespace-nowrap', t === tag ? 'bg-petrol text-white' : 'bg-paper text-body hover:bg-paper-deep')}>{t}</button>)}</div>}
        <Load q={q}>{q.data && (q.data.rows.length ? <ul className="lg:max-h-[calc(100dvh-23rem)] lg:min-h-72 lg:overflow-y-auto">{q.data.rows.map((p) => { const late = p.balancePaise > 0 && !!p.dueDate && p.dueDate <= today(); return (
          <li key={p.id} className="border-b border-line last:border-0"><button type="button" onClick={() => go(p.id)} aria-current={p.id === shown || undefined} className={cx('my-0.5 flex w-full cursor-pointer items-center gap-3 rounded-lg px-2 py-2.5 text-left', p.id === shown ? 'bg-petrol-soft' : 'hover:bg-paper')}>
            <Avatar name={p.name} />
            <span className="min-w-0 flex-1"><span translate="no" className="block truncate font-medium">{p.name}</span><span className={cx('block truncate text-sm', late ? 'font-medium text-body' : 'text-muted')}>{late && <i aria-hidden className="mr-1.5 inline-block size-2 rounded-full bg-marigold" />}{p.dueDate && p.balancePaise > 0 ? `Due ${niceDay(p.dueDate, { day: 'numeric', month: 'short' })}` : p.mobile ?? 'No mobile number'}</span></span>
            <span className="text-right"><Balance paise={p.balancePaise} className="block text-[17px]" /><span className="block text-sm text-muted">{balanceWord(p.balancePaise)}</span></span>
          </button></li>); })}{q.data.rows.length < q.data.count && <li className="p-2"><Button tone="plain" small className="w-full" disabled={q.isFetching} onClick={() => setLimit(limit + 200)}>Show more of {q.data.count.toLocaleString('en-IN')}</Button></li>}</ul>
          : search || tag || filter !== 'all' ? <Empty title="No match">Try another name, number or filter.</Empty>
          : <Empty title={`No ${noun}s yet`} action={<Button onClick={() => setOpen('add')}>Add {noun}</Button>}>Add your first {noun} to start their khata.</Empty>)}</Load>
        <div className="mt-3 flex flex-wrap gap-2">{type === 'CUSTOMER' && <Button small tone="plain" onClick={() => setOpen('remind')}><Icon name="bell" />Remind many</Button>}{can('entries') && <Button small tone="plain" onClick={() => setOpen('import')}>Import from CSV</Button>}</div>
      </section>
      {shown ? <Ledger key={shown} id={shown} back={() => { setFirst(null); go(null); }} /> : <div className="hidden place-items-center rounded-xl bg-paper lg:grid"><Empty title={`Choose a ${noun}`}>Their entries and balance open here.</Empty></div>}
      {open === 'add' && <Dialog title={`Add ${noun}`} onClose={() => setOpen(null)}><PartyForm type={type} done={(p) => { setOpen(null); go(p.id); }} /></Dialog>}
      {open === 'import' && <Dialog title="Import from CSV" onClose={() => setOpen(null)}><ImportForm type={type} done={() => setOpen(null)} /></Dialog>}
      {open === 'remind' && <Dialog title="Remind many" onClose={() => setOpen(null)}><RemindMany /></Dialog>}
    </div>
  );
}

interface Reminder { partyId: string; name: string; message: string; url: string | null }
/** WhatsApp needs one tap per customer, because each message is sent from the shopkeeper's own phone. */
function RemindMany() {
  const q = useGet<PartyList>('/parties?type=CUSTOMER&filter=get&sort=highest&limit=300');
  const [sent, setSent] = useState<string[]>([]);
  const save = useSave<string, Reminder[]>((partyId, call) => call('POST', '/reminders', { partyIds: [partyId], channel: 'WHATSAPP' }));
  const rows = q.data?.rows.filter((p) => p.mobile) ?? [];
  const send = (id: string) => { const tab = window.open('', '_blank'); save.mutate(id, { onSuccess: ([r]) => { if (tab && r.url) tab.location = r.url; setSent((s) => [...s, id]); }, onError: () => tab?.close() }); };
  return <Load q={q}>{rows.length ? <><p className="mb-3 text-muted">Tap Remind to open WhatsApp with the message ready. Nothing is sent until you press send there.</p><ul>{rows.map((p) => <li key={p.id} className="flex items-center justify-between gap-3 border-t border-line py-2.5"><span className="min-w-0"><span translate="no" className="block truncate font-medium">{p.name}</span><span className="text-sm text-muted">{p.lastRemindedAt ? `Last reminder ${niceDay(p.lastRemindedAt)}` : 'Never reminded'}</span></span><span className="flex items-center gap-3"><Balance paise={p.balancePaise} /><Button small tone="plain" onClick={() => send(p.id)}>{sent.includes(p.id) ? 'Again' : 'Remind'}</Button></span></li>)}</ul></> : <Empty title="Nobody to remind">Customers who owe you and have a mobile number show here.</Empty>}</Load>;
}

function Ledger({ id, back }: { id: string; back: () => void }) {
  const { base, can } = useShop();
  const toast = useToast();
  const [pages, setPages] = useState(1);
  const party = useGet<Party>(`/parties/${id}`);
  const first = useGet<Entry[]>(`/parties/${id}/entries`);
  const [older, setOlder] = useState<Entry[]>([]);
  const [open, setOpen] = useState<{ form: 'GAVE' | 'GOT' } | { entry: Entry } | 'edit' | 'remind' | 'link' | 'pay' | null>(null);
  const links = usePayLinks();
  const [tab, setTab] = useState<'entries' | 'about'>('entries');
  const [end, setEnd] = useState(false);
  const p = party.data;
  // Older pages are dropped when page one changes, so a new entry can never leave stale balances below it.
  const [seen, setSeen] = useState(first.data);
  if (seen !== first.data) { setSeen(first.data); setOlder([]); setPages(1); setEnd(false); }
  const rows = [...(first.data ?? []), ...older];
  const more = async () => { try { const next = await api<Entry[]>('GET', `${base}/parties/${id}/entries?offset=${pages * PAGE}`); setOlder((o) => [...o, ...next]); setPages((n) => n + 1); if (next.length < PAGE) setEnd(true); } catch (e) { toast((e as Error).message, true); } };
  const restore = useSave<void>((_, call) => call('POST', `/parties/${id}/restore`), { say: 'Restored' });
  const remind = useSave<'WHATSAPP' | 'SMS' | 'SHARE', Reminder[]>((channel, call) => call('POST', '/reminders', { partyIds: [id], channel }));
  const send = (channel: 'WHATSAPP' | 'SMS' | 'SHARE') => {
    const tab = channel === 'WHATSAPP' ? window.open('', '_blank') : null;
    remind.mutate(channel, {
      onSuccess: async ([r]) => {
        if (tab && r.url) tab.location = r.url; else if (r.url) location.href = r.url;
        else if (channel === 'SHARE') { await navigator.clipboard.writeText(r.message); toast('Message copied'); }
        setOpen(null);
      },
      onError: () => tab?.close(),
    });
  };
  return (
    <section aria-label="Ledger" className="min-w-0">
      <button type="button" onClick={back} className="mb-3 -ml-1.5 flex cursor-pointer items-center gap-0.5 font-medium text-petrol lg:hidden"><Icon name="left" />All khata</button>
      <Load q={party}>{p && <>
        <header>
          <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
            <div className="min-w-0"><h2 translate="no" className="truncate text-[26px] leading-tight font-semibold">{p.name}</h2><p className="text-muted">{[p.type === 'CUSTOMER' ? 'Customer' : 'Supplier', p.mobile].filter(Boolean).join(', ')}</p>{p.tags.length > 0 && <p className="mt-1.5 flex flex-wrap gap-1.5">{p.tags.map((t) => <Tag key={t}>{t}</Tag>)}</p>}</div>
            <div className="sm:text-right"><p className="text-muted">{balanceWord(p.balancePaise)}</p><p className={cx('figure mt-1 text-[40px]', p.balancePaise > 0 ? 'text-gave' : p.balancePaise < 0 ? 'text-got' : 'text-muted')}>{rupees(Math.abs(p.balancePaise))}</p></div>
          </div>
          {p.creditLimitPaise !== null && p.balancePaise > p.creditLimitPaise && <p className="mt-3 rounded-lg bg-marigold-soft px-3 py-2 text-[15px] font-medium">Over the credit limit of {rupees(p.creditLimitPaise)}</p>}
          <div className="mt-4 flex flex-wrap gap-2">
            {p.balancePaise > 0 && !p.archivedAt && <Button small onClick={() => setOpen('remind')}><Icon name="bell" />Remind</Button>}
            {!p.archivedAt && <Link href={`/app/bills/new?party=${id}`} className={btn('plain', true)}><Icon name="bill" />New bill</Link>}
            <Button small tone="plain" onClick={() => download(`${base}/statement/${id}`).catch((e) => toast(e.message, true))}><Icon name="file" />Statement PDF</Button>
            {!p.archivedAt && <Button small tone="plain" onClick={() => setOpen('link')}><Icon name="phone" />Their link</Button>}
            {links && p.type === 'CUSTOMER' && !p.archivedAt && <Button small tone="plain" onClick={() => setOpen('pay')}><Icon name="link" />Payment link</Button>}
            <Button small tone="plain" onClick={() => setOpen('edit')}><Icon name="edit" />{p.dueDate ? `Due ${niceDay(p.dueDate, { day: 'numeric', month: 'short' })}` : 'Edit or set due date'}</Button>
          </div>
        </header>
        <div className="mt-4"><Tabs label="Show" value={tab} onChange={setTab} options={[['entries', 'Entries'], ['about', 'Bills, notes and points']]} /></div>
        {tab === 'about' ? <About id={id} /> : <>
        {!p.archivedAt && <QuickEntry partyId={id} more={(form) => setOpen({ form })} />}
        <div className="mt-5"><Load q={first}>{rows.length ? <table className="w-full table-fixed">
          <thead><tr className="text-left text-sm text-muted"><th className="pb-2 pl-2 font-medium">Entry</th><th className="w-[27%] border-r-2 border-body pr-3 pb-2 text-right font-medium sm:w-[21%]">You gave</th><th className="w-[27%] pr-2 pb-2 text-right font-medium sm:w-[21%] sm:pr-3">You got</th><th className="hidden w-[21%] pr-2 pb-2 text-right font-medium sm:table-cell">Balance</th></tr></thead>
          <tbody>{rows.map((e, i) => { const month = e.entryDate.slice(0, 7); return <Fragment key={e.id}>
            {month !== rows[i - 1]?.entryDate.slice(0, 7) && <tr><th scope="rowgroup" className="bg-paper px-2 py-1.5 text-left text-sm font-medium max-sm:rounded-l-md">{niceDay(e.entryDate, { month: 'long', year: 'numeric' })}</th><td className="border-r-2 border-body bg-paper" /><td className="bg-paper" /><td className="hidden bg-paper sm:table-cell" /></tr>}
            <tr className="align-top hover:bg-paper/60 [&>td]:border-b [&>td]:border-line">
              <td className="p-0"><button type="button" onClick={() => setOpen({ entry: e })} className="w-full cursor-pointer px-2 py-2.5 text-left"><span className="block font-medium break-words">{e.note || (e.kind === 'GAVE' ? 'You gave' : 'You got')}</span><span className="block text-sm text-muted">{niceDay(e.entryDate, { day: 'numeric', month: 'short' })}{e.mode ? (e.mode === 'CASH' ? ', cash' : ', online') : ''}{e.fileId ? ', photo' : ''}<span className="block sm:hidden">Balance {rupees(Math.abs(e.balancePaise))}{e.balancePaise < 0 ? ' to give' : ''}</span></span></button></td>
              <td className="money !border-r-2 !border-r-body py-2.5 pr-3 text-right text-[17px] text-gave">{e.kind === 'GAVE' && rupees(e.amountPaise)}</td>
              <td className="money py-2.5 pr-2 text-right text-[17px] text-got sm:pr-3">{e.kind === 'GOT' && rupees(e.amountPaise)}</td>
              <td className="hidden py-2.5 pr-2 text-right text-muted tabular-nums sm:table-cell">{rupees(Math.abs(e.balancePaise))}{e.balancePaise < 0 && <span className="block text-sm">to give</span>}</td></tr></Fragment>; })}</tbody></table>
          : <Empty title="No entries yet">Write the first amount you gave or got.</Empty>}</Load></div>
        {first.data?.length === PAGE && !end && <Button tone="plain" className="mt-3 w-full" onClick={more}>Show older entries</Button>}</>}
        {p.archivedAt ? <div className="mt-4 flex items-center justify-between rounded-xl bg-paper p-4"><p>This khata is archived.</p>{can('entries') && <Button small busy={restore.isPending} onClick={() => restore.mutate()}>Restore</Button>}</div>
          : <div className="fixed inset-x-0 bottom-16 z-10 mb-[env(safe-area-inset-bottom)] grid grid-cols-2 gap-3 border-t border-line bg-white px-4 py-2.5 md:hidden"><Button tone="gave" onClick={() => setOpen({ form: 'GAVE' })}>You gave ₹</Button><Button tone="got" onClick={() => setOpen({ form: 'GOT' })}>You got ₹</Button></div>}
        <div aria-hidden className="h-14 md:hidden" />
      </>}</Load>
      {p && open === 'edit' && <Dialog title={`Edit ${p.name}`} onClose={() => setOpen(null)}><PartyForm type={p.type} party={p} done={() => setOpen(null)} archived={() => { setOpen(null); back(); }} /></Dialog>}
      {p && open === 'pay' && <Dialog title={`Payment link for ${p.name}`} onClose={() => setOpen(null)}><PayLinkForm party={p} max={Math.max(p.balancePaise, 0) || undefined} /></Dialog>}
      {p && open === 'link' && <Dialog title="Statement link" onClose={() => setOpen(null)}><LinkForm key={p.shareToken} party={p} done={() => setOpen(null)} /></Dialog>}
      {p && open === 'remind' && <Dialog title={`Remind ${p.name}`} onClose={() => setOpen(null)}><p className="mb-4 text-muted">They get the balance of {rupees(p.balancePaise)} and a link to check the entries. The message opens ready to send from your phone.</p><div className="grid gap-2"><Button disabled={!p.mobile || remind.isPending} onClick={() => send('WHATSAPP')}>WhatsApp</Button><Button tone="plain" disabled={!p.mobile || remind.isPending} onClick={() => send('SMS')}>SMS</Button><Button tone="plain" disabled={remind.isPending} onClick={() => send('SHARE')}>Copy message</Button></div>{!p.mobile && <p className="mt-3 text-sm text-muted">Add a mobile number to use WhatsApp or SMS.</p>}</Dialog>}
      {p && open && typeof open === 'object' && 'form' in open && <Dialog title={open.form === 'GAVE' ? `You gave ${p.name}` : `You got from ${p.name}`} onClose={() => setOpen(null)}><div className="mb-4"><Choice label="Which side" value={open.form} onChange={(form) => setOpen({ form })} options={[['GAVE', 'You gave'], ['GOT', 'You got']]} /></div><EntryForm partyId={id} kind={open.form} done={() => setOpen(null)} /></Dialog>}
      {p && open && typeof open === 'object' && 'entry' in open && <EntryView e={open.entry} partyId={id} close={() => setOpen(null)} />}
    </section>
  );
}
/** Writing on the page itself: amount, note, then which side. Photos and other details stay in the full form. */
function QuickEntry({ partyId, more }: { partyId: string; more: (kind: 'GAVE' | 'GOT') => void }) {
  const [round, setRound] = useState(0);
  return <QuickForm key={round} partyId={partyId} more={more} saved={() => setRound(round + 1)} again={round > 0} />;
}
function QuickForm({ partyId, more, saved, again }: { partyId: string; more: (kind: 'GAVE' | 'GOT') => void; saved: () => void; again: boolean }) {
  const clientId = useClientId();
  const [amount, setAmount] = useState(''); const [note, setNote] = useState(''); const [entryDate, setDate] = useState(today()); const [mode, setMode] = useState('');
  const paise = toPaise(amount);
  const tell = useTell();
  const save = useSave<'GAVE' | 'GOT', { id: string }>((kind, call) => call('POST', `/parties/${partyId}/entries`, { clientId, kind, amountPaise: paise, entryDate, note, mode: mode || undefined }), { say: 'Entry saved', then: (r) => { tell('entries', r.id); saved(); } });
  const off = !paise || !entryDate || save.isPending;
  return (
    <form aria-label="Add an entry" onSubmit={(e: FormEvent) => e.preventDefault()} className="mt-5 hidden rounded-xl bg-paper p-3 md:block">
      <div className="grid grid-cols-[minmax(110px,0.8fr)_1.4fr_150px_130px] gap-2">
        <AmountInput autoFocus={again} aria-label="Amount" placeholder="Amount" value={amount} onChange={(e) => setAmount(e.target.value)} aria-invalid={!!amount && !paise} />
        <Input aria-label="Details" placeholder="Details" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
        <DateInput aria-label="Date" required value={entryDate} onChange={(e) => setDate(e.target.value)} />
        <Select aria-label="Paid by" value={mode} onChange={(e) => setMode(e.target.value)}><option value="">No cash</option><option value="CASH">Cash</option><option value="ONLINE">Online</option></Select>
      </div>
      <div className="mt-2 flex items-center gap-2"><Button tone="gave" disabled={off} onClick={() => save.mutate('GAVE')}>You gave</Button><Button tone="got" disabled={off} onClick={() => save.mutate('GOT')}>You got</Button>
        <p className="flex-1 px-1 text-[15px] text-muted" aria-live="polite">{amount && !paise ? 'Enter an amount like 250 or 120+45' : paise && /[+-]/.test(amount) ? `Adds up to ${rupees(paise)}` : mode ? 'Also goes into your cashbook' : ''}</p>
        <Button tone="quiet" small onClick={() => more('GAVE')}><Icon name="camera" />With photo</Button></div>
    </form>
  );
}
function EntryView({ e, partyId, close }: { e: Entry; partyId: string; close: () => void }) {
  const { can } = useShop();
  const tell = useTell();
  const [mode, setMode] = useState<'view' | 'edit' | 'delete'>('view');
  const [past, setPast] = useState(false);
  const history = useGet<{ id: string; kind: 'GAVE' | 'GOT'; amountPaise: number; entryDate: string; note: string | null; createdAt: string; byName: string | null }[]>(past ? `/entries/${e.id}/history` : null);
  const del = useSave<void>((_, call) => call('DELETE', `/entries/${e.id}`), { say: 'Entry deleted', then: close });
  if (mode === 'edit') return <Dialog title="Edit entry" onClose={close}><EntryForm partyId={partyId} kind={e.kind} entry={e} done={close} /></Dialog>;
  return <Dialog side title={e.kind === 'GAVE' ? 'You gave' : 'You got'} onClose={close}>
    <p className={cx('figure text-[42px]', e.kind === 'GAVE' ? 'text-gave' : 'text-got')}>{rupees(e.amountPaise)}</p>
    <Facts className="my-4" rows={[['Date', niceDay(e.entryDate)], ['Details', e.note], ['Paid by', e.mode && (e.mode === 'CASH' ? 'Cash' : 'Online')], ['Added by', e.byName]]} />
    <Button small tone="plain" className="mr-2 mb-4" onClick={() => { close(); tell('entries', e.id, true); }}><Icon name="send" />Send message</Button>
    {e.replacesId && !past && <Button small tone="plain" className="mb-4" onClick={() => setPast(true)}>See what it was before</Button>}
    {past && <Load q={history}><h3 className="mb-1 font-semibold">Earlier versions</h3><ul className="mb-4 border-b border-line">{history.data?.slice(1).map((h) => <li key={h.id} className="flex justify-between gap-4 border-t border-line py-2"><span>{h.note || 'No details'}<span className="block text-sm text-muted">{niceDay(h.entryDate)}, by {h.byName}</span></span><span className="text-right"><b className={cx('money', h.kind === 'GAVE' ? 'text-gave' : 'text-got')}>{rupees(h.amountPaise)}</b><span className="block text-sm text-muted">{h.kind === 'GAVE' ? 'You gave' : 'You got'}</span></span></li>)}</ul></Load>}
    {e.fileId && <Picture id={e.fileId} className="mb-4 max-h-64 rounded-md border border-line" />}
    {e.billId ? <Link href={`/app/bills/view?id=${e.billId}`} className={btn('plain')}>Open bill</Link>
      : !can('entries') ? <p className="text-muted">Ask a manager or the owner to change entries.</p>
      : mode === 'delete' ? <div><p className="mb-3 font-medium">Delete this entry? The balance changes for this contact{e.mode ? ' and in the cashbook' : ''}.</p><div className="flex gap-2"><Button tone="gave" busy={del.isPending} onClick={() => del.mutate()}>Delete entry</Button><Button tone="plain" onClick={() => setMode('view')}>Keep it</Button></div></div>
      : <div className="flex gap-2">{e.source !== 'LOYALTY' && <Button tone="plain" onClick={() => setMode('edit')}>Edit</Button>}<Button tone="danger" onClick={() => setMode('delete')}>Delete</Button></div>}
  </Dialog>;
}
