'use client';
import { type FormEvent, useState } from 'react';
import { rupees, toPaise } from '@/lib/format';
import { AmountInput, Button, balanceWord, cx } from '@/lib/ui';

const START = [
  { id: 1, note: 'Rice and oil', kind: 'GAVE', paise: 84000 },
  { id: 2, note: 'Paid by UPI', kind: 'GOT', paise: 50000 },
  { id: 3, note: 'Notebooks', kind: 'GAVE', paise: 12000 },
];
/** The product itself as the hero: a khata page anyone can write in before signing up. */
export function HeroLedger() {
  const [rows, setRows] = useState(START);
  const [amount, setAmount] = useState('');
  const [error, setError] = useState('');
  const balance = rows.reduce((s, r) => s + (r.kind === 'GAVE' ? r.paise : -r.paise), 0);
  const add = (kind: string) => {
    const paise = toPaise(amount);
    if (!paise || paise > 1e11) return setError('Type an amount first, for example 250');
    // Older lines fold into one, so the page stays short and the balance still adds up.
    const all = [...rows, { id: Date.now(), note: kind === 'GAVE' ? 'You gave' : 'You got', kind, paise }];
    if (all.length > 5) { const [a, b, ...rest] = all; const net = [a, b].reduce((s, r) => s + (r.kind === 'GAVE' ? r.paise : -r.paise), 0); setRows([{ id: 0, note: 'Earlier balance', kind: net >= 0 ? 'GAVE' : 'GOT', paise: Math.abs(net) }, ...rest]); } else setRows(all);
    setAmount(''); setError('');
  };
  return (
    <div className="rounded-2xl bg-white p-5 shadow-pop sm:p-7">
      <div className="flex items-start justify-between gap-4">
        <div><p className="text-xl font-semibold">Lakshmi</p><p className="text-[15px] text-muted">Sample customer. Try it.</p></div>
        <div className="text-right" aria-live="polite"><p className="text-[15px] text-muted">{balanceWord(balance)}</p><p className={cx('figure mt-1 text-4xl', balance > 0 ? 'text-gave' : balance < 0 ? 'text-got' : 'text-muted')}>{rupees(Math.abs(balance))}</p></div>
      </div>
      <table className="mt-5 w-full table-fixed">
        <thead><tr className="text-left text-sm text-muted"><th className="pb-2 font-medium">Entry</th><th className="w-[29%] border-r-2 border-body pr-4 pb-2 text-right font-medium">You gave</th><th className="w-[29%] pb-2 text-right font-medium">You got</th></tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.id} className="h-12 [&>td]:border-t [&>td]:border-line"><td className="truncate font-medium">{r.note}</td>
            <td className="money border-r-2 !border-r-body pr-4 text-right text-lg text-gave">{r.kind === 'GAVE' && <span className={r.id > 3 ? 'write inline-block' : ''}>{rupees(r.paise)}</span>}</td>
            <td className="money text-right text-lg text-got">{r.kind === 'GOT' && <span className={r.id > 3 ? 'write inline-block' : ''}>{rupees(r.paise)}</span>}</td></tr>))}
        </tbody>
      </table>
      <form onSubmit={(e: FormEvent) => { e.preventDefault(); add('GAVE'); }} className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-[1fr_auto_auto]">
        <div className="col-span-2 sm:col-span-1"><AmountInput aria-label="Write an amount" placeholder="Write an amount" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
        <Button tone="gave" type="submit">You gave</Button><Button tone="got" onClick={() => add('GOT')}>You got</Button>
        {error && <p role="alert" className="col-span-full text-[15px] text-gave">{error}</p>}
      </form>
    </div>
  );
}
