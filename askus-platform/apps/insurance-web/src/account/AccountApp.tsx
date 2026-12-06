'use client'

import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import {
  ArrowRight, BadgeCheck, Check, ChevronDown, ClipboardList, ExternalLink, FileText, IdCard, LayoutDashboard, Lock, LogOut, Mail, MapPin, Phone, Plus, ShieldCheck, TriangleAlert, UserRound,
} from 'lucide-react'
import { api } from '../lib/api'
import { openDocument } from '../lib/storage'
import { useAuth } from '../context/AuthContext'
import AuthModal from '../components/AuthModal'
import { validEmail, validName } from '../lib/validate'
import {
  Avatar, Badge, Button, CardHeader, EmptyState, Field, MenuItem, PageHeader, Popover, Props, Skeleton, StatusBadge, ToastHost, cn, inputCls, toast,
} from '../ui'
import { ago, docsOf, kb, refOf, secs, statusOf, titleOf, when, type Rec } from '../lib/records'

type Req = Rec
const Card = ({ children, className }: { children: ReactNode; className?: string }) => (
  <div className={cn('rounded-[24px] border border-[#dfe6f3] bg-white shadow-[0_18px_40px_-28px_rgba(13,27,61,.35)]', className)}>{children}</div>
)
type Profile = { name: string; email: string; address: string; city: string; pincode: string }
const EMPTY: Profile = { name: '', email: '', address: '', city: '', pincode: '' }
/** The details that make quotes faster, with the label to show when one is missing. */
const CHECKS: [keyof Profile, string, (v: string) => boolean][] = [
  ['name', 'Full name', (v) => v.trim().length >= 2], ['email', 'Email', (v) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim())],
  ['address', 'Address', (v) => v.trim().length >= 4], ['city', 'City', (v) => v.trim().length >= 2], ['pincode', 'Pincode', (v) => /^\d{6}$/.test(v.trim())],
]
const completeness = (p: Profile | null) => {
  const missing = p ? CHECKS.filter(([k, , ok]) => !ok(p[k])).map(([, l]) => l) : []
  return { pct: p ? Math.round(((CHECKS.length - missing.length) / CHECKS.length) * 100) : 0, missing }
}
const fieldCls = 'block w-full h-12 rounded-xl border border-[#d5def0] bg-white px-4 text-[15px] text-[#0d1b3d] placeholder:text-zinc-400 hover:border-[#9db0cc] focus:border-[#2f5bff] focus:outline-none focus:ring-4 focus:ring-[#2f5bff]/15'

const STEP: Record<string, string> = {
  new: 'Received. Our team will call you within 24 hours.',
  contacted: 'We have contacted you. Quotes are being prepared.',
  quoted: 'Quotes have been shared with you.',
  issued: 'Policy issued. Your cashback is on its way.',
  closed: 'This request is closed.',
}
const FLOW = ['new', 'contacted', 'quoted', 'issued'] as const
const FLOW_LABEL = { new: 'Received', contacted: 'Contacted', quoted: 'Quoted', issued: 'Issued' }

type TabId = 'overview' | 'requests' | 'documents' | 'profile'
const TABS: { id: TabId; label: string; icon: typeof LayoutDashboard }[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'requests', label: 'Requests', icon: ClipboardList },
  { id: 'documents', label: 'Documents', icon: FileText },
  { id: 'profile', label: 'Profile', icon: IdCard },
]

/* ------------------------------ pieces ------------------------------ */
function Stepper({ status }: { status: string }) {
  if (status === 'closed') return <div className="mt-4"><Badge>Closed</Badge></div>
  const at = Math.max(0, FLOW.indexOf(status as (typeof FLOW)[number]))
  return (
    <ol className="mt-4 grid grid-cols-4 gap-1.5" aria-label="Progress">
      {FLOW.map((k, i) => (
        <li key={k}>
          <div className={cn('h-2 rounded-full', i <= at ? 'bg-gradient-to-r from-[#2f5bff] to-[#14b8a6]' : 'bg-[#e3e9f5]')} />
          <span className={cn('mt-1.5 block truncate text-[11px] font-medium', i <= at ? 'text-[#2f5bff]' : 'text-zinc-400')}>{FLOW_LABEL[k]}</span>
        </li>
      ))}
    </ol>
  )
}

function OpenDoc({ id, name }: { id: string; name: string }) {
  const [busy, setBusy] = useState(false)
  async function open() {
    setBusy(true)
    try {
      await openDocument(id)
    } catch (e) { toast(e instanceof Error ? e.message : 'Could not open the document.', 'err') } finally { setBusy(false) }
  }
  return <Button size="sm" icon={ExternalLink} loading={busy} onClick={open} aria-label={`Open ${name}`}>Open</Button>
}

const FileRow = ({ d }: { d: NonNullable<Req['documents']>[number] }) => (
  <li className="flex items-center gap-3 rounded-2xl border border-[#e3e9f5] bg-[#f8faff] p-3">
    <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[#e8efff] text-[#2f5bff]"><FileText size={17} /></span>
    <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium text-zinc-900">{d.name}</span>{d.size ? <span className="block text-xs text-zinc-500">{d.kind ? `${({ rc: 'RC', policy: 'Policy', id: 'ID proof', income: 'Income proof', medical: 'Medical' } as Record<string, string>)[d.kind] ?? 'Document'} · ` : ''}{kb(d.size)}</span> : null}</span>
    <OpenDoc id={d.key} name={d.name} />
  </li>
)

/* ------------------------------ overview ------------------------------ */
function Overview({ rows, loading, go, profileGaps, name }: { rows: Req[]; loading: boolean; go: (t: TabId) => void; profileGaps: boolean; name: string }) {
  const active = rows.filter((r) => !['issued', 'closed'].includes(statusOf(r))).length
  const issued = rows.filter((r) => statusOf(r) === 'issued').length
  const docs = rows.reduce((n, r) => n + docsOf(r).length, 0)
  const latest = rows[0]
  const tiles: [number, string, TabId][] = [[rows.length, 'Requests', 'requests'], [active, 'In progress', 'requests'], [issued, 'Policies issued', 'requests'], [docs, 'Documents', 'documents']]
  return (
    <div className="space-y-5">
      <PageHeader title={`Hello${name ? `, ${name.split(' ')[0]}` : ''}`} description="Track your insurance requests and keep your documents in one place."
        actions={<Button variant="primary" icon={Plus} onClick={() => { location.href = '/' }}>New request</Button>} />
      {profileGaps && (
        <button type="button" onClick={() => go('profile')} className="flex w-full items-center gap-3 rounded-2xl border border-amber-200 bg-gradient-to-r from-amber-50 to-[#fff6dc] px-5 py-4 text-left text-sm text-amber-900">
          <TriangleAlert size={18} className="shrink-0" /><span className="flex-1"><b className="font-medium">Complete your profile.</b> Add your address so our team can prepare your quotes faster.</span><ArrowRight size={16} />
        </button>
      )}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {tiles.map(([n, label, to]) => (
          <button key={label} type="button" onClick={() => go(to)} className="rounded-[22px] border border-[#dfe6f3] bg-white p-5 text-left shadow-[0_18px_40px_-30px_rgba(13,27,61,.4)] transition-all hover:-translate-y-0.5 hover:border-[#2f5bff]/50">
            <span className="block text-xs font-medium text-zinc-500">{label}</span>
            {loading ? <Skeleton className="mt-2 h-8 w-10" /> : <span className="mt-2 block text-[32px] font-semibold leading-none tracking-tight text-[#0d1b3d] tabular">{n}</span>}
          </button>
        ))}
      </div>
      <Card>
        <CardHeader title="Latest request" action={latest ? <Button size="sm" variant="ghost" onClick={() => go('requests')}>View all</Button> : undefined} />
        <div className="px-5 pb-5 pt-3">
          {loading ? <Skeleton className="h-20 w-full" /> : latest ? (
            <>
              <div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="truncate text-sm font-medium capitalize text-zinc-900">{titleOf(latest)}</p>
                <p className="text-xs text-zinc-500">Ref {refOf(latest)} · {when(latest.createdAt)}</p></div><StatusBadge status={statusOf(latest)} /></div>
              {latest.kind === 'offline' && <Stepper status={statusOf(latest)} />}
              <p className="mt-3 text-sm text-zinc-600">{STEP[statusOf(latest)]}</p>
            </>
          ) : <EmptyState icon={ClipboardList} title="No requests yet" hint="Pick any insurance on the home page and choose Offline to start one." action={<Button variant="primary" onClick={() => { location.href = '/' }}>Get a quote</Button>} />}
        </div>
      </Card>
    </div>
  )
}

/* ------------------------------ requests ------------------------------ */
function Requests({ rows, loading }: { rows: Req[]; loading: boolean }) {
  const [filter, setFilter] = useState<'all' | 'active' | 'done'>('all')
  const [open, setOpen] = useState<string | null>(null)
  const list = rows.filter((r) => filter === 'all' || (filter === 'active' ? !['issued', 'closed'].includes(statusOf(r)) : ['issued', 'closed'].includes(statusOf(r))))
  return (
    <>
      <PageHeader title="My requests" description="Every request you have made, with the latest update from our team." />
      <div role="group" aria-label="Filter" className="mb-4 flex flex-wrap gap-1.5">
        {([['all', 'All'], ['active', 'In progress'], ['done', 'Completed']] as const).map(([k, l]) => (
          <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)}
            className={cn('h-9 rounded-full border px-4 text-xs font-medium transition-colors max-md:h-10', filter === k ? 'border-[#2f5bff] bg-[#2f5bff] text-white shadow-[0_8px_16px_-8px_rgba(47,91,255,.8)]' : 'border-[#dfe6f3] bg-white text-[#55627f] hover:border-[#2f5bff]/50')}>{l}</button>
        ))}
      </div>
      {loading && <Skeleton className="h-32 w-full" />}
      {!loading && list.length === 0 && <Card><EmptyState icon={ClipboardList} title={rows.length ? 'Nothing in this view' : 'No requests yet'} hint={rows.length ? 'Try another filter.' : 'Pick any insurance on the home page and choose Offline to start one.'} /></Card>}
      <ul className="space-y-3">
        {!loading && list.map((r) => {
          const key = r.kind + r.id, isOpen = open === key, docs = docsOf(r), s = statusOf(r)
          return (
            <li key={key}>
              <Card className="p-5 sm:p-6">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0"><p className="truncate text-sm font-semibold capitalize text-zinc-900">{titleOf(r)}</p>
                    <p className="mt-0.5 text-xs text-zinc-500">Ref {refOf(r)} · {when(r.createdAt)}{r.vehicle?.regNumber ? ` · ${r.vehicle.regNumber}` : ''}</p></div>
                  <StatusBadge status={s} />
                </div>
                {r.kind === 'offline' && <Stepper status={s} />}
                <p className="mt-3 text-sm text-zinc-600">{STEP[s]}</p>
                {r.adminNote && <div className="mt-3 rounded-xl border border-[#cfdcff] bg-[#eef3ff] p-3.5 text-sm text-zinc-700"><b className="font-medium text-indigo-900">Message from our team</b><p className="mt-0.5">{r.adminNote}</p></div>}
                {r.cashbackUpTo ? <p className="mt-3 text-xs text-emerald-700">Eligible for up to ₹{r.cashbackUpTo} cashback once your policy is confirmed.</p> : null}
                <button type="button" onClick={() => setOpen(isOpen ? null : key)} aria-expanded={isOpen} className="mt-3 inline-flex h-8 items-center gap-1 text-sm font-medium text-[#2f5bff] hover:underline max-md:h-10">
                  {isOpen ? 'Hide details' : `View details${docs.length ? ` · ${docs.length} file${docs.length > 1 ? 's' : ''}` : ''}`}<ChevronDown size={15} className={cn('transition-transform', isOpen && 'rotate-180')} /></button>
                {isOpen && (
                  <div className="admin-slide-up mt-3 space-y-5 border-t border-zinc-100 pt-4">
                    {r.kind === 'offline' && (r.vehicleType === 'health' || r.vehicleType === 'term') ? (
                      <>
                        <Block title={r.vehicleType === 'health' ? 'Cover you asked for' : 'Term cover you asked for'}><Props rows={detailRows(r)} /></Block>
                        <Block title="Contact"><Props rows={[['Name', r.applicant?.name], ['Mobile', r.applicant?.mobile], ['City', r.applicant?.city]]} /></Block>
                      </>
                    ) : r.kind === 'offline' ? (
                      <>
                        <Block title="Vehicle"><Props rows={[['Registration', r.vehicle?.isNew ? 'New vehicle' : r.vehicle?.regNumber], ['Make & model', r.vehicle?.makeModel], ['Variant', r.vehicle?.variant], ['Fuel', r.vehicle?.fuel], ['Registered', r.vehicle?.registrationDate]]} /></Block>
                        <Block title="Policy you asked for"><Props rows={[['Type', r.policy?.policyType], ['Previous insurer', r.policy?.prevInsurer], ['Previous expiry', r.policy?.prevExpiry], ['NCB', r.policy?.ncb],
                          ['Insurers', r.plan?.insurers?.length ? r.plan.insurers.join(', ') : 'Compare all'], ['Add-ons', r.plan?.addons?.join(', ')]]} /></Block>
                        <Block title="Contact"><Props rows={[['Name', r.applicant?.name], ['Mobile', r.applicant?.mobile], ['City', r.applicant?.city]]} /></Block>
                      </>
                    ) : <Block title="Details"><Props rows={[['Name', r.name], ['Mobile', r.mobile], ['Insurance type', r.type]]} /></Block>}
                    <Block title={`Documents (${docs.length})`}>
                      {docs.length === 0 ? <p className="text-sm text-zinc-500">No documents uploaded.</p> : <ul className="space-y-2">{docs.map((d) => <FileRow key={d.key} d={d} />)}</ul>}
                    </Block>
                  </div>
                )}
              </Card>
            </li>
          )
        })}
      </ul>
    </>
  )
}
const LABELS: Record<string, string> = { memberAges: 'Members', sumInsured: 'Sum insured', planType: 'Plan type', roomType: 'Room', conditions: 'Conditions', smoker: 'Tobacco', dob: 'Date of birth', annualIncome: 'Income', occupation: 'Occupation', coverAmount: 'Cover amount', coverTill: 'Cover until age', payout: 'Payout', premiumTerm: 'Premium', riders: 'Riders', nomineeRelation: 'Nominee', existingInsurer: 'Current insurer', existingExpiry: 'Expiry' }
const detailRows = (r: Req): [string, unknown][] => {
  const d = ((r.plan as { details?: Record<string, unknown> } | undefined)?.details ?? {}) as Record<string, unknown>
  return Object.entries(LABELS).map(([k, l]) => [l, Array.isArray(d[k]) ? (d[k] as string[]).join(', ') : d[k]] as [string, unknown]).filter(([, v]) => v !== undefined && v !== '')
}
const Block = ({ title, children }: { title: string; children: ReactNode }) => (
  <section><h3 className="mb-1 text-xs font-medium uppercase tracking-wider text-zinc-400">{title}</h3>{children}</section>
)

/* ------------------------------ documents ------------------------------ */
function Documents({ rows, loading }: { rows: Req[]; loading: boolean }) {
  const groups = rows.filter((r) => docsOf(r).length)
  return (
    <>
      <PageHeader title="My documents" description="Everything you have uploaded. Files are private and links expire after 10 minutes." />
      {loading && <Skeleton className="h-32 w-full" />}
      {!loading && groups.length === 0 && <Card><EmptyState icon={FileText} title="No documents yet" hint="RC copies, policies, ID and income proofs you upload will appear here." /></Card>}
      <div className="space-y-4">
        {!loading && groups.map((r) => (
          <Card key={r.kind + r.id}>
            <CardHeader title={titleOf(r)} hint={`Ref ${refOf(r)} · ${ago(r.createdAt)}`} action={<StatusBadge status={statusOf(r)} />} />
            <ul className="space-y-2 px-5 pb-5 pt-3">{docsOf(r).map((d) => <FileRow key={d.key} d={d} />)}</ul>
          </Card>
        ))}
      </div>
      {!loading && groups.length > 0 && <p className="mt-3 flex items-center gap-2 text-xs text-zinc-400"><ShieldCheck size={14} />Only you and the Askus team can open these files.</p>}
    </>
  )
}

/* ------------------------------ profile ------------------------------ */
function ProfileForm({ uid, onLoaded }: { uid: string; onLoaded: (p: Profile) => void }) {
  const { user, reload } = useAuth()
  const [p, setP] = useState<Profile>(EMPTY)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState<Profile | null>(null)
  useEffect(() => {
    api.customer.me().then((s) => {
      const next = { ...EMPTY, name: s.displayName || user?.displayName || '', email: s.contactEmail || user?.email || '', address: s.address ?? '', city: s.city ?? '', pincode: s.pincode ?? '' }
      setP(next); setSaved(next); onLoaded(next)
    }).catch(() => setError('Could not load your profile.')).finally(() => setLoading(false))
  }, [uid]) // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k: keyof Profile, v: string) => setP((x) => ({ ...x, [k]: v }))

  async function save(e: FormEvent) {
    e.preventDefault()
    const bad = validName(p.name) ?? (p.email.trim() ? validEmail(p.email) : null) ?? (p.pincode && !/^\d{6}$/.test(p.pincode.trim()) ? 'Enter a valid 6-digit pincode.' : null)
    if (bad) return setError(bad)
    setBusy(true); setError('')
    try {
      await api.customer.update({ displayName: p.name.trim(), contactEmail: p.email.trim().toLowerCase() || undefined, address: p.address.trim(), city: p.city.trim(), pincode: p.pincode.trim() })
      await reload()
      setSaved(p); onLoaded(p); toast('Profile updated.')
    } catch { setError('Could not save. Please try again.') } finally { setBusy(false) }
  }
  const mobile = (user?.phoneNumber ?? '').replace('+91', '')
  const { pct, missing } = completeness(loading ? null : p)
  const dirty = !!saved && JSON.stringify(saved) !== JSON.stringify(p)
  return (
    <form onSubmit={save} noValidate className="space-y-5">
      <PageHeader title="Profile" description="Your details are used to prepare quotes and contact you about your requests." />
      <section className="rounded-[24px] border border-[#dfe6f3] bg-white p-5 shadow-[0_18px_40px_-28px_rgba(13,27,61,.35)] sm:p-6">
        <div className="flex flex-wrap items-center gap-4">
          <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-[#e8efff] text-[#2f5bff]"><Phone size={20} /></span>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-[#7b88a6]">Mobile number</p>
            <p className="text-lg font-semibold text-[#0d1b3d]">+91 {mobile || '—'}</p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700"><BadgeCheck size={15} />Verified</span>
          <span className="flex basis-full items-center gap-2 text-xs text-[#7b88a6] sm:basis-auto"><Lock size={13} />To change your number, contact support.</span>
        </div>
      </section>

      {loading ? <Skeleton className="h-72 w-full" /> : (
        <>
          <section className="rounded-[24px] border border-[#dfe6f3] bg-white p-5 shadow-[0_18px_40px_-28px_rgba(13,27,61,.35)] sm:p-7">
            <h2 className="flex items-center gap-2.5 text-[17px] font-semibold text-[#0d1b3d]"><span className="grid size-9 place-items-center rounded-xl bg-[#e8efff] text-[#2f5bff]"><UserRound size={18} /></span>Personal details</h2>
            <div className="mt-5 grid gap-5 sm:grid-cols-2">
              <Field label="Full name"><input className={fieldCls} value={p.name} onChange={(e) => set('name', e.target.value)} autoComplete="name" placeholder="As on your documents" /></Field>
              <Field label="Email"><div className="relative"><Mail size={16} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-zinc-400" /><input type="email" className={cn(fieldCls, 'pl-11')} value={p.email} onChange={(e) => set('email', e.target.value)} autoComplete="email" placeholder="you@example.com" /></div></Field>
            </div>
          </section>
          <section className="rounded-[24px] border border-[#dfe6f3] bg-white p-5 shadow-[0_18px_40px_-28px_rgba(13,27,61,.35)] sm:p-7">
            <h2 className="flex items-center gap-2.5 text-[17px] font-semibold text-[#0d1b3d]"><span className="grid size-9 place-items-center rounded-xl bg-[#e8efff] text-[#2f5bff]"><MapPin size={18} /></span>Address</h2>
            <p className="mt-1.5 text-sm text-[#7b88a6]">Where we send policy documents. It also pre-fills your next request.</p>
            <div className="mt-5 space-y-5">
              <Field label="Address"><input className={fieldCls} value={p.address} onChange={(e) => set('address', e.target.value)} autoComplete="street-address" placeholder="House, street, area" /></Field>
              <div className="grid gap-5 sm:grid-cols-2">
                <Field label="City"><input className={fieldCls} value={p.city} onChange={(e) => set('city', e.target.value)} autoComplete="address-level2" /></Field>
                <Field label="Pincode"><input className={fieldCls} inputMode="numeric" maxLength={6} value={p.pincode} onChange={(e) => set('pincode', e.target.value.replace(/\D/g, ''))} autoComplete="postal-code" placeholder="6 digits" /></Field>
              </div>
            </div>
          </section>
        </>
      )}
      {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p>}
      <div className="sticky bottom-20 z-10 flex flex-wrap items-center gap-3 rounded-2xl border border-[#dfe6f3] bg-white/95 p-3 pl-5 shadow-[0_18px_40px_-20px_rgba(13,27,61,.4)] backdrop-blur md:bottom-4">
        <p className="min-w-0 flex-1 text-sm text-[#55627f]">{loading ? '' : dirty ? <b className="font-medium text-amber-700">You have unsaved changes</b> : pct === 100 ? <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700"><Check size={15} />Your profile is complete</span> : `Still needed: ${missing.join(', ')}`}</p>
        <Button type="submit" variant="primary" loading={busy} disabled={loading || !dirty} className="h-11 rounded-full bg-gradient-to-r from-[#2f5bff] to-[#4a74ff] px-7">Save changes</Button>
      </div>
    </form>
  )
}

/* ------------------------------ hero ------------------------------ */
function AccountHero({ name, mobile, profile, requests, policies, onComplete }: { name: string; mobile: string; profile: Profile | null; requests: number; policies: number; onComplete: () => void }) {
  const { pct, missing } = completeness(profile)
  const r = 26, c = 2 * Math.PI * r
  return (
    <section className="relative overflow-hidden rounded-[28px] bg-gradient-to-br from-[#0b1f55] via-[#14316f] to-[#1d4ed8] p-5 text-white shadow-[0_30px_60px_-28px_rgba(11,31,85,.7)] sm:p-7">
      <div aria-hidden className="pointer-events-none absolute -right-16 -top-20 size-72 rounded-full bg-[#14b8a6]/25 blur-3xl" />
      <div className="relative flex flex-wrap items-center gap-5">
        <span className="rounded-full bg-white/15 p-1 ring-2 ring-white/30"><Avatar name={name || mobile} size={64} /></span>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold uppercase tracking-[.16em] text-[#ffd36b]">My account</p>
          <h1 className="mt-1 truncate text-2xl font-semibold tracking-tight sm:text-3xl">{name || 'Welcome'}</h1>
          <p className="mt-1 flex items-center gap-2 text-sm text-white/75"><Phone size={14} />+91 {mobile}<span className="inline-flex items-center gap-1 rounded-full bg-emerald-400/20 px-2 py-0.5 text-[11px] font-semibold text-emerald-200"><BadgeCheck size={12} />Verified</span></p>
        </div>
        <div className="flex items-center gap-6">
          <dl className="flex gap-6 text-center">
            <div><dd className="text-2xl font-semibold tabular">{requests}</dd><dt className="text-xs text-white/65">Requests</dt></div>
            <div><dd className="text-2xl font-semibold tabular">{policies}</dd><dt className="text-xs text-white/65">Policies</dt></div>
          </dl>
          <button type="button" onClick={onComplete} aria-label={`Profile ${pct}% complete`} className="group flex items-center gap-3 text-left">
            <span className="relative grid size-16 place-items-center">
              <svg viewBox="0 0 64 64" className="size-16 -rotate-90"><circle cx="32" cy="32" r={r} fill="none" stroke="rgba(255,255,255,.2)" strokeWidth="6" /><circle cx="32" cy="32" r={r} fill="none" stroke="#ffd36b" strokeWidth="6" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - pct / 100)} style={{ transition: 'stroke-dashoffset .8s cubic-bezier(.22,1,.36,1)' }} /></svg>
              <span className="absolute text-sm font-semibold tabular">{pct}%</span>
            </span>
            <span className="max-sm:hidden text-xs leading-snug text-white/75"><b className="block text-sm font-semibold text-white">Profile</b>{profile === null ? 'Loading…' : missing.length ? `Add ${missing[0].toLowerCase()}${missing.length > 1 ? ` +${missing.length - 1}` : ''}` : 'Complete'}</span>
          </button>
        </div>
      </div>
    </section>
  )
}

/* ------------------------------ shell ------------------------------ */
const Brand = () => (
  <a href="/" className="flex items-center gap-2.5" aria-label="Askus Insurance home">
    <span className="grid size-9 place-items-center rounded-xl bg-gradient-to-br from-[#2f5bff] to-[#14b8a6] text-white shadow-[0_6px_14px_-4px_rgba(47,91,255,.6)]"><ShieldCheck size={18} /></span>
    <span className="leading-tight"><span className="block text-sm font-semibold text-zinc-900">Askus Insurance</span><span className="block text-[11px] text-zinc-500">My account</span></span>
  </a>
)

function Frame({ user, children }: { user?: { name: string; mobile: string } | null; children: ReactNode }) {
  const { logout } = useAuth()
  return (
    <div className="app-root pb-look min-h-dvh bg-[#eef2fa] text-[#0d1b3d]">
      <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-[#dfe6f3] bg-white/90 px-4 backdrop-blur sm:px-6">
        <Brand />
        <div className="flex items-center gap-2">
          <a href="/" className="hidden h-9 items-center rounded-lg px-3 text-sm font-medium text-zinc-600 hover:bg-zinc-100 sm:inline-flex">Back to site</a>
          {user && (
            <Popover label="Account menu" button={<Avatar name={user.name || user.mobile} size={30} />} buttonClass="rounded-lg p-1 hover:bg-zinc-100 max-md:p-1.5" panelClass="sm:w-60">
              {() => (
                <div>
                  <div className="flex items-center gap-3 border-b border-zinc-100 px-4 py-3"><Avatar name={user.name || user.mobile} size={36} />
                    <div className="min-w-0"><p className="truncate text-sm font-semibold text-zinc-900">{user.name || 'Customer'}</p><p className="truncate text-xs text-zinc-500">+91 {user.mobile}</p></div></div>
                  <div className="p-1.5"><MenuItem icon={ExternalLink} href="/">Back to site</MenuItem><MenuItem icon={LogOut} danger onClick={() => logout().then(() => (location.href = '/'))}>Sign out</MenuItem></div>
                </div>
              )}
            </Popover>
          )}
        </div>
      </header>
      {children}
      <ToastHost />
    </div>
  )
}

export default function AccountApp() {
  const { user, loading } = useAuth()
  const [tab, setTab] = useState<TabId>(() => (typeof location === 'undefined' ? 'overview' : (TABS.find((t) => t.id === location.hash.slice(1))?.id ?? 'overview')))
  const [signIn, setSignIn] = useState(false)
  const [rows, setRows] = useState<Req[]>([])
  const [ready, setReady] = useState(false)
  const [profile, setProfile] = useState<Profile | null>(null)
  const uid = user?.uid

  const loadRequests = useCallback(() => api.insurance.myRequests().then(setRows).catch(() => undefined).finally(() => setReady(true)), [])
  useEffect(() => {
    if (!uid) return
    void loadRequests()
    // statuses change when the team reviews a request, so refresh when the tab is opened again
    const onFocus = () => { void loadRequests() }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [uid, loadRequests])
  useEffect(() => { history.replaceState(null, '', tab === 'overview' ? location.pathname : `#${tab}`) }, [tab])

  const all = useMemo(() => [...rows].sort((a, b) => secs(b.createdAt) - secs(a.createdAt)), [rows])
  const dataLoading = !ready

  if (loading) return <Frame><div className="mx-auto max-w-md space-y-3 p-6"><Skeleton className="h-6 w-40" /><Skeleton className="h-24 w-full" /></div></Frame>
  if (!user) {
    return (
      <Frame>
        <main className="mx-auto grid max-w-md place-items-center px-4 py-20 text-center">
          <span className="grid size-12 place-items-center rounded-full bg-indigo-50 text-indigo-600"><IdCard size={22} /></span>
          <h1 className="mt-5 text-xl font-semibold tracking-tight">Your account</h1>
          <p className="mt-2 text-sm text-zinc-500">Sign in with your mobile number to see your requests, documents and profile.</p>
          <Button variant="primary" className="mt-6 w-full max-w-xs" onClick={() => setSignIn(true)}>Sign in</Button>
          {signIn && <AuthModal onClose={() => setSignIn(false)} />}
        </main>
      </Frame>
    )
  }

  const name = profile?.name || user.displayName || ''
  const mobile = (user.phoneNumber ?? '').replace('+91', '')
  const gaps = profile !== null && (!profile.address.trim() || !profile.city.trim() || !/^\d{6}$/.test(profile.pincode.trim()))
  const counts: Partial<Record<TabId, number>> = { requests: all.length, documents: all.reduce((n, r) => n + docsOf(r).length, 0) }

  return (
    <Frame user={{ name, mobile }}>
      <div className="mx-auto max-w-[1100px] px-4 pt-6 sm:px-6">
        <AccountHero name={name} mobile={mobile} profile={profile} requests={all.length} policies={all.filter((r) => statusOf(r) === 'issued').length} onComplete={() => setTab('profile')} />
      </div>
      <div className="mx-auto grid max-w-[1100px] grid-cols-[minmax(0,1fr)] gap-6 px-4 py-6 pb-28 sm:px-6 md:grid-cols-[210px_minmax(0,1fr)] md:pb-10">
        {/* desktop side navigation */}
        <div role="navigation" aria-label="Account" className="hidden md:block">
          <ul className="sticky top-20 space-y-0.5">
            {TABS.map((t) => (
              <li key={t.id}>
                <button type="button" onClick={() => setTab(t.id)} aria-current={tab === t.id ? 'page' : undefined}
                  className={cn('flex h-11 w-full items-center gap-3 rounded-xl px-3 text-sm transition-colors', tab === t.id ? 'bg-gradient-to-r from-[#2f5bff] to-[#4a74ff] font-medium text-white shadow-[0_10px_20px_-10px_rgba(47,91,255,.8)]' : 'text-[#55627f] hover:bg-white')}>
                  <t.icon size={17} className={tab === t.id ? 'text-white' : 'text-[#9aa6c0]'} />{t.label}
                  {counts[t.id] ? <span className="ml-auto rounded-full bg-zinc-100 px-1.5 text-[11px] font-medium leading-5 text-zinc-600 tabular">{counts[t.id]}</span> : null}
                </button>
              </li>
            ))}
          </ul>
        </div>
        <main key={tab} className="admin-slide-up min-w-0">
          {tab === 'overview' && <Overview rows={all} loading={dataLoading} go={setTab} profileGaps={gaps} name={name} />}
          {tab === 'requests' && <Requests rows={all} loading={dataLoading} />}
          {tab === 'documents' && <Documents rows={all} loading={dataLoading} />}
          {tab === 'profile' && <ProfileForm uid={user.uid} onLoaded={setProfile} />}
        </main>
      </div>
      {/* the profile form also loads name/address for the banner; mount it silently when another tab is open */}
      {tab !== 'profile' && profile === null && <ProfileLoader uid={user.uid} onLoaded={setProfile} />}

      {/* phone bottom navigation */}
      <div role="navigation" aria-label="Account" className="fixed inset-x-0 bottom-0 z-30 border-t border-zinc-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
        <ul className="grid grid-cols-4">
          {TABS.map((t) => (
            <li key={t.id}>
              <button type="button" onClick={() => { setTab(t.id); window.scrollTo({ top: 0 }) }} aria-current={tab === t.id ? 'page' : undefined}
                className={cn('flex h-16 w-full flex-col items-center justify-center gap-1 text-[11px] font-medium', tab === t.id ? 'text-[#2f5bff]' : 'text-zinc-500')}>
                <t.icon size={20} />{t.label}</button>
            </li>
          ))}
        </ul>
      </div>
    </Frame>
  )
}

function ProfileLoader({ uid, onLoaded }: { uid: string; onLoaded: (p: Profile) => void }) {
  const { user } = useAuth()
  useEffect(() => {
    api.customer.me().then((s) => {
      onLoaded({ ...EMPTY, name: s.displayName || user?.displayName || '', email: s.contactEmail || user?.email || '', address: s.address ?? '', city: s.city ?? '', pincode: s.pincode ?? '' })
    }).catch(() => onLoaded({ ...EMPTY, name: user?.displayName || '', email: user?.email || '', address: 'unknown', city: 'unknown', pincode: '000000' }))
  }, [uid]) // eslint-disable-line react-hooks/exhaustive-deps
  return null
}
