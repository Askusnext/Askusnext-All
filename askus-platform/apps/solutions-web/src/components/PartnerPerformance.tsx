import { useEffect, useState } from 'react';
import { Progress, Skeleton, Tag, Tooltip } from 'antd';
import { apiClient } from '../api/api';
import type { PartnerPerformance as Perf } from '../types';

/** ₹3.5 L, ₹30 L, ₹45,000: lakhs where that reads better. */
const money = (n: number) => {
  const v = Math.round(n);
  if (v >= 100_000) return `₹${parseFloat((v / 100_000).toFixed(2))} L`;
  return `₹${v.toLocaleString('en-IN')}`;
};
const exact = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
const monthName = (ym: string) => new Date(`${ym}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
const tone = (pct: number) => (pct >= 100 ? '#16a34a' : pct >= 50 ? '#2563eb' : '#f59e0b');

/**
 * The partner's month at a glance: what they are expected to bring in, what they have brought in, what they have earned and
 * what is left. A freelancer has no target; an experienced partner has a target for each product and a basic pay.
 */
export default function PartnerPerformance({ userId }: { userId?: string }) {
  const [perf, setPerf] = useState<Perf | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    setPerf(null); setError('');
    apiClient.getPartnerPerformance(userId).then((p) => { if (live) setPerf(p); }).catch((e) => { if (live) setError(e instanceof Error ? e.message : 'Could not load the targets'); });
    return () => { live = false; };
  }, [userId]);

  if (error) return null; // The rest of the dashboard still works.
  if (!perf) return <div className="pp"><Skeleton active paragraph={{ rows: 3 }} /></div>;

  const experienced = perf.category === 'EXPERIENCED';
  const tracked = perf.segments.filter((s) => s.tracked && s.target);
  const attainment = tracked.length ? Math.round(tracked.reduce((sum, s) => sum + (s.percent ?? 0), 0) / tracked.length) : 0;
  const hit = perf.segments.filter((s) => s.target != null && s.achieved >= s.target).length;
  const left = tracked.reduce((sum, s) => sum + (s.remaining ?? 0), 0);
  const perDay = perf.daysLeft > 0 ? Math.ceil(left / perf.daysLeft) : left;

  return (
    <section className="pp">
      <div className="pp-hero">
        <div className="pp-hero-main">
          <div className="pp-eyebrow">{monthName(perf.month)} · {perf.daysLeft} day{perf.daysLeft === 1 ? '' : 's'} left</div>
          <h2>{experienced ? 'Your monthly targets' : 'Your business this month'}</h2>
          <div className="pp-chips">
            <span className="pp-chip">{experienced ? perf.tier?.label : 'Askus Partner - Freelancer'}</span>
            {perf.partner.code && <span className="pp-chip">{perf.partner.code}</span>}
            <span className="pp-chip">{!experienced ? 'No target' : left > 0 ? 'Targets must be achieved this month' : 'All tracked targets achieved'}</span>
            <span className="pp-chip">{perf.openItems} work item{perf.openItems === 1 ? '' : 's'} in progress</span>
          </div>
          <div className="pp-figures">
            {experienced ? (
              <>
                <div><span>Basic pay</span><b>{exact(perf.basicPay)}</b></div>
                <div><span>Incentive earned</span><b>{exact(perf.incentive)}</b></div>
                <div className="is-total"><span>Total earned so far</span><b>{exact(perf.earned)}</b></div>
              </>
            ) : (
              <>
                <div><span>Business brought in</span><b>{money(perf.totalAchieved)}</b></div>
                <div><span>Closed this month</span><b>{perf.closedItems}</b></div>
                <div className="is-total"><span>Commission earned</span><b>{exact(perf.commission)}</b></div>
              </>
            )}
          </div>
        </div>
        {experienced && (
          <div className="pp-ring">
            <Progress type="circle" percent={attainment} size={132} strokeColor="#fff" trailColor="rgba(255,255,255,.22)" strokeWidth={9}
              format={(p) => <span className="pp-ring-text"><b>{p}%</b><small>of targets</small></span>} />
            <div className="pp-ring-note">{hit} of {perf.segments.length} products on target</div>
          </div>
        )}
      </div>

      {experienced && left > 0 && (
        <div className="pp-pace">
          <b>{money(left)}</b> still to go across the products we track. To finish the month on target, bring in about <b>{money(perDay)}</b> a day for the next {perf.daysLeft} day{perf.daysLeft === 1 ? '' : 's'}.
        </div>
      )}

      <div className="pp-grid">
        {perf.segments.map((s) => {
          const pct = s.percent ?? 0;
          const done = s.target != null && s.achieved >= s.target;
          return (
            <article key={s.key} className={`pp-card${s.tracked ? '' : ' is-muted'}`}>
              <header>
                <span>{s.label}</span>
                {!s.tracked ? <Tag bordered={false} style={{ margin: 0 }}>Tracking soon</Tag>
                  : done ? <Tag bordered={false} color="success" style={{ margin: 0 }}>Target met</Tag>
                  : s.target != null ? <Tag bordered={false} color={pct >= 50 ? 'processing' : 'warning'} style={{ margin: 0 }}>{pct}%</Tag> : null}
              </header>
              <div className="pp-achieved">{money(s.achieved)}</div>
              {s.target != null ? (
                <>
                  <Progress percent={pct} showInfo={false} strokeColor={tone(pct)} trailColor="#eef1f6" size={['100%', 8]} />
                  <div className="pp-row"><span>Target</span><b>{money(s.target)}</b></div>
                  <div className="pp-row"><span>{done ? 'Above target' : 'Still to go'}</span><b>{done ? money(s.achieved - s.target) : money(s.remaining ?? 0)}</b></div>
                  <div className="pp-row"><span>Incentive earned</span>
                    {s.incentiveRule ? <Tooltip title={s.incentiveRule}><b className={s.incentive ? 'is-gain' : ''}>{exact(s.incentive)}</b></Tooltip> : <b>—</b>}
                  </div>
                </>
              ) : (
                <div className="pp-row"><span>This month</span><b>{s.tracked ? 'No target for freelancers' : '—'}</b></div>
              )}
            </article>
          );
        })}
      </div>
      <div className="pp-foot">
        {experienced
          ? 'Business is counted from work items you created or referred that are closed this month; those in progress count once closed. Incentive is paid on business above the target.'
          : 'Business is counted from work items you created or referred that are closed this month; those in progress count once closed. Commission is what Askus recorded for your referrals.'}
      </div>
    </section>
  );
}
