import Link from 'next/link';
import type { ReactNode } from 'react';
import { Brand } from '@/lib/brand';
import { btn } from '@/lib/btn';
import { FlowChart } from '@/lib/flow-chart';
import { APP_NAME } from '@/lib/format';
import { Icon, type IconName } from '@/lib/icon';
import { BillDemo } from './bill-demo';
import { HeroLedger } from './hero-ledger';

const FAQ: [string, string][] = [
  ['Can I use it on my phone and computer together?', 'Yes. Log in with the same mobile number. Both open the same khata, so an entry made on one shows on the other. You need an internet connection.'],
  ['Who receives the UPI payment?', 'You do. The QR code uses your own UPI ID, so customers pay straight to your bank account. The app is not told when money arrives, so you write the payment yourself. If you have a Razorpay account, you can also send payment links, and those payments are written down by themselves.'],
  ['Are WhatsApp reminders sent by themselves?', 'No. The app writes the message and opens WhatsApp on your phone. It goes from your own number when you press send.'],
  ['Can I bring my old customers in?', 'Yes. Choose a CSV file with name, mobile number and balance, and all of them are added in one go.'],
  ['Can I keep more than one shop?', 'Yes. Each shop has its own customers, bills, stock and team, and you can switch between them.'],
  ['Can I take my records out?', 'Yes, at any time. Every report downloads as PDF or Excel, and each customer’s statement as PDF. You can also keep a backup file of the whole shop and load it back.'],
];
const TRUST: [IconName, string, string][] = [
  ['clock', 'Nothing disappears quietly', 'A changed or deleted entry stays on record with the name of the person who changed it.'],
  ['staff', 'Staff see only their work', 'They add customers, entries and bills. Profit, cashbook, salaries and deleting stay with you and your managers.'],
  ['khata', 'Customers see only their page', 'Each statement link opens one customer’s khata. You can stop an old link whenever you want.'],
];
// Sample figures for the picture on this page only.
const SAMPLE = [[42, 18], [15, 30], [38, 52], [20, 12], [55, 24], [12, 61], [28, 35], [46, 20], [10, 44], [33, 58], [24, 16], [51, 39], [18, 66], [30, 48]].map(([g, r], i) => ({ dayDate: `2026-11-${String(i + 1).padStart(2, '0')}`, gavePaise: g * 10000, gotPaise: r * 10000 }));

const Part = ({ title, body, points, children, flip }: { title: string; body: string; points: string[]; children: ReactNode; flip?: boolean }) => (
  <section className="mx-auto grid max-w-6xl items-center gap-x-16 gap-y-8 px-5 py-14 lg:grid-cols-2 lg:py-20">
    <div className={flip ? 'lg:order-2' : ''}><h2 className="text-[clamp(1.9rem,3.6vw,2.75rem)] leading-[1.08] font-bold">{title}</h2><p className="mt-4 max-w-lg text-lg text-muted">{body}</p>
      <ul className="mt-6 grid gap-2.5">{points.map((x) => <li key={x} className="flex gap-3"><Icon name="check" className="mt-0.5 text-got" />{x}</li>)}</ul></div>
    <div className="min-w-0">{children}</div>
  </section>
);

export default function Home() {
  return (
    <>
      <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-4"><Brand /><Link href="/login" className={btn('plain', true)}>Log in</Link></header>
      <main>
        <section className="mx-auto grid max-w-6xl items-center gap-x-14 gap-y-10 px-5 pt-8 pb-16 lg:grid-cols-[1fr_1.02fr] lg:pt-14 lg:pb-24">
          <div>
            <h1 className="text-[clamp(2.9rem,7vw,5.25rem)] leading-[0.95] font-extrabold tracking-[-0.03em]" style={{ fontStretch: '80%' }}>Your shop’s khata, always added up.</h1>
            <p className="mt-6 max-w-md text-xl text-muted">Write down what you gave and what you got. The balance, the reminder, the stock and the reports follow from that one entry.</p>
            <Link href="/login" className={`${btn('ink')} mt-8 !h-13 !px-7 text-lg`}>Start your khata</Link>
          </div>
          <HeroLedger />
        </section>

        <div className="bg-white"><Part title="One bill. Three books updated." body="Change the quantity here. The customer’s khata, your stock and your cash move with the bill, and go back if you cancel it." points={['CGST, SGST and IGST worked out for you', 'Sales, purchases, returns and estimates', 'PDF bills with your UPI QR code', 'Low stock shown before you run out']} flip><BillDemo /></Part></div>

        <Part title="Ask for money without the awkward call" body="Open a customer, press Remind, and the message is ready in WhatsApp with their balance and a link to every entry." points={['Due dates and credit limits for each customer', 'They check the entries and pay by UPI from the same link', 'Go through everyone who owes you, one tap each']}>
          <div className="mx-auto max-w-md rounded-2xl bg-white p-5 shadow-page sm:p-7"><p className="mb-3 text-[15px] text-muted">Message to Lakshmi</p>
            <p className="rounded-xl rounded-tl-sm bg-got-soft p-4 text-[17px]">Hello Lakshmi, your balance of ₹460 at Ganesh Stores is due. See the details and pay by UPI here: <span className="text-petrol underline">your statement link</span></p>
            <div className="mt-4 flex items-center justify-between gap-4 rounded-xl bg-paper p-4"><span><span className="block text-[15px] text-muted">You have to pay</span><span className="figure mt-1 block text-3xl">₹460</span></span><span className="rounded-lg bg-petrol px-4 py-2 font-semibold text-white">Pay by UPI</span></div></div>
        </Part>

        <div className="bg-white"><Part title="See the week in one line" body="Money that came in stands above the line. Money that went out hangs below it. Move across the days to read each one." points={['Cash in hand and online balance, kept apart', 'Profit and loss, GST and HSN summaries', 'Staff attendance, advances and salary due', 'Every report in PDF and Excel for your accountant']} flip><div className="rounded-2xl bg-white p-5 shadow-page sm:p-7"><FlowChart days={SAMPLE} /><p className="mt-4 text-[15px] text-muted">Figures from a sample shop.</p></div></Part></div>

        <section className="mx-auto max-w-6xl px-5 py-14 lg:py-20"><h2 className="max-w-xl text-[clamp(1.9rem,3.6vw,2.75rem)] leading-[1.08] font-bold">A record you and your customer can both rely on</h2>
          <dl className="mt-10 grid grid-cols-1 gap-x-12 gap-y-8 md:grid-cols-3">{TRUST.map(([icon, t, b]) => <div key={t} className="border-t-2 border-body pt-4"><dt className="flex items-center gap-2.5 text-lg font-semibold"><Icon name={icon} className="text-petrol" />{t}</dt><dd className="mt-2 text-muted">{b}</dd></div>)}</dl></section>

        <section className="bg-white"><div className="mx-auto grid max-w-6xl gap-x-16 gap-y-6 px-5 py-14 lg:grid-cols-[1fr_1.7fr] lg:py-20"><h2 className="text-[clamp(1.9rem,3.6vw,2.75rem)] leading-[1.08] font-bold">Questions shopkeepers ask</h2>
          <div>{FAQ.map(([q, a]) => <details key={q} className="group border-b border-line py-1 first:border-t"><summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-3 text-lg font-medium [&::-webkit-details-marker]:hidden">{q}<Icon name="down" className="text-muted transition-transform group-open:rotate-180" /></summary><p className="max-w-2xl pb-4 text-muted">{a}</p></details>)}</div></div></section>
      </main>
      <footer className="bg-petrol-deep text-white"><div className="mx-auto max-w-6xl px-5 pt-16 pb-8"><div className="flex flex-wrap items-end justify-between gap-8"><p className="max-w-xl text-[clamp(2.2rem,5vw,3.75rem)] leading-none font-extrabold tracking-[-0.025em]" style={{ fontStretch: '80%' }}>Open the first page today.</p><Link href="/login" className={`${btn('plain')} !h-13 !px-7 text-lg`}>Start your khata</Link></div>
        <div className="mt-14 flex flex-wrap items-center justify-between gap-4 border-t border-white/20 pt-6"><Brand light /><p className="text-white/75">{APP_NAME} is made by AskusNext Global Solutions Private Limited. <Link href="/developers" className="underline">For developers</Link></p></div></div></footer>
    </>
  );
}
