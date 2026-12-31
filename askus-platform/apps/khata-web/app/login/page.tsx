'use client';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { type FormEvent, useEffect, useState } from 'react';
import { ApiError, api, session } from '@/lib/api';
import { Brand } from '@/lib/brand';
import { LangPick, useWords } from '@/lib/lang/pick';
import { Button, Field, Input } from '@/lib/ui';

export default function Login() {
  const router = useRouter();
  const [mobile, setMobile] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'mobile' | 'code'>('mobile');
  useWords();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const options = useQuery({ queryKey: ['login-options'], queryFn: () => api<{ whatsapp: boolean; testCode: boolean }>('GET', '/auth/options'), refetchInterval: false });
  useEffect(() => { if (session.get()) router.replace('/app'); }, [router]);

  // The server sends one code every 30 seconds, so the button waits as long.
  const [wait, setWait] = useState(0);
  useEffect(() => { if (!wait) return; const t = setTimeout(() => setWait(wait - 1), 1000); return () => clearTimeout(t); }, [wait]);
  const run = async (fn: () => Promise<void>) => { setBusy(true); setError(''); try { await fn(); } catch (e) { setError((e as ApiError).message); } finally { setBusy(false); } };
  const send = (channel: 'sms' | 'whatsapp') => run(async () => { await api('POST', '/auth/request-otp', { mobile, channel }); setStep('code'); setCode(''); setWait(30); });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (step === 'mobile') return void send('sms');
    void run(async () => { session.start(await api('POST', '/auth/verify-otp', { mobile, code })); router.replace('/app'); });
  };
  return (
    <div className="grid min-h-dvh grid-rows-[auto_1fr] md:grid-cols-[1fr_1.15fr] md:grid-rows-1">
      <div className="flex flex-col justify-between bg-petrol-deep p-6 text-white md:p-10"><Brand light /><p className="hidden max-w-md text-[clamp(2.5rem,4.6vw,4.25rem)] leading-[0.95] font-extrabold tracking-[-0.03em] md:block" style={{ fontStretch: '80%' }}>The same khata on your phone and your computer.</p></div>
      <main className="flex bg-white p-6 pt-10 md:items-center md:p-14">
        <form onSubmit={submit} className="w-full max-w-sm space-y-5">
          <LangPick className="max-w-44" />
          <h1 className="text-3xl font-semibold">{step === 'mobile' ? 'Log in with your mobile number' : 'Enter the 6-digit code'}</h1>
          {step === 'mobile'
            ? <Field label="Mobile number" hint="New here? We make your account when you log in." error={error}><Input autoFocus required type="tel" autoComplete="tel-national" inputMode="numeric" placeholder="98765 43210" value={mobile} onChange={(e) => setMobile(e.target.value)} className="h-13 text-xl" /></Field>
            : <Field label={`Code sent to ${mobile}`} error={error} hint={options.data?.testCode ? 'This server is in test mode. The code is 123456.' : undefined}><Input key="code" autoFocus required autoComplete="one-time-code" inputMode="numeric" pattern="\d{6}" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} className="h-13 text-2xl font-bold tracking-[0.3em]" /></Field>}
          <Button type="submit" disabled={busy} className="w-full">{busy ? 'Please wait…' : step === 'mobile' ? 'Send code' : 'Log in'}</Button>
          {step === 'mobile' && options.data?.whatsapp && <Button tone="plain" disabled={busy || !mobile} onClick={() => send('whatsapp')} className="w-full">Send code on WhatsApp</Button>}
          {step === 'code' && <div className="flex justify-between"><button type="button" className="cursor-pointer font-medium text-petrol underline" onClick={() => { setStep('mobile'); setError(''); }}>Change number</button><button type="button" disabled={busy || wait > 0} className="cursor-pointer font-medium text-petrol underline disabled:cursor-default disabled:text-muted disabled:no-underline" onClick={() => send('sms')}>{wait ? `New code in ${wait} s` : 'Send a new code'}</button></div>}
        </form>
      </main>
    </div>
  );
}
