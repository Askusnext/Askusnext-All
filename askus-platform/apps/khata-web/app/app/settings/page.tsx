'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { ApiError, api, fromErp, session } from '@/lib/api';
import { when } from '@/lib/bell';
import { fromPaise, rupees, toPaise } from '@/lib/format';
import { Picture, usePhoto } from '@/lib/photo';
import { useGet, useSave, useShop } from '@/lib/shop';
import { ShopForm } from '@/lib/shop-form';
import { at } from '@/lib/site';
import { btn } from '@/lib/btn';
import { UpiQr } from '@/lib/upi';
import { LANGS } from '@/lib/lang/langs';
import { LangPick } from '@/lib/lang/pick';
import { AmountInput, Button, Check, Dialog, Empty, Field, Input, Load, PageHead, Select, Tabs, cx, useToast } from '@/lib/ui';
import { BillLook } from './bill-look';
import { Coupons } from './coupons';
import { Payments } from './payments';
import { PushSwitch, stopPush } from '@/lib/push';
import { PlanTab } from './plan';
import { Software } from './software';
import { Team } from './team';

type Tab = 'account' | 'shop' | 'team' | 'approvals' | 'coupons' | 'plan' | 'activity' | 'qr' | 'look' | 'payments' | 'software';
export default function Settings() {
  const { can, shop } = useShop();
  const router = useRouter();
  const asked = useSearchParams().get('tab') as Tab | null;
  const tabs: [Tab, string][] = [...(can('shop') ? ([['shop', 'Shop details'], ['look', 'Bill design'], ['team', 'Team'], ['approvals', 'Approvals'], ['coupons', 'Coupons']] as [Tab, string][]) : []), ['qr', 'My UPI QR'], ...(can('shop') ? ([['payments', 'Payment links'], ...(can('owner') ? [['software', 'Other software']] : []), ['plan', 'Plan'], ['activity', 'Activity']] as [Tab, string][]) : []), ['account', 'My account']];
  const tab = tabs.find(([t]) => t === asked)?.[0] ?? tabs[0][0];
  return <div className="max-w-5xl"><PageHead title="Settings" /><div className="gap-10 xl:grid xl:grid-cols-[190px_minmax(0,48rem)]">
    <nav aria-label="Settings" className="hidden xl:block"><ul className="sticky top-7 space-y-0.5">{tabs.map(([t, name]) => <li key={t}><Link href={`/app/settings?tab=${t}`} replace scroll={false} aria-current={t === tab ? 'page' : undefined} className={cx('flex h-10 items-center rounded-lg px-3 font-medium', t === tab ? 'bg-petrol-soft text-petrol' : 'text-body/80 hover:bg-paper')}>{name}</Link></li>)}</ul></nav>
    <div className="xl:hidden"><Tabs label="Settings" value={tab} onChange={(t) => router.replace(`/app/settings?tab=${t}`, { scroll: false })} options={tabs} /></div>
    <div className="min-w-0 max-xl:pt-6">{tab === 'shop' ? <ShopTab /> : tab === 'look' ? <BillLook key={shop.id} /> : tab === 'payments' ? <Payments /> : tab === 'software' ? <Software /> : tab === 'team' ? <Team /> : tab === 'approvals' ? <Limits /> : tab === 'coupons' ? <Coupons /> : tab === 'plan' ? <PlanTab /> : tab === 'activity' ? <Activity /> : tab === 'qr' ? <Qr /> : <Account />}</div></div></div>;
}
/** For the counter: the customer scans and pays straight into the shop's own account. */
function Qr() {
  const { shop, can } = useShop();
  const [amount, setAmount] = useState('');
  const paise = amount ? toPaise(amount) : 0;
  if (!shop.upiId) return <Empty title="Add your UPI ID first">{can('shop') ? 'Write it under Shop details. The QR code then shows here, on bills and on statements.' : 'Ask the owner or a manager to add it under Shop details.'}</Empty>;
  return <div className="grid items-center gap-8 sm:grid-cols-[auto_1fr]"><UpiQr shop={shop} paise={paise ?? 0} />
    <div className="space-y-3"><Field label="Amount to collect" hint="Leave empty to let the customer type it" error={paise === null ? 'Enter an amount like 250' : null}><AmountInput big value={amount} onChange={(e) => setAmount(e.target.value)} /></Field><p className="text-muted">The money goes to {shop.upiId}. This app is not told when it arrives, so check your bank message, then write “You got” in the khata.</p></div></div>;
}
function ShopTab() {
  const { shop, can } = useShop();
  const client = useQueryClient();
  const [sure, setSure] = useState(false);
  const [typed, setTyped] = useState('');
  const refresh = () => client.invalidateQueries({ queryKey: ['shops'] });
  const save = useSave<object>((v, call) => call('PATCH', '', v), { say: 'Changes saved', then: refresh });
  const del = useSave<void>((_, call) => call('DELETE', ''), { say: 'Shop deleted', then: () => { localStorage.removeItem('khata_shop'); location.assign(at('/app')); } });
  return <><Logo key={shop.logoFileId ?? 'none'} /><ShopForm key={shop.id} shop={shop} label="Save changes" busy={save.isPending} onSave={(v) => save.mutate(v)} />
    <Rules />
    {can('owner') && <div className="mt-10 border-t border-line pt-5"><h2 className="font-bold">Delete this shop</h2><p className="mb-3 text-muted">You and your team lose access to its khata, bills and stock.</p><Button tone="danger" onClick={() => setSure(true)}>Delete shop</Button></div>}
    {sure && <Dialog title={`Delete ${shop.name}?`} onClose={() => setSure(false)}><form onSubmit={(e: FormEvent) => { e.preventDefault(); del.mutate(); }} className="space-y-4"><Field label={`Type ${shop.name} to confirm`}><Input autoFocus value={typed} onChange={(e) => setTyped(e.target.value)} /></Field><Button type="submit" tone="gave" disabled={typed.trim() !== shop.name} busy={del.isPending}>Delete shop</Button></form></Dialog>}</>;
}
function Logo() {
  const { shop } = useShop();
  const client = useQueryClient();
  const logo = usePhoto(shop.logoFileId, 500, 'image/png');
  const save = useSave<boolean>(async (clear, call) => call('PATCH', '', { logoFileId: clear ? null : await logo.upload() }), { say: 'Logo saved', then: () => client.invalidateQueries({ queryKey: ['shops'] }) });
  return <section className="mb-6 flex flex-wrap items-center gap-5 border-b border-line pb-6">{shop.logoFileId && <Picture id={shop.logoFileId} alt={`Logo of ${shop.name}`} className="size-20 rounded-xl border border-line object-contain p-1" />}<div className="min-w-0 flex-1 basis-64"><Field label="Logo" hint="Printed on bills and shown in your online shop">{logo.input}</Field></div><div className="flex gap-2">{logo.picked && <Button busy={save.isPending} onClick={() => save.mutate(false)}>Save logo</Button>}{shop.logoFileId && !logo.picked && <Button tone="danger" busy={save.isPending} onClick={() => save.mutate(true)}>Remove</Button>}</div></section>;
}
/** Choices about how the shop works, saved together. */
function Rules() {
  const { shop } = useShop();
  const client = useQueryClient();
  const [negative, setNegative] = useState(shop.allowNegativeStock); const [summary, setSummary] = useState(shop.dailySummary); const [weekly, setWeekly] = useState(shop.weeklySummary); const [monthly, setMonthly] = useState(shop.monthlyReport); const [points, setPoints] = useState(!!shop.loyaltyEarnPaise); const [tell, setTell] = useState(shop.tellCustomers); const [lang, setLang] = useState(shop.messageLang);
  const [earn, setEarn] = useState(fromPaise(shop.loyaltyEarnPaise) || '100'); const [worth, setWorth] = useState(fromPaise(shop.loyaltyValuePaise) || '1');
  const e = toPaise(earn), w = toPaise(worth);
  const bad = points && (!e || e < 100 || !w);
  const save = useSave<void>((_, call) => call('PATCH', '', { allowNegativeStock: negative, dailySummary: summary, weeklySummary: weekly, monthlyReport: monthly, tellCustomers: tell, messageLang: lang, loyaltyEarnPaise: points ? e : null, loyaltyValuePaise: points ? w : null }), { say: 'Changes saved', then: () => client.invalidateQueries({ queryKey: ['shops'] }) });
  return <form className="mt-10 space-y-4 border-t border-line pt-6" onSubmit={(x: FormEvent) => { x.preventDefault(); if (!bad) save.mutate(); }}><h2 className="text-lg font-semibold">How your shop works</h2>
    <Check label="Offer to tell the customer after each entry" hint="The message opens in your own WhatsApp or SMS. You press send, so it costs nothing extra." checked={tell} onChange={(x) => setTell(x.target.checked)} />
    <div className="max-w-xs"><Field label="Language of messages to customers" hint="For reminders too"><Select translate="no" value={lang} onChange={(x) => setLang(x.target.value)}>{LANGS.map(([k, name]) => <option key={k} value={k}>{name}</option>)}</Select></Field></div>
    <Check label="Allow selling more than the stock shown" hint="Off means a bill cannot be saved when the item has run out" checked={negative} onChange={(x) => setNegative(x.target.checked)} />
    <Check label="Tell me each evening how the day went" hint="Sales, money collected and cash in hand, under the bell" checked={summary} onChange={(x) => setSummary(x.target.checked)} />
    <Check label="Tell me each Monday how the week went" hint="Last week’s sales, profit and dues, beside the week before" checked={weekly} onChange={(x) => setWeekly(x.target.checked)} />
    <Check label="Make a report for each month" hint="Ready on the 1st, with profit, GST and dues, to keep as PDF or Excel" checked={monthly} onChange={(x) => setMonthly(x.target.checked)} />
    <Check label="Give points to regular customers" hint="They earn points on sale bills, and you take points off what they owe" checked={points} onChange={(x) => setPoints(x.target.checked)} />
    {points && <div className="grid max-w-md grid-cols-2 gap-4 border-l-2 border-body pl-5"><Field label="One point for every" error={!e || e < 100 ? 'At least ₹1' : null}><AmountInput value={earn} onChange={(x) => setEarn(x.target.value)} /></Field><Field label="Each point is worth" error={!w ? 'Enter an amount' : null}><AmountInput value={worth} onChange={(x) => setWorth(x.target.value)} /></Field>{!!e && !!w && <p className="col-span-2 text-[15px] text-muted">This gives back about {Number(((w * 100) / e).toFixed(2))}% of what they spend.</p>}</div>}
    <Button type="submit" disabled={bad} busy={save.isPending}>Save</Button></form>;
}
/** Above these, someone without the right to approve has to ask first. */
function Limits() {
  const { shop, can } = useShop();
  const client = useQueryClient();
  const [discount, setDiscount] = useState(shop.approveDiscountBps === null ? '' : String(shop.approveDiscountBps / 100));
  const start = (p: number | null) => (p === null ? '' : String(p / 100));
  const [back, setBack] = useState(start(shop.approveReturnPaise)); const [buy, setBuy] = useState(start(shop.approvePurchasePaise));
  // A percentage has two decimals at most, the same as an amount.
  const d = discount.trim() ? toPaise(discount) : null, r = back.trim() ? toPaise(back) : null, b = buy.trim() ? toPaise(buy) : null;
  const wrong = { d: !!discount.trim() && (d === null || d > 10000), r: !!back.trim() && r === null, b: !!buy.trim() && b === null };
  const save = useSave<void>((_, call) => call('PATCH', '', { approveDiscountBps: d, approveReturnPaise: r, approvePurchasePaise: b }), { say: 'Limits saved', then: () => client.invalidateQueries({ queryKey: ['shops'] }) });
  if (!can('approve')) return <p className="text-muted">Only someone who can approve may change these limits.</p>;
  return <form className="max-w-lg space-y-5" onSubmit={(e: FormEvent) => { e.preventDefault(); if (!Object.values(wrong).some(Boolean)) save.mutate(); }}>
    <p>When someone on your team goes above a limit, they can ask. You get a notification and decide. Owners, managers and roles with “Approve requests” are never stopped. Leave a box empty for no limit.</p>
    <Field label="Discount above, in %" hint="Counts both a discount and a price lower than the one saved for the item. Coupons do not count." error={wrong.d ? 'Enter a percentage from 0 to 100' : null}><Input inputMode="decimal" placeholder="No limit" className="!w-40" value={discount} onChange={(e) => setDiscount(e.target.value)} /></Field>
    <Field label="Sale return above" error={wrong.r ? 'Enter an amount like 2000' : null}><AmountInput placeholder="No limit" className="!w-40" value={back} onChange={(e) => setBack(e.target.value)} /></Field>
    <Field label="Purchase or purchase order above" error={wrong.b ? 'Enter an amount like 50000' : null}><AmountInput placeholder="No limit" className="!w-40" value={buy} onChange={(e) => setBuy(e.target.value)} /></Field>
    <p className="text-muted">Changing or cancelling a saved bill always needs approval from people who cannot do it themselves.</p>
    <Button type="submit" disabled={Object.values(wrong).some(Boolean)} busy={save.isPending}>Save limits</Button></form>;
}
function Activity() {
  const [offset, setOffset] = useState(0);
  const q = useGet<{ id: string; summary: string; createdAt: string; byName: string }[]>(`/activity?offset=${offset}`);
  return <Load q={q}><ul className="border-b border-line">{q.data?.map((a) => <li key={a.id} className="border-t border-line py-2.5"><span className="font-medium">{a.summary}</span><span className="block text-sm text-muted">{a.byName}, {new Date(a.createdAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })}</span></li>)}</ul><div className="mt-3 flex gap-2">{offset > 0 && <Button small tone="plain" onClick={() => setOffset(offset - 50)}>Newer</Button>}{q.data?.length === 50 && <Button small tone="plain" onClick={() => setOffset(offset + 50)}>Older</Button>}</div></Load>;
}
const Speak = () => <div className="mt-8 max-w-56"><Field label="Language"><LangPick /></Field></div>;
function Account() {
  const toast = useToast();
  const q = useQuery({ queryKey: ['me'], queryFn: () => api<{ mobile: string; fullName: string | null }>('GET', '/auth/me') });
  const [name, setName] = useState<string | null>(null);
  const client = useQueryClient();
  const save = useMutation<unknown, ApiError>({ mutationFn: () => api('PATCH', '/auth/me', { fullName: name }), onSuccess: () => { toast('Name saved'); return client.invalidateQueries({ queryKey: ['me'] }); }, onError: (e) => toast(e.message, true) });
  const logout = async () => { const s = session.get(); try { await stopPush(); if (s) await api('POST', '/auth/logout', { refreshToken: s.refreshToken }); } catch { /* signed out on this device anyway */ } session.clear(); location.assign(at('/login')); };
  // Someone who works for Askus has their name in the staff list, and signs out in the ERP.
  if (fromErp()) return <Load q={q}><p className="font-medium">{q.data?.fullName ?? 'Askus team'}</p><p className="mb-4 text-muted">Mobile number {q.data?.mobile}. You are signed in through Askus ERP.</p><a href="/" className={btn('plain')}>Back to Askus ERP</a><Speak /><PushSwitch /><Devices /></Load>;
  return <Load q={q}><form className="max-w-md space-y-4" onSubmit={(e: FormEvent) => { e.preventDefault(); save.mutate(); }}><Field label="Your name"><Input required maxLength={120} value={name ?? q.data?.fullName ?? ''} onChange={(e) => setName(e.target.value)} /></Field><p className="text-muted">Mobile number {q.data?.mobile}</p><div className="flex gap-2"><Button type="submit" busy={save.isPending} disabled={!name?.trim()}>Save name</Button><Button tone="plain" onClick={logout}>Log out</Button></div></form><Speak /><PushSwitch /><Devices /></Load>;
}
interface Device { id: string; device: string; signedInAt: string; lastUsedAt: string; current: boolean }
function Devices() {
  const toast = useToast();
  const client = useQueryClient();
  const q = useQuery({ queryKey: ['devices'], queryFn: () => api<Device[]>('GET', '/auth/sessions') });
  const end = useMutation<unknown, ApiError, string | null>({ mutationFn: (id) => (id ? api('DELETE', `/auth/sessions/${id}`) : api('POST', '/auth/sessions/end-others')), onSuccess: () => { toast('Logged out there'); return client.invalidateQueries({ queryKey: ['devices'] }); }, onError: (e) => toast(e.message, true) });
  return <section className="mt-10 max-w-xl"><h2 className="text-lg font-semibold">Where you are logged in</h2><p className="mb-3 text-muted">Log out a phone you lost or gave away. It stops working there right away.</p><Load q={q}><ul className="border-b border-line">{q.data?.map((d) => <li key={d.id} className="flex items-center justify-between gap-4 border-t border-line py-2.5"><span><span className="font-medium">{d.device}</span><span className="block text-sm text-muted">{d.current ? 'This device' : `Last used ${when(d.lastUsedAt)}`}</span></span>{!d.current && <Button small tone="danger" disabled={end.isPending} onClick={() => end.mutate(d.id)}>Log out</Button>}</li>)}</ul>{(q.data?.length ?? 0) > 1 && <Button tone="plain" className="mt-4" busy={end.isPending} onClick={() => end.mutate(null)}>Log out everywhere else</Button>}</Load></section>;
}
