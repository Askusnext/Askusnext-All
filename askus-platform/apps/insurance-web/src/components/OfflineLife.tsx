import { useEffect, useRef, useState } from 'react'
import { FileHeart, HeartPulse, ShieldCheck, UserRound, Users } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { prepareUpload } from '../lib/uploadFiles'
import type { OfflineDoc } from '../lib/offline'
import {
  COVER_AMOUNT, COVER_TILL, CONDITIONS, HEALTH_ADDONS, INCOME, LIFE_STEPS, MEMBERS, NOMINEES, OCCUPATION, PAYOUT, PREMIUM_TERM, RIDERS, SUM_INSURED,
  ageFromDob, emptyLife, submitLifeRequest, validateLife, type LifeForm, type LifeType,
} from '../lib/offlineLife'
import { Chips, Dropzone, Group, Option, Question, Row, Segmented, Two, ctl, ctlArea } from './offline/parts'
import OfflineShell, { OfflineDone } from './offline/Shell'

const Heading = ({ title, sub }: { title: string; sub: string }) => (
  <header className="mb-7">
    <h1 tabIndex={-1} data-step-title className="text-[22px] font-semibold leading-tight tracking-tight text-[#253858] outline-none sm:text-2xl">{title}</h1>
    <p className="mt-1.5 max-w-xl text-[15px] leading-relaxed text-zinc-500">{sub}</p>
  </header>
)

/** Toggle list (several can be chosen). "None" clears the rest. */
function Many({ label, options, value, onChange, none }: { label: string; options: readonly string[]; value: string[]; onChange: (v: string[]) => void; none?: string }) {
  return (
    <div role="group" aria-label={label} className="grid gap-2.5 sm:grid-cols-2">
      {options.map((o) => (
        <Option key={o} title={o} selected={none === o ? value.length === 0 : value.includes(o)}
          onToggle={() => onChange(none === o ? [] : value.includes(o) ? value.filter((x) => x !== o) : [...value, o])} />
      ))}
    </div>
  )
}

export default function OfflineLife({ type, onClose }: { type: LifeType; onClose: () => void }) {
  const { user } = useAuth()
  const [step, setStep] = useState(0)
  const [f, setF] = useState<LifeForm>(() => ({
    ...emptyLife(), name: user?.displayName ?? '', mobile: (user?.phoneNumber ?? '').replace(/^\+91/, ''), email: user?.email ?? '',
  }))
  const touched = useRef(new Set<string>())
  const [docs, setDocs] = useState<OfflineDoc[]>([])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [doneId, setDoneId] = useState<string | null>(null)
  const names = LIFE_STEPS[type]
  const health = type === 'health'

  useEffect(() => {
    if (!user) return
    setF((p) => ({
      ...p,
      name: p.name || touched.current.has('name') ? p.name : user.displayName ?? '',
      mobile: p.mobile || touched.current.has('mobile') ? p.mobile : (user.phoneNumber ?? '').replace(/^\+91/, ''),
      email: p.email || touched.current.has('email') ? p.email : user.email ?? '',
    }))
  }, [user])

  const set = <K extends keyof LifeForm>(k: K, v: LifeForm[K]) => { touched.current.add(k); setF((p) => ({ ...p, [k]: v })) }
  const bind = (k: keyof LifeForm) => ({ value: f[k] as string, onChange: (e: { target: { value: string } }) => set(k, e.target.value as never) })
  const go = (n: number) => { setError(null); setStep(n) }

  function toggleMember(m: string) {
    const on = f.members.includes(m)
    if (on && f.members.length === 1) return
    setF((p) => ({ ...p, members: on ? p.members.filter((x) => x !== m) : [...p.members, m] }))
  }

  async function addDocs(kind: OfflineDoc['kind'], list: FileList | null) {
    if (!list?.length) return
    setError(null)
    for (const file of Array.from(list)) {
      const r = await prepareUpload(file)
      if (!r.ok) { setError(r.error); continue }
      setDocs((p) => (p.filter((d) => d.kind === kind).length >= 2 ? p : [...p, { kind, file: r.file }]))
    }
  }
  const docsOf = (k: OfflineDoc['kind']) => docs.filter((d) => d.kind === k)
  const removeDoc = (k: OfflineDoc['kind'], i: number) => setDocs((p) => { const mine = p.filter((d) => d.kind === k); return p.filter((d) => d !== mine[i]) })

  async function next() {
    const bad = validateLife(type, step + 1, f)
    if (bad) return setError(bad)
    if (step + 1 < names.length) return go(step + 1)
    if (!user) return setError('Please sign in to submit.')
    setError(null); setBusy(true)
    try { setDoneId(await submitLifeRequest(type, f, docs)) }
    catch (e) { setError(e instanceof Error && e.message ? e.message : 'Could not submit. Please try again.') }
    finally { setBusy(false) }
  }

  if (doneId) return <OfflineDone type={type} name={f.name} mobile={f.mobile} reference={doneId.slice(0, 8).toUpperCase()} onClose={onClose} />

  const age = ageFromDob(f.dob)
  const rail = health
    ? [
        { name: names[0], lines: [f.members.join(', '), f.pincode && `Pincode ${f.pincode}`] },
        { name: names[1], lines: [f.sumInsured && `${f.sumInsured} cover`, f.members.length > 1 && f.planType] },
        { name: names[2], lines: [f.name, f.mobile] },
      ]
    : [
        { name: names[0], lines: [Number.isFinite(age) && f.dob ? `Age ${age}` : false, f.occupation] },
        { name: names[1], lines: [f.coverAmount && `${f.coverAmount} cover`, f.coverTill && `Until age ${f.coverTill}`] },
        { name: names[2], lines: [f.name, f.nomineeRelation && `Nominee: ${f.nomineeRelation}`] },
      ]
  const icons = health ? [<Users size={20} key="a" />, <HeartPulse size={20} key="b" />, <UserRound size={20} key="c" />] : [<UserRound size={20} key="a" />, <ShieldCheck size={20} key="b" />, <FileHeart size={20} key="c" />]

  const contact = (
    <>
      <Group title="Your details" hint="So our team can reach you with your quotes.">
        <Row label="Full name"><input className={ctl} autoComplete="name" {...bind('name')} /></Row>
        <Question label="Gender"><Segmented label="Gender" value={f.gender} options={['Male', 'Female'] as const} onChange={(v) => set('gender', v)} /></Question>
        <Two>
          <Row label="Mobile number"><input className={ctl} inputMode="numeric" autoComplete="tel-national" placeholder="10-digit mobile" {...bind('mobile')} /></Row>
          <Row label="Email address"><input className={ctl} type="email" autoComplete="email" placeholder="you@example.com" {...bind('email')} /></Row>
        </Two>
        <Two>
          <Row label="City"><input className={ctl} autoComplete="address-level2" {...bind('city')} /></Row>
          <Row label="Pincode"><input className={ctl} inputMode="numeric" maxLength={6} autoComplete="postal-code" {...bind('pincode')} /></Row>
        </Two>
        <Row label="Address" optional><textarea className={ctlArea} autoComplete="street-address" {...bind('address')} /></Row>
      </Group>
      <Group title="Documents" hint="Optional. They help our team quote faster. Stored privately.">
        {health
          ? <div><p className="mb-2 text-sm font-medium text-zinc-800">Existing policy or medical reports</p><Dropzone files={[...docsOf('policy'), ...docsOf('medical')].map((d) => d.file)} max={4}
              onAdd={(l) => void addDocs('policy', l)} onRemove={(i) => { const all = [...docsOf('policy'), ...docsOf('medical')]; setDocs((p) => p.filter((d) => d !== all[i])) }} /></div>
          : <><div><p className="mb-2 text-sm font-medium text-zinc-800">ID proof (Aadhaar / PAN)</p><Dropzone files={docsOf('id').map((d) => d.file)} max={2} onAdd={(l) => void addDocs('id', l)} onRemove={(i) => removeDoc('id', i)} /></div>
              <div><p className="mb-2 text-sm font-medium text-zinc-800">Income proof (salary slip, ITR)</p><Dropzone files={docsOf('income').map((d) => d.file)} max={2} onAdd={(l) => void addDocs('income', l)} onRemove={(i) => removeDoc('income', i)} /></div></>}
      </Group>
      <section className="rounded-xl border border-zinc-200 bg-white p-5">
        <h2 className="text-sm font-semibold text-zinc-900">Declaration</h2>
        <p className="mt-2 text-[13px] leading-relaxed text-zinc-500">I confirm the information given is true to the best of my knowledge. I understand that hiding a health condition or a habit can lead to a claim being rejected, and I agree to be contacted by Askus and its insurance partners about this request.</p>
        <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-lg bg-zinc-50 p-3.5 text-sm font-medium text-zinc-900">
          <input type="checkbox" checked={f.consent} onChange={(e) => set('consent', e.target.checked)} className="mt-0.5 size-5 shrink-0 accent-indigo-600" />I agree with the declaration above
        </label>
      </section>
    </>
  )

  return (
    <OfflineShell type={type} steps={rail} step={step} onJump={go} onClose={onClose} title={names[step]} stepIcon={icons[step]} error={error} busy={busy}
      nextLabel={step + 1 < names.length ? 'Next' : busy ? 'Submitting…' : 'Submit request'} onBack={() => go(step - 1)} onNext={() => void next()}>
      <div className="space-y-9">
        {health && step === 0 && (
          <>
            <Heading title="Who needs health cover?" sub="Choose everyone to be covered and their ages. Our team will compare plans for the whole group." />
            <Group title="Members">
              <div className="grid gap-2.5 sm:grid-cols-2">{MEMBERS.map((m) => <Option key={m} title={m} selected={f.members.includes(m)} onToggle={() => toggleMember(m)} />)}</div>
            </Group>
            <Group title="Ages" hint="Age in years, as of today.">
              <div className="grid gap-4 sm:grid-cols-2">
                {f.members.map((m) => <Row key={m} label={m === 'Self' ? 'Your age' : `${m}'s age`}><input className={ctl} inputMode="numeric" maxLength={2} placeholder="e.g. 34" value={f.ages[m] ?? ''} onChange={(e) => setF((p) => ({ ...p, ages: { ...p.ages, [m]: e.target.value.replace(/\D/g, '') } }))} /></Row>)}
              </div>
            </Group>
            <Group title="Existing medical conditions" hint="Choose all that apply. This helps us find insurers who will cover you.">
              <Many label="Conditions" options={CONDITIONS} value={f.conditions} none="None" onChange={(v) => set('conditions', v)} />
            </Group>
            <Question label="Does anyone to be covered smoke or chew tobacco?"><Segmented label="Tobacco" value={f.tobacco} options={['No', 'Yes'] as const} onChange={(v) => set('tobacco', v)} /></Question>
            <Row label="Your pincode"><input className={ctl} inputMode="numeric" maxLength={6} placeholder="6-digit pincode" {...bind('pincode')} /></Row>
          </>
        )}
        {health && step === 1 && (
          <>
            <Heading title="Choose your cover" sub="Pick the sum insured and any extras. Our team will bring you the best matching plans." />
            <Group title="Sum insured"><Chips label="Sum insured" value={f.sumInsured} options={SUM_INSURED} onChange={(v) => set('sumInsured', v)} /></Group>
            {f.members.length > 1 && <Question label="Plan type"><Segmented label="Plan type" value={f.planType} options={['Family floater', 'Individual'] as const} onChange={(v) => set('planType', v)} /></Question>}
            <Question label="Room preference"><Chips label="Room" value={f.roomType} options={['No preference', 'Shared room', 'Private room']} onChange={(v) => set('roomType', v)} /></Question>
            <Group title="Add-ons" hint="Optional extras to include in your quotes."><Many label="Add-ons" options={HEALTH_ADDONS} value={f.addons} onChange={(v) => set('addons', v)} /></Group>
            <Group title="Existing health policy">
              <Segmented label="Existing policy" value={f.hasPolicy} options={['No', 'Yes'] as const} onChange={(v) => set('hasPolicy', v)} />
              {f.hasPolicy === 'Yes' && <Two><Row label="Current insurer" optional><input className={ctl} {...bind('existingInsurer')} /></Row><Row label="Expiry date" optional><input type="date" className={ctl} {...bind('existingExpiry')} /></Row></Two>}
            </Group>
          </>
        )}
        {!health && step === 0 && (
          <>
            <Heading title="Tell us about yourself" sub="Term premiums depend on your age, income and lifestyle. Your details stay private." />
            <Two>
              <Row label="Date of birth"><input type="date" className={ctl} max={new Date().toISOString().slice(0, 10)} {...bind('dob')} /></Row>
              <Row label="Occupation"><select className={ctl} value={f.occupation} onChange={(e) => set('occupation', e.target.value)}><option value="">Select</option>{OCCUPATION.map((x) => <option key={x}>{x}</option>)}</select></Row>
            </Two>
            <Group title="Annual income"><Chips label="Income" value={f.annualIncome} options={INCOME} onChange={(v) => set('annualIncome', v)} /></Group>
            <Question label="Do you smoke or chew tobacco?"><Segmented label="Tobacco" value={f.tobacco} options={['No', 'Yes'] as const} onChange={(v) => set('tobacco', v)} /></Question>
            <Two>
              <Question label="Marital status"><Segmented label="Marital status" value={f.maritalStatus as 'Single'} options={['Single', 'Married'] as const} onChange={(v) => set('maritalStatus', v)} /></Question>
              <Row label="Dependents" optional><input className={ctl} inputMode="numeric" maxLength={2} {...bind('dependents')} /></Row>
            </Two>
          </>
        )}
        {!health && step === 1 && (
          <>
            <Heading title="Design your cover" sub="Choose how much cover you want, for how long and how it should be paid out." />
            <Group title="Cover amount" hint="A common rule is 10 to 15 times your annual income."><Chips label="Cover amount" value={f.coverAmount} options={COVER_AMOUNT} onChange={(v) => set('coverAmount', v)} /></Group>
            <Group title="Cover until age"><Chips label="Cover till" value={f.coverTill} options={COVER_TILL} onChange={(v) => set('coverTill', v)} /></Group>
            <Question label="How should the money be paid?"><Chips label="Payout" value={f.payout} options={PAYOUT} onChange={(v) => set('payout', v)} /></Question>
            <Question label="Premium payment"><Chips label="Premium term" value={f.premiumTerm} options={PREMIUM_TERM} onChange={(v) => set('premiumTerm', v)} /></Question>
            <Group title="Riders" hint="Optional extras."><Many label="Riders" options={RIDERS} value={f.riders} onChange={(v) => set('riders', v)} /></Group>
            <Question label="Do you already have term insurance?"><Segmented label="Existing cover" value={f.existingCover} options={['No', 'Yes'] as const} onChange={(v) => set('existingCover', v)} /></Question>
          </>
        )}
        {step === 2 && (
          <>
            <Heading title={health ? 'Almost done' : 'Nominee and contact'} sub={health ? 'Add your contact details so our team can call you with plans.' : "Tell us who the nominee is and how to reach you."} />
            {!health && <Group title="Nominee"><Chips label="Nominee relation" value={f.nomineeRelation} options={NOMINEES} onChange={(v) => set('nomineeRelation', v)} /></Group>}
            {contact}
          </>
        )}
      </div>
    </OfflineShell>
  )
}
