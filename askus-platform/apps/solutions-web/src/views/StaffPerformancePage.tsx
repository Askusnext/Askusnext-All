import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Card, Progress, Skeleton, Table, Tabs, Tag } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import dayjs from 'dayjs';
import PeriodPicker from '../components/PeriodPicker';
import { monthPeriod, periodText } from '../lib/period';
import { apiClient } from '../api/api';
import type { StaffPerformance, StaffPerformancePerson as Person } from '../types';

const SOFT = '#475569';
const BAR = '#257de0';
const rupees = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const GROUPS = [
  { key: 'Employee', label: 'Employees', empty: 'No employee to show.' },
  { key: 'Partner', label: 'Askus Partners', empty: 'No Askus Partner with monthly targets yet. Choose the role "Askus Partner" for them in User Management.' },
  { key: 'Freelancer', label: 'Askus Partners - Freelancers', empty: 'No freelancer to show.' },
] as const;

/** Who closed the most, as bars of one measure. */
function Best({ people }: { people: Person[] }) {
  const best = people.filter((p) => p.closed).slice(0, 5);
  if (!best.length) return <p style={{ color: SOFT, margin: '0 0 16px' }}>Nobody here closed a work item in this period.</p>;
  return (
    <div style={{ display: 'grid', gap: 10, margin: '0 0 20px', maxWidth: 640 }}>
      <b>Most work items closed</b>
      {best.map((p) => (
        <div key={p.id} style={{ display: 'grid', gridTemplateColumns: 'minmax(90px, 170px) 1fr 40px', gap: 10, alignItems: 'center', fontSize: 14 }}>
          <span>{p.name}</span>
          <span style={{ height: 10, width: `${(p.closed / best[0].closed) * 100}%`, background: BAR, borderRadius: '0 4px 4px 0' }} />
          <b>{p.closed}</b>
        </div>
      ))}
    </div>
  );
}

function Details({ person }: { person: Person }) {
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      {person.targets && (
        <Table size="small" pagination={false} rowKey="label" dataSource={person.targets.products} scroll={{ x: true }} columns={[
          { title: 'Target for', dataIndex: 'label' },
          { title: 'Target', dataIndex: 'target', align: 'right', render: rupees }, { title: 'Achieved', dataIndex: 'achieved', align: 'right', render: rupees },
          { title: 'Still to go', align: 'right', render: (_, s) => (s.achieved >= s.target ? <Tag color="success">Achieved</Tag> : rupees(s.target - s.achieved)) },
        ]} />
      )}
      <Table size="small" pagination={false} rowKey="ticketId" dataSource={person.items} scroll={{ x: true }} locale={{ emptyText: 'Nothing closed in this period.' }} columns={[
        { title: 'Work item', render: (_, r) => <Link to={`/tickets/${r.ticketId}`}>{r.ticketNumber}</Link> }, { title: 'Customer', dataIndex: 'customerName' }, { title: 'Type', dataIndex: 'type' },
        { title: 'Closed on', dataIndex: 'closedAt', render: (v: string) => dayjs(v).format('DD/MM/YYYY') }, { title: 'Business', dataIndex: 'business', align: 'right', render: rupees },
      ]} />
    </div>
  );
}

function columns(group: Person['group']): ColumnsType<Person> {
  const count = (title: string, k: 'created' | 'closed' | 'open') => ({ title, dataIndex: k, align: 'right' as const, sorter: (a: Person, b: Person) => a[k] - b[k] });
  const money = (title: string, k: 'business' | 'collected' | 'earned') => ({ title, dataIndex: k, align: 'right' as const, render: rupees, sorter: (a: Person, b: Person) => a[k] - b[k] });
  return [
    { title: 'Name', render: (_, p) => <><b>{p.name}</b>{p.code && <div style={{ fontSize: 12.5, color: SOFT }}>{p.code}</div>}</> },
    ...(group === 'Partner' ? [{
      title: 'Target', width: 210, sorter: (a: Person, b: Person) => (a.targets?.percent ?? 0) - (b.targets?.percent ?? 0),
      render: (_: unknown, p: Person) => p.targets && (
        <>
          <Progress percent={p.targets.percent} size="small" strokeColor={BAR} status="normal" />
          <div style={{ fontSize: 12.5, color: SOFT }}>{p.targets.met === p.targets.count ? 'All achieved' : `${p.targets.met} of ${p.targets.count} products achieved`}{p.targets.months > 1 && ` · ${p.targets.months} months`}</div>
        </>
      ),
    }] : []),
    count('Created', 'created'), count('Closed', 'closed'), count('Open now', 'open'), money('Business', 'business'),
    ...(group === 'Employee' ? [money('Collected', 'collected')] : group === 'Partner' ? [money('Basic pay + incentive', 'earned')] : [money('Commission earned', 'earned')]),
  ];
}

/** What each employee, Askus Partner and freelancer did in a month or between two dates. An Admin sees their team, a Super Admin everyone. */
export default function StaffPerformancePage() {
  const [key, setKey] = useState(() => monthPeriod(dayjs()));
  const [report, setReport] = useState<StaffPerformance | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let current = true;
    setReport(null);
    setError('');
    apiClient.getStaffPerformance(key).then((r) => { if (current) setReport(r); })
      .catch((e) => { if (current) setError(e instanceof Error ? e.message : 'Could not load the performance.'); });
    return () => { current = false; };
  }, [key]);

  return (
    <Card title={`Performance, ${periodText(key)}`} style={{ borderRadius: 12 }}>
      <div style={{ marginBottom: 14 }}><PeriodPicker value={key} onChange={setKey} /></div>
      {error ? <Alert type="error" message={error} /> : !report ? <Skeleton active /> : (
        <>
          <Tabs items={GROUPS.map((g) => {
            const people = report.people.filter((p) => p.group === g.key);
            return {
              key: g.key, label: `${g.label} (${people.length})`,
              children: people.length === 0 ? <p style={{ color: SOFT }}>{g.empty}</p> : (
                <>
                  <Best people={people} />
                  <Table size="middle" pagination={false} rowKey="id" dataSource={people} columns={columns(g.key)} scroll={{ x: true }}
                    expandable={{ expandRowByClick: true, expandedRowRender: (p) => <Details person={p} /> }} />
                </>
              ),
            };
          })} />
          <p style={{ color: SOFT, fontSize: 13, margin: '14px 0 0' }}>
            Business is the premium, loan or card amount of the work closed in the period. An employee gets the work assigned to them; a partner gets the work they created or referred, so one work item can count for both. Targets go by the premium before GST. Over several months, each month&apos;s target and basic pay is counted from the month the partner&apos;s account was made, using the role they have now; a part of a month counts as a whole month.
          </p>
        </>
      )}
    </Card>
  );
}
