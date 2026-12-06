import { useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Skeleton, Tooltip } from 'antd';
import { useNavigate } from 'react-router-dom';
import { AppstoreOutlined, CalendarOutlined, CarOutlined, CreditCardOutlined, CustomerServiceOutlined, ReloadOutlined, SafetyOutlined } from '@ant-design/icons';
import { CATEGORY_LABEL, ticketingApi, type Counters } from '../api/ticketing';
import { useLiveRefresh } from '../hooks/useLiveRefresh';
import { HeaderSlotsContext } from './AppLayout';

const LOOK: Record<string, { icon: ReactNode; tone: string; type: string }> = {
  insurance: { icon: <SafetyOutlined />, tone: 'blue', type: 'Insurance' },
  loans: { icon: <AppstoreOutlined />, tone: 'slate', type: 'Loans' },
  taxi: { icon: <CarOutlined />, tone: 'green', type: 'O2Taxi' },
  general: { icon: <AppstoreOutlined />, tone: 'amber', type: 'General' },
  daily_activity: { icon: <CalendarOutlined />, tone: 'purple', type: 'DailyActivity' },
  support: { icon: <CustomerServiceOutlined />, tone: 'pink', type: 'Support' },
  cc_bill_payment: { icon: <CreditCardOutlined />, tone: 'teal', type: 'CCBillPayment' },
  cc_swipe: { icon: <CreditCardOutlined />, tone: 'red', type: 'CCSwipe' },
};

/**
 * Live per-category counters, straight from the ticket data the signed-in person may see. Refetched on an
 * interval and whenever the tab regains focus, so counts never go stale while this page stays open — for example
 * after a ticket is created in another tab, or this one is just left in the background.
 */
export default function CountersPanel({ userId }: { userId?: string }) {
  const [data, setData] = useState<Counters | null>(null);
  const [failed, setFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const navigate = useNavigate();
  const liveRef = useRef(true);
  const headerSlots = useContext(HeaderSlotsContext);

  const load = useCallback((silent = false) => {
    if (!silent) setData(null);
    else setRefreshing(true);
    setFailed(false);
    ticketingApi.counters(userId)
      .then((d) => { if (liveRef.current) setData(d); })
      .catch(() => { if (liveRef.current) setFailed(true); })
      .finally(() => { if (liveRef.current) setRefreshing(false); });
  }, [userId]);

  useEffect(() => {
    liveRef.current = true;
    load(false);
    return () => { liveRef.current = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  useLiveRefresh(() => load(true));

  if (failed) return null; // e.g. no "reports" permission: the other cards still show
  const rows = (data?.categories ?? []).filter((c) => c.total || c.queue || c.open || c.expiring || c.expired || c.category in LOOK);
  const open = (type?: string) => navigate(type ? `/tickets?type=${type}` : '/tickets');

  return (
    <section className="counters">
      <header className="counters-head">
        <div>
          <h2>Live work item counters</h2>
        </div>
      </header>
      {data && headerSlots.right && createPortal(
        <span className="counters-asof">
          Updated {data.asOf}
          <Tooltip title="Refresh now">
            <button type="button" className="counters-refresh" aria-label="Refresh counters" onClick={() => load(true)} disabled={refreshing}>
              <ReloadOutlined spin={refreshing} />
            </button>
          </Tooltip>
        </span>,
        headerSlots.right
      )}

      {!data ? <Skeleton active paragraph={{ rows: 3 }} /> : (
        <>
          <div className="counters-totals" role="list" aria-label="Totals">
            {[
              { k: 'Total', v: data.totals.total, t: 'slate' },
              { k: 'Waiting', v: data.totals.queue, t: 'blue' },
              { k: 'Open', v: data.totals.open, t: 'amber' },
              { k: 'Expiring in 30 days', v: data.totals.expiring, t: 'pink' },
              { k: 'Expired', v: data.totals.expired, t: 'red' },
            ].map((x) => (
              <div key={x.k} role="listitem" className={`counters-total tone-${x.t}`}><strong>{x.v}</strong><span>{x.k}</span></div>
            ))}
          </div>
          <div className="counters-grid">
            {rows.map((c) => {
              const look = LOOK[c.category] ?? { icon: <AppstoreOutlined />, tone: 'slate', type: '' };
              const insurance = c.category === 'insurance';
              return (
                <button key={c.category} type="button" className={`counter-card tone-${look.tone}`} onClick={() => open(look.type)}
                  aria-label={`${CATEGORY_LABEL[c.category] ?? c.category}: ${c.total} total, ${c.queue} waiting, ${c.open} open. Open work items`}>
                  <span className="counter-card-top">
                    <span className="counter-card-icon" aria-hidden>{look.icon}</span>
                    <span className="counter-card-name">{CATEGORY_LABEL[c.category] ?? c.category}</span>
                  </span>
                  <span className="counter-card-stats">
                    <span><em>{c.total}</em>Total</span>
                    <span><em>{c.queue}</em>Waiting</span>
                    <span><em>{c.open}</em>Open</span>
                    {insurance && <span className={c.expiring ? 'is-warn' : ''}><em>{c.expiring}</em>Expiring</span>}
                    {insurance && <span className={c.expired ? 'is-bad' : ''}><em>{c.expired}</em>Expired</span>}
                  </span>
                </button>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}
