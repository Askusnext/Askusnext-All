'use client';
import { niceDay, rupees } from '@/lib/format';
import { useGet, useSave, useShop } from '@/lib/shop';
import { Button, Load, Tag } from '@/lib/ui';

interface Plan { code: string; name: string; pricePaise: number | null; teamLimit: number | null; reminderLimit: number | null; onlineShop: boolean; api: boolean; paidUntil?: string | null }
interface View { current: Plan; plans: Plan[]; payments: { id: string; name: string; amountPaise: number; paidAt: string; fromDate: string; toDate: string }[]; used: { team: number; reminders: number }; canPay: boolean }
const has = (p: Plan) => [p.teamLimit === null ? 'Any number of team members' : `${p.teamLimit} team members`, p.reminderLimit === null ? 'Any number of automatic messages' : `${p.reminderLimit.toLocaleString('en-IN')} automatic messages a month`, p.onlineShop ? 'Online shop' : 'No online shop', ...(p.api ? ['Connecting other software'] : [])];
export function PlanTab() {
  const { can } = useShop();
  const q = useGet<View>('/plan');
  // The browser only opens Razorpay's page. The plan changes when Razorpay tells the server, not when the page comes back.
  const buy = useSave<string, { url: string }>((plan, call) => call('POST', '/plan/checkout', { plan }), { then: (r) => location.assign(r.url) });
  const d = q.data;
  // A list of plans nobody can buy would only confuse people.
  const onSale = d?.plans.some((p) => p.pricePaise);
  return <Load q={q}>{d && <div className="space-y-10"><section className="rounded-xl bg-paper p-5"><p className="text-muted">Your plan</p><p className="text-2xl font-semibold">{d.current.name}</p><p className="mt-1">{d.current.paidUntil ? `Paid until ${niceDay(d.current.paidUntil)}.` : 'Free, for as long as you like.'} {d.used.team} {d.used.team === 1 ? 'person' : 'people'} in the team, {d.used.reminders} automatic {d.used.reminders === 1 ? 'message' : 'messages'} this month.</p><p className="mt-3 text-[15px] text-muted">{onSale ? `When a paid plan ends, you go back to ${d.plans[0].name}. You` : 'There are no paid plans yet, so nothing is locked. You'} can always see and download all your records.</p></section>
    {onSale && <section><h2 className="mb-2 text-lg font-semibold">Plans</h2><ul className="border-b border-line">{d.plans.map((p) => { const mine = p.code === d.current.code; return <li key={p.code} className="flex flex-wrap items-start justify-between gap-4 border-t border-line py-4"><div className="min-w-0 flex-1 basis-64"><p className="flex items-center gap-2 text-lg font-semibold">{p.name}{mine && <Tag>Yours</Tag>}</p><p className="text-muted">{has(p).join(', ')}</p></div><div className="flex items-center gap-4"><p className="text-right">{p.pricePaise ? <><b className="money text-lg">{rupees(p.pricePaise)}</b><span className="block text-sm text-muted">a month</span></> : p.code === d.plans[0].code ? <b className="font-semibold">Free</b> : <span className="text-muted">Ask us</span>}</p>
      {can('owner') && !!p.pricePaise && <Button small disabled={!d.canPay || buy.isPending || (!mine && !!d.current.paidUntil)} onClick={() => buy.mutate(p.code)}>{mine ? 'Add a month' : 'Choose'}</Button>}</div></li>; })}</ul>
      {!d.canPay && <p className="mt-3 text-muted">Paying for a plan is not set up on this server yet.</p>}</section>}
    {d.payments.length > 0 && <section><h2 className="mb-2 text-lg font-semibold">Payments</h2><ul className="border-b border-line">{d.payments.map((p) => <li key={p.id} className="flex justify-between gap-4 border-t border-line py-2.5"><span><span className="font-medium">{p.name}</span><span className="block text-sm text-muted">{niceDay(p.fromDate)} to {niceDay(p.toDate)}</span></span><b className="money">{rupees(p.amountPaise)}</b></li>)}</ul></section>}</div>}</Load>;
}
