import { useEffect } from 'react';
import { notification } from 'antd';
import { calendarApi } from '../api/calendar';
import { notify } from '../chat/alerts';

const CHECK_EVERY_MS = 60 * 60_000;
const SHOWN_KEY = 'askus_renewal_reminder_day';

/** Tells the signed-in person, once a day, about their renewals due within a month, and expired ones until they are renewed. */
export default function RenewalReminder({ userId }: { userId: string }) {
  useEffect(() => {
    if (!process.env.NEXT_PUBLIC_API_BASE_URL) return undefined;
    const check = async () => {
      const day = `${userId}:${new Date().toLocaleDateString('en-CA')}`;
      if (localStorage.getItem(SHOWN_KEY) === day) return;
      try {
        const due = await calendarApi.renewalReminders();
        if (!due.length) return;
        localStorage.setItem(SHOWN_KEY, day);
        const title = `${due.length} renewal${due.length > 1 ? 's' : ''} to follow up`;
        const today = new Date().toLocaleDateString('en-CA');
        const lines = due.slice(0, 5).map((r) => `${r.date < today ? 'Expired ' : ''}${r.date.split('-').reverse().join('/')} · ${r.title.replace('Renewal due: ', '')}`);
        notification.warning({ message: title, description: <>{lines.map((l) => <div key={l}>{l}</div>)}</>, duration: 0 });
        notify(title, lines.join('\n'), { tag: 'askus-renewal' });
      } catch { /* a reminder must never get in the way; the next check tries again */ }
    };
    void check();
    const timer = setInterval(() => void check(), CHECK_EVERY_MS);
    return () => clearInterval(timer);
  }, [userId]);
  return null;
}
