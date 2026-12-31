'use client';
import { type ChangeEvent, type FormEvent, useRef, useState } from 'react';
import { STATES, fromPaise, niceDay, rupees, toPaise, today } from '@/lib/format';
import { usePhoto } from '@/lib/photo';
import { useGet, useSave, useShop } from '@/lib/shop';
import { useTell } from '@/lib/tell';
import type { Entry, Party, PriceList } from '@/lib/types';
import { AmountInput, Button, Check, Choice, DateInput, Field, Input, Select, btn, useToast } from '@/lib/ui';
import { HOME } from '@/lib/site';

/** One id per opened form: pressing Save twice, or retrying on a bad connection, still saves one record. */
export const useClientId = () => useState(() => crypto.randomUUID())[0];

export function EntryForm({ partyId, kind, entry, done }: { partyId: string; kind: 'GAVE' | 'GOT'; entry?: Entry; done: () => void }) {
  const clientId = useClientId();
  const [amount, setAmount] = useState(fromPaise(entry?.amountPaise));
  const [note, setNote] = useState(entry?.note ?? '');
  const [entryDate, setDate] = useState(entry?.entryDate ?? today());
  const [mode, setMode] = useState<'NONE' | 'CASH' | 'ONLINE'>(entry?.mode ?? 'NONE');
  const photo = usePhoto(entry?.fileId);
  const paise = toPaise(amount);
  const tell = useTell();
  const save = useSave<void, { id: string }>(async (_, call) => {
    const body = { kind, amountPaise: paise, entryDate, note, mode: mode === 'NONE' ? undefined : mode, fileId: await photo.upload() };
    return entry ? call('PATCH', `/entries/${entry.id}`, body) : call('POST', `/parties/${partyId}/entries`, { ...body, clientId });
  }, { say: 'Entry saved', then: (r) => { if (!entry) tell('entries', r.id); done(); } });
  return <form className="space-y-4" onSubmit={(e: FormEvent) => { e.preventDefault(); if (paise) save.mutate(); }}>
    <Field label="Amount" hint={/[+-]/.test(amount) && paise !== null ? `Adds up to ${rupees(paise)}` : 'You can add up here, like 120+45'} error={amount && !paise ? 'Enter an amount like 250 or 120+45' : null}><AmountInput big autoFocus required value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
    <Field label="Details"><Input maxLength={500} placeholder="Item name, bill number or note" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
    <Field label="Date"><DateInput required value={entryDate} onChange={(e) => setDate(e.target.value)} /></Field>
    <div><p className="mb-1 text-[15px] font-medium">Did money change hands?</p><Choice label="Did money change hands?" value={mode} onChange={setMode} options={[['NONE', kind === 'GAVE' ? 'No, goods' : 'Not in cashbook'], ['CASH', 'Cash'], ['ONLINE', 'Online']]} /><p className="mt-1 text-sm text-muted">Cash and online also go into your cashbook.</p></div>
    <Field label={entry?.fileId ? 'Replace photo' : 'Photo of the bill'}>{photo.input}</Field>
    <Button type="submit" tone={kind === 'GAVE' ? 'gave' : 'got'} busy={save.isPending} disabled={!paise} className="w-full">Save entry</Button>
  </form>;
}

/** `known` fills in what is already known about someone new, such as from their bill. */
export function PartyForm({ type, party, name = '', known: k, done, archived }: { type: Party['type']; party?: Party; name?: string; known?: { mobile?: string | null; gstin?: string | null }; done: (p: Party) => void; archived?: () => void }) {
  const { can } = useShop();
  const [v, setV] = useState({ name: party?.name ?? (/^[+\d\s]*$/.test(name) ? '' : name), mobile: party?.mobile ?? k?.mobile ?? (/^[+\d\s]+$/.test(name) ? name : ''), address: party?.address ?? '', gstin: party?.gstin ?? k?.gstin ?? '', stateCode: party?.stateCode ?? '', notes: party?.notes ?? '', dueDate: party?.promisedOn ?? '', priceListId: party?.priceListId ?? '' });
  const [tags, setTags] = useState(party?.tags.join(', ') ?? '');
  const [autoRemind, setAuto] = useState(party?.autoRemind ?? true);
  const lists = useGet<PriceList[]>('/price-lists');
  const known = useGet<string[]>('/tags');
  const [limit, setLimit] = useState(party?.creditLimitPaise != null ? String(party.creditLimitPaise / 100) : '');
  const [opening, setOpening] = useState('');
  const [side, setSide] = useState<'get' | 'give'>(type === 'CUSTOMER' ? 'get' : 'give');
  const [sure, setSure] = useState(false);
  const text = (k: keyof typeof v) => ({ value: v[k], onChange: (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value }) });
  const bad = (s: string) => (s && toPaise(s) === null ? 'Enter an amount like 5000' : null);
  const save = useSave<void, Party>((_, call) => {
    const body = { ...Object.fromEntries(Object.entries(v).filter(([, x]) => party || x).map(([k, x]) => [k, x || null])), ...(limit ? { creditLimitPaise: toPaise(limit) } : party ? { creditLimitPaise: null } : {}), tags: [...new Set(tags.split(',').map((t) => t.trim()).filter(Boolean))], ...(type === 'CUSTOMER' ? { autoRemind } : {}) };
    const o = opening ? toPaise(opening)! : 0;
    return party ? call('PATCH', `/parties/${party.id}`, body) : call('POST', '/parties', { ...body, type, ...(o ? { openingPaise: side === 'get' ? o : -o } : {}) });
  }, { say: party ? 'Changes saved' : 'Added', then: done });
  const archive = useSave<void>((_, call) => call('DELETE', `/parties/${party!.id}`), { say: 'Archived', then: archived });
  return <form className="space-y-4" onSubmit={(e: FormEvent) => { e.preventDefault(); if (!bad(limit) && !bad(opening)) save.mutate(); }}>
    <Field label="Name"><Input required autoFocus={!party} maxLength={120} {...text('name')} /></Field>
    <Field label="Mobile number" hint="Needed for WhatsApp and SMS reminders"><Input type="tel" placeholder="98765 43210" {...text('mobile')} /></Field>
    {!party && <Field label="Old balance" error={bad(opening)}><div className="grid grid-cols-[1fr_auto] gap-2"><AmountInput value={opening} onChange={(e) => setOpening(e.target.value)} /><Choice label="Old balance is" value={side} onChange={setSide} options={[['get', "You'll get"], ['give', "You'll give"]]} /></div></Field>}
    {party && <Field label="They will pay on" hint={party.dueDate && !party.promisedOn ? `Their oldest unpaid bill is due on ${niceDay(party.dueDate)}. Choose a date only if they agreed on another.` : 'Leave empty to use the due dates on their bills'}><DateInput {...text('dueDate')} /></Field>}
    <details open={!!(k?.gstin || party?.gstin || party?.address || party?.creditLimitPaise || party?.tags.length || party?.priceListId)}><summary className="cursor-pointer font-medium text-petrol">GST, address, tags and credit limit</summary><div className="mt-3 space-y-4">
      <Field label="GSTIN"><Input maxLength={15} className="uppercase" {...text('gstin')} /></Field>
      <Field label="State"><Select {...text('stateCode')}><option value="">Same as my shop</option>{STATES.map(([c, n]) => <option key={c} value={c}>{n}</option>)}</Select></Field>
      <Field label="Address"><Input maxLength={400} {...text('address')} /></Field>
      <Field label="Credit limit" hint="You see a warning when the balance goes above this" error={bad(limit)}><AmountInput value={limit} onChange={(e) => setLimit(e.target.value)} /></Field>
      {type === 'CUSTOMER' && !!lists.data?.length && <Field label="Price list" hint="These prices fill in on their bills"><Select {...text('priceListId')}><option value="">Usual prices</option>{lists.data.map((l) => <option translate="no" key={l.id} value={l.id}>{l.name}</option>)}</Select></Field>}
      <Field label="Tags" hint={known.data?.length ? `Used so far: ${known.data.slice(0, 8).join(', ')}` : 'Separate with commas, like Hotel, Weekly'}><Input maxLength={300} value={tags} onChange={(e) => setTags(e.target.value)} /></Field>
      <Field label="Private note"><Input maxLength={500} {...text('notes')} /></Field>
      {type === 'CUSTOMER' && <Check label="Include in automatic reminders" checked={autoRemind} onChange={(e) => setAuto(e.target.checked)} />}</div></details>
    <Button type="submit" busy={save.isPending} className="w-full">{party ? 'Save changes' : `Add ${type === 'CUSTOMER' ? 'customer' : 'supplier'}`}</Button>
    {party && can('entries') && !party.archivedAt && <div className="flex flex-wrap gap-2 border-t border-line pt-4">{sure ? <><p className="w-full">Archive {party.name}? The entries stay saved and you can restore it from the Archived tab.</p><Button small tone="gave" busy={archive.isPending} onClick={() => archive.mutate()}>Archive</Button><Button small tone="plain" onClick={() => setSure(false)}>Keep</Button></> : <Button small tone="danger" onClick={() => setSure(true)}>Archive</Button>}</div>}
  </form>;
}

/** The page a customer opens from a reminder: its link, last day and PIN. */
export function LinkForm({ party, done }: { party: Party; done: () => void }) {
  const { can } = useShop();
  const toast = useToast();
  const url = `${location.origin}${HOME}/s?t=${party.shareToken}`;
  const [expiresOn, setExpires] = useState(party.shareExpiresOn ?? '');
  const [pin, setPin] = useState('');
  const [locked, setLocked] = useState(party.shareHasPin);
  const save = useSave<void>((_, call) => call('PATCH', `/parties/${party.id}/link`, { expiresOn: expiresOn || null, ...(!locked ? { pin: null } : pin ? { pin } : {}) }), { say: 'Link settings saved', then: done });
  const reset = useSave<void>((_, call) => call('POST', `/parties/${party.id}/reset-link`), { say: 'Old links stopped working' });
  return <div className="space-y-4"><p translate="no">{party.name} sees their entries and balance on this page, without a login.</p>
    <div className="flex gap-2"><Input readOnly aria-label="Statement link" value={url} onFocus={(e) => e.target.select()} /><Button tone="plain" onClick={() => navigator.clipboard.writeText(url).then(() => toast('Link copied'), () => toast('Select the link and copy it', true))}>Copy</Button></div>
    <a href={url} target="_blank" rel="noreferrer" className={btn('quiet', true)}>See what they see</a>
    {can('entries') && <form className="space-y-4 border-t border-line pt-4" onSubmit={(e: FormEvent) => { e.preventDefault(); save.mutate(); }}>
      <Field label="Stops working after" hint="Leave empty to keep it open"><DateInput min={today()} value={expiresOn} onChange={(e) => setExpires(e.target.value)} /></Field>
      <Check label="Ask for a PIN" hint="Tell them the PIN yourself. It is not written in reminders." checked={locked} onChange={(e) => setLocked(e.target.checked)} />
      {locked && <Field label={party.shareHasPin ? 'New PIN' : 'PIN'} hint={party.shareHasPin ? 'Leave empty to keep the PIN you set' : '4 to 6 digits'}><Input inputMode="numeric" pattern="\d{4,6}" title="4 to 6 digits" maxLength={6} required={!party.shareHasPin} value={pin} onChange={(e) => setPin(e.target.value)} /></Field>}
      <div className="flex flex-wrap gap-2"><Button type="submit" busy={save.isPending}>Save</Button><Button tone="plain" busy={reset.isPending} onClick={() => reset.mutate()}>Make a new link</Button></div></form>}</div>;
}

/** Splits CSV text, with quoted values, commas inside quotes and Windows line ends. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [[]];
  let cell = '', quoted = false;
  const push = () => { rows[rows.length - 1].push(cell.trim()); cell = ''; };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) { if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') quoted = false; else cell += ch; }
    else if (ch === '"') quoted = true;
    else if (ch === ',') push();
    else if (ch === '\n') { push(); rows.push([]); }
    else if (ch !== '\r' && ch !== '\uFEFF') cell += ch;
  }
  push();
  return rows.filter((r) => r.some(Boolean));
}
export function ImportForm({ type, done }: { type: Party['type']; done: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useState<{ name: string; mobile?: string; openingPaise?: number }[]>([]);
  const [error, setError] = useState('');
  const [skipped, setSkipped] = useState<{ row: number; name: string; reason: string }[] | null>(null);
  const read = async (e: ChangeEvent<HTMLInputElement>) => {
    setRows([]); setError('');
    const f = e.target.files?.[0];
    if (!f) return;
    const lines = parseCsv(await f.text());
    if (/name/i.test(lines[0]?.[0] ?? '')) lines.shift();
    const out = [];
    for (const [i, [name, mobile, bal]] of lines.entries()) {
      const p = bal ? toPaise(bal.replace(/^-/, '')) : 0;
      const digits = mobile?.replace(/\D/g, '');
      if (!name || p === null || (digits && !/^(91|0)?[6-9]\d{9}$/.test(digits))) return setError(`Row ${i + 1} (${name || 'no name'}) has a wrong ${!name ? 'name' : p === null ? 'balance' : 'mobile number'}. Fix it and choose the file again.`);
      out.push({ name, ...(mobile ? { mobile } : {}), ...(p ? { openingPaise: bal.startsWith('-') ? -p : p } : {}) });
    }
    if (!out.length || out.length > 1000) return setError('Use a file with 1 to 1,000 rows.');
    setRows(out);
  };
  const save = useSave<void, { added: number; skipped: { row: number; name: string; reason: string }[] }>((_, call) => call('POST', '/parties/import', { rows: rows.map((r) => ({ ...r, type })) }), { say: 'Import finished', then: (r) => (r.skipped.length ? setSkipped(r.skipped) : done()) });
  if (skipped) return <div><p className="mb-3">These rows were not added:</p><ul className="mb-4 max-h-60 overflow-y-auto">{skipped.map((s) => <li translate="no" key={s.row} className="border-t border-line py-2">{s.name}: {s.reason}</li>)}</ul><Button onClick={done}>Close</Button></div>;
  return <div className="space-y-4"><p>The file needs three columns: name, mobile number, balance. A plain balance means they owe you. Put a minus sign if you owe them.</p><pre className="overflow-x-auto rounded-md bg-paper p-3 text-[15px]" style={{ fontFamily: 'inherit' }}>{'Meena, 9876543210, 1250\nRavi Traders, 9811122233, -800'}</pre>
    <input ref={input} type="file" accept=".csv,text/csv" aria-label="CSV file" onChange={read} />{error && <p role="alert" className="text-gave">{error}</p>}
    <Button className="w-full" disabled={!rows.length} busy={save.isPending} onClick={() => save.mutate()}>{rows.length ? `Import ${rows.length} ${type === 'CUSTOMER' ? 'customers' : 'suppliers'}` : 'Choose a file first'}</Button></div>;
}
