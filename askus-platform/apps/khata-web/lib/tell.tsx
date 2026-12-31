'use client';
import { type ReactNode, createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api } from './api';
import { Icon } from './icon';
import { useShop } from './shop';
import { btn, cx, useToast } from './ui';

interface Message { name: string; message: string; whatsapp: string; sms: string | null }
type Tell = (what: 'entries' | 'bills', id: string, always?: boolean) => void;
const TellContext = createContext<Tell>(() => {});
/** Offers to tell the customer what was just written. `always` is for a button; without it the shop's own choice decides. */
export const useTell = () => useContext(TellContext);

/** A strip that waits beside the page. The message opens in the shop's own WhatsApp: nothing is ever sent from here. */
export function TellProvider({ children }: { children: ReactNode }) {
  const { shop, base } = useShop();
  const toast = useToast();
  const [m, setM] = useState<Message | null>(null);
  const [held, setHeld] = useState(false);
  const tell = useCallback<Tell>((what, id, always) => {
    if (!always && !shop.tellCustomers) return;
    // The entry is saved either way, so when only this fails there is nothing to report unless it was asked for.
    api<Message>('GET', `${base}/${what}/${id}/message`).then(setM, (e: Error) => { if (always) toast(e.message, true); });
  }, [shop.tellCustomers, base, toast]);
  useEffect(() => { if (!m || held) return; const t = setTimeout(() => setM(null), 20_000); return () => clearTimeout(t); }, [m, held]);
  const close = () => setM(null);
  return <TellContext.Provider value={tell}>{children}
    {m && <section role="status" aria-label="Tell the customer" onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)} onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}
      className="fixed inset-x-3 top-3 z-30 rounded-xl border border-line bg-white p-4 shadow-pop md:top-auto md:right-6 md:bottom-6 md:left-auto md:w-96">
      <div className="flex items-start justify-between gap-3"><p className="font-semibold">{m.name ? <>Tell <span translate="no">{m.name}</span>?</> : 'Tell the customer?'}</p><button type="button" onClick={close} aria-label="Close" className="-mt-1.5 -mr-2 grid size-9 shrink-0 cursor-pointer place-items-center rounded-lg text-muted hover:bg-paper"><Icon name="close" /></button></div>
      <p translate="no" className="mt-1 mb-3 line-clamp-3 text-[15px] text-muted">{m.message}</p>
      <div className="flex flex-wrap gap-2"><a href={m.whatsapp} target="_blank" rel="noreferrer" onClick={close} className={btn('ink', true)}>WhatsApp</a>{m.sms && <a href={m.sms} onClick={close} className={cx(btn('plain', true), 'md:hidden')}>SMS</a>}
        <button type="button" onClick={() => navigator.clipboard.writeText(m.message).then(() => { toast('Message copied'); close(); }, () => toast('The message could not be copied', true))} className={btn('plain', true)}>Copy</button></div>
    </section>}
  </TellContext.Provider>;
}
