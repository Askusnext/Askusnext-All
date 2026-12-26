import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Button, Card, DatePicker, Form, Input, InputNumber, Modal, Popconfirm, Select, Skeleton, Table, Tabs, Tooltip, message } from 'antd';
import { MinusCircleOutlined, PlusCircleOutlined } from '@ant-design/icons';
import dayjs, { type Dayjs } from 'dayjs';
import PeriodPicker from '../components/PeriodPicker';
import { isMonth, monthPeriod, periodDays, periodText } from '../lib/period';
import { apiClient } from '../api/api';
import type { CompanyEntry, CompanyEntryInput, CompanyPerformance, CompanyPerson, CompanyTotals } from '../types';

const INK = '#111827';
const SOFT = '#475569';
const LINE = '#e5e7eb';
/** Money in and money out keep these colours everywhere on the page. */
const IN = '#257de0';
const OUT = '#f47230';
const rupees = (n: number) => `${n < 0 ? '−' : ''}₹${Math.abs(n).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
/** For the chart's axis: 1.5L rather than 1,50,000. */
const short = (n: number) => (n >= 1e7 ? `${+(n / 1e7).toFixed(1)}Cr` : n >= 1e5 ? `${+(n / 1e5).toFixed(1)}L` : n >= 1e3 ? `${+(n / 1e3).toFixed(1)}K` : `${n}`);
const monthName = (m: string, format = 'MMM YYYY') => dayjs(`${m}-01`).format(format);
const CARD = { borderRadius: 12, height: '100%' } as const;
type Tab = 'employees' | 'partners' | 'entries' | 'missing';

const Net = ({ value }: { value: number }) => <b style={{ color: value < 0 ? '#b91c1c' : '#166534' }}>{rupees(value)}</b>;

function Tile({ label, value, note, onClick, to }: { label: string; value: ReactNode; note: string; onClick?: () => void; to?: string }) {
  const body = (
    <>
      <div style={{ fontSize: 13, color: SOFT }}>{label}</div>
      <div style={{ fontSize: 25, fontWeight: 700, color: INK, margin: '2px 0' }}>{value}</div>
      <div style={{ fontSize: 12.5, color: SOFT }}>{note}</div>
    </>
  );
  const style = { display: 'block', width: '100%', boxSizing: 'border-box' as const, textDecoration: 'none', textAlign: 'left' as const, padding: '14px 16px', background: '#fff', border: `1px solid ${LINE}`, borderRadius: 12, cursor: 'pointer', font: 'inherit' };
  return to ? <Link to={to} style={style}>{body}</Link> : <button type="button" onClick={onClick} style={style}>{body}</button>;
}

/** Income beside spending for each month, to one scale. The figures under it are the same data as a table. */
function Trend({ months }: { months: CompanyTotals[] }) {
  const years = new Set(months.map((m) => m.month.slice(0, 4))).size > 1;
  const max = Math.max(1, ...months.flatMap((m) => [m.income, m.spent]));
  const step = [1, 2, 2.5, 5, 10].map((k) => k * 10 ** Math.floor(Math.log10(max / 3))).find((s) => s * 4 >= max) ?? max / 4;
  const top = Math.ceil(max / step) * step;
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
  const H = 250;
  const bar = (value: number, color: string) => <div style={{ width: 22, maxWidth: '38%', height: (value / top) * H, minHeight: value > 0 ? 2 : 0, background: color, borderRadius: '4px 4px 0 0' }} />;
  // A long period scrolls sideways inside its card.
  const width = { minWidth: months.length * 62 };
  return (
    <>
      <div style={{ display: 'flex', gap: 18, fontSize: 13, color: INK, marginBottom: 14 }}>
        {[['Income', IN], ['Spent and given away', OUT]].map(([name, color]) => (
          <span key={name} style={{ display: 'flex', alignItems: 'center', gap: 6 }}><i style={{ width: 11, height: 11, borderRadius: 3, background: color }} />{name}</span>
        ))}
      </div>
      <div style={{ overflowX: 'auto', paddingTop: 10 }}>
      <div style={{ position: 'relative', height: H, marginLeft: 48, ...width }}>
        {ticks.map((t) => (
          <div key={t} style={{ position: 'absolute', left: 0, right: 0, bottom: (t / top) * H, borderTop: `1px solid ${t ? '#eef0f3' : '#94a3b8'}` }}>
            <span style={{ position: 'absolute', right: '100%', top: -9, marginRight: 8, fontSize: 12, color: SOFT, whiteSpace: 'nowrap' }}>₹{short(t)}</span>
          </div>
        ))}
        <div style={{ position: 'absolute', inset: 0, display: 'flex' }}>
          {months.map((m) => (
            <Tooltip key={m.month} title={<><b>{monthName(m.month)}</b><br />Income {rupees(m.income)}<br />Spent {rupees(m.spent)}<br />Net profit {rupees(m.net)}</>}>
              <div tabIndex={0} aria-label={`${monthName(m.month)}: income ${rupees(m.income)}, spent ${rupees(m.spent)}, net profit ${rupees(m.net)}`}
                style={{ flex: 1, display: 'flex', alignItems: 'flex-end', justifyContent: 'center', gap: 2 }}>
                {bar(m.income, IN)}{bar(m.spent, OUT)}
              </div>
            </Tooltip>
          ))}
        </div>
      </div>
      <div style={{ display: 'flex', marginLeft: 48, marginTop: 6, ...width }}>
        {months.map((m) => (
          <div key={m.month} style={{ flex: 1, textAlign: 'center', fontSize: 12.5, color: INK, minWidth: 0 }}>{monthName(m.month, years ? "MMM 'YY" : 'MMM')}<br /><Net value={Math.round(m.net)} /></div>
        ))}
      </div>
      </div>
      <div style={{ marginTop: 6, fontSize: 12.5, color: SOFT, textAlign: 'center' }}>The amount under each month is its net profit.</div>
    </>
  );
}

/** The month as a sum: what came in, less everything that went out. */
function Statement({ report, open }: { report: CompanyPerformance; open: (t: Tab) => void }) {
  const incomes: [string, number, Tab][] = [['Commission and charges on work items', report.workIncome, 'employees'], ['Product sales (before GST)', report.productSales, 'entries'], ['Other income', report.otherIncome, 'entries']];
  const out: [string, number, Tab][] = [['Cashback to customers', report.cashback, 'employees'], ['Referral commission to partners', report.referral, 'partners'], ...report.expenseGroups.map((g): [string, number, Tab] => [g.category, g.amount, 'entries'])];
  const max = Math.max(1, ...[...incomes, ...out].map((x) => x[1]));
  const row = ([label, amount, tab]: [string, number, Tab], color: string, sign: string) => (
    <button type="button" key={label} onClick={() => open(tab)} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.5fr) minmax(40px, 1fr) auto', gap: 12, alignItems: 'center', width: '100%', padding: '7px 0', background: 'none', border: 0, borderBottom: `1px solid ${LINE}`, font: 'inherit', textAlign: 'left', cursor: 'pointer', color: INK }}>
      <span>{label}</span>
      <span style={{ height: 10 }}><span style={{ display: 'block', height: 10, width: `${(amount / max) * 100}%`, background: color, borderRadius: '0 4px 4px 0' }} /></span>
      <span style={{ minWidth: 92, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{amount ? sign : ''}{rupees(amount)}</span>
    </button>
  );
  const total = (label: string, value: ReactNode) => <div style={{ display: 'flex', justifyContent: 'space-between', padding: '9px 0', fontWeight: 700, color: INK }}><span>{label}</span><span>{value}</span></div>;
  return (
    <div style={{ fontSize: 14 }}>
      {incomes.map((x) => row(x, IN, ''))}
      {total('Total income', rupees(report.income))}
      {out.map((x) => row(x, OUT, '− '))}
      {total('Total spent and given away', `− ${rupees(report.spent)}`)}
      <div style={{ borderTop: `2px solid ${INK}`, fontSize: 17 }}>{total(report.net < 0 ? 'Net loss' : 'Net profit', <Net value={report.net} />)}</div>
    </div>
  );
}

/** The five best, as bars of one measure. */
function Leaders({ people, value, show, empty }: { people: CompanyPerson[]; value: (p: CompanyPerson) => number; show: (p: CompanyPerson) => string; empty: string }) {
  const best = people.slice(0, 5);
  const max = Math.max(1, ...best.map(value));
  if (!best.length) return <div style={{ color: SOFT }}>{empty}</div>;
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      {best.map((p, i) => (
        <div key={p.id ?? p.name}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 14, color: INK, marginBottom: 4 }}><span>{i + 1}. {i ? p.name : <b>{p.name}</b>}</span><span>{show(p)}</span></div>
          <div style={{ height: 10, width: `${(Math.max(0, value(p)) / max) * 100}%`, minWidth: value(p) > 0 ? 2 : 0, background: IN, borderRadius: '0 4px 4px 0' }} />
        </div>
      ))}
    </div>
  );
}

const itemLink = (r: { ticketId: string; ticketNumber: string }) => <Link to={`/tickets/${r.ticketId}`}>{r.ticketNumber}</Link>;
const money = (title: string, k: 'turnover' | 'income' | 'cashback' | 'referral') => ({ title, dataIndex: k, align: 'right' as const, render: (v: number | null) => (v == null ? 'Not entered' : rupees(v)) });

function People({ people, who }: { people: CompanyPerson[]; who: string }) {
  const by = (k: 'count' | 'turnover' | 'income' | 'cashback' | 'referral' | 'net') => (a: CompanyPerson, b: CompanyPerson) => a[k] - b[k];
  return (
    <Table size="small" pagination={false} rowKey={(p) => p.id ?? p.name} dataSource={people} scroll={{ x: true }}
      expandable={{ expandRowByClick: true, expandedRowRender: (p) => (
        <Table size="small" pagination={false} rowKey="ticketId" dataSource={p.items} scroll={{ x: true }} columns={[
          { title: 'Work item', render: (_, r) => itemLink(r) }, { title: 'Customer', dataIndex: 'customerName' }, { title: 'Type', dataIndex: 'type' },
          { title: 'Closed on', dataIndex: 'closedAt', render: (v: string) => dayjs(v).format('DD/MM/YYYY') },
          money('Turnover', 'turnover'), money('Income', 'income'), money('Cashback', 'cashback'), money('Referral', 'referral'),
          { title: 'Left for Askus', align: 'right', render: (_, r) => <Net value={r.net} /> },
        ]} />
      ) }}
      columns={[
        { title: who, dataIndex: 'name' }, { title: 'Closed', dataIndex: 'count', align: 'right', sorter: by('count') },
        { ...money('Turnover', 'turnover'), sorter: by('turnover') }, { ...money('Income', 'income'), sorter: by('income') }, { ...money('Cashback', 'cashback'), sorter: by('cashback') }, { ...money('Referral', 'referral'), sorter: by('referral') },
        { title: 'Left for Askus', align: 'right', render: (_, p) => <Net value={p.net} />, sorter: by('net') },
      ]} />
  );
}

type Editing = { kind: 'IN' | 'OUT'; entry?: CompanyEntry };

function EntryModal({ editing, last, categories, onClose, onSaved }: { editing: Editing; last: Dayjs; categories: CompanyPerformance['categories']; onClose: () => void; onSaved: () => void }) {
  const [form] = Form.useForm();
  const [busy, setBusy] = useState(false);
  const { kind, entry } = editing;
  const word = kind === 'OUT' ? 'expense' : 'income';
  const save = async () => {
    const v = await form.validateFields().catch(() => null);
    if (!v) return;
    setBusy(true);
    const input: CompanyEntryInput = { kind, entryDate: (v.entryDate as Dayjs).format('YYYY-MM-DD'), category: v.category, amount: v.amount, party: v.party || undefined, notes: v.notes || undefined };
    try {
      await (entry ? apiClient.updateCompanyEntry(entry.id, input) : apiClient.addCompanyEntry(input));
      message.success('Saved');
      onSaved();
    } catch (e) { message.error(e instanceof Error ? e.message : 'Could not save'); } finally { setBusy(false); }
  };
  return (
    <Modal open title={`${entry ? 'Edit' : 'Add'} ${word}`} okText="Save" confirmLoading={busy} onOk={() => void save()} onCancel={onClose}>
      <Form form={form} layout="vertical" initialValues={entry ? { ...entry, entryDate: dayjs(entry.entryDate) } : { entryDate: last.isAfter(dayjs()) ? dayjs() : last }}>
        <Form.Item name="category" label={kind === 'OUT' ? 'Spent on' : 'Received for'} rules={[{ required: true, message: 'Choose one' }]}><Select options={categories[kind].map((c) => ({ value: c, label: c }))} /></Form.Item>
        <Form.Item name="amount" label="Amount (₹)" rules={[{ required: true, message: 'Enter the amount' }]}><InputNumber min={0.01} precision={2} style={{ width: '100%' }} /></Form.Item>
        <Form.Item name="entryDate" label="Date" rules={[{ required: true, message: 'Choose the date' }]}><DatePicker format="DD/MM/YYYY" style={{ width: '100%' }} /></Form.Item>
        <Form.Item name="party" label={kind === 'OUT' ? 'Paid to' : 'Received from'}><Input maxLength={120} /></Form.Item>
        <Form.Item name="notes" label="Notes"><Input.TextArea maxLength={300} rows={2} /></Form.Item>
      </Form>
    </Modal>
  );
}

/** What the company earned, gave away, spent and kept, and who brought it in. Super Admin only (the menu, the route and the server all check). */
export default function CompanyPerformancePage() {
  const [key, setKey] = useState(() => monthPeriod(dayjs()));
  const [report, setReport] = useState<CompanyPerformance | null>(null);
  const [error, setError] = useState('');
  const [again, setAgain] = useState(0);
  const [tab, setTab] = useState<Tab>('employees');
  const [editing, setEditing] = useState<Editing | null>(null);
  const details = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let current = true;
    setError('');
    apiClient.getCompanyPerformance(key)
      .then((r) => { if (current) setReport(r); })
      .catch((e) => { if (current) setError(e instanceof Error ? e.message : 'Could not load the company performance.'); });
    return () => { current = false; };
  }, [key, again]);

  const open = (t: Tab) => { setTab(t); details.current?.scrollIntoView?.({ behavior: 'smooth' }); };
  const remove = async (id: string) => {
    try { await apiClient.deleteCompanyEntry(id); setAgain((n) => n + 1); } catch (e) { message.error(e instanceof Error ? e.message : 'Could not delete'); }
  };
  const grid = (min: number) => ({ display: 'grid', gap: 14, gridTemplateColumns: `repeat(auto-fit, minmax(min(100%, ${min}px), 1fr))`, marginBottom: 14 });
  const r = report?.month === key ? report : null;

  return (
    <div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', marginBottom: 14 }}>
        <h2 style={{ margin: 0, fontSize: 22, flex: '1 1 260px' }}>Company Performance</h2>
        <PeriodPicker value={key} onChange={setKey} />
        <Button type="primary" icon={<MinusCircleOutlined />} disabled={!r} onClick={() => setEditing({ kind: 'OUT' })}>Add expense</Button>
        <Button icon={<PlusCircleOutlined />} disabled={!r} onClick={() => setEditing({ kind: 'IN' })}>Add other income</Button>
      </div>
      {error ? <Alert type="error" message={error} /> : !r ? <Card style={CARD}><Skeleton active /></Card> : (
        <>
          {r.noCommission.length > 0 && (
            <Alert type="warning" showIcon style={{ marginBottom: 14 }} message={`${r.noCommission.length} closed ${r.noCommission.length === 1 ? 'policy has' : 'policies have'} no total commission entered, so the income shown is lower than the real one.`}
              action={<Button size="small" onClick={() => open('missing')}>View list</Button>} />
          )}
          <div style={grid(190)}>
            <Tile label={r.net < 0 ? 'Net loss' : 'Net profit'} value={<Net value={r.net} />} note="Income less everything spent" onClick={() => open('entries')} />
            <Tile label="Income" value={rupees(r.income)} note="Commission, charges and sales" onClick={() => open('employees')} />
            <Tile label="Spent and given away" value={rupees(r.spent)} note="Cashback, referral, expenses" onClick={() => open('entries')} />
            <Tile label="Turnover" value={rupees(r.turnover)} note={`${r.closed} work item${r.closed === 1 ? '' : 's'} closed`} onClick={() => open('employees')} />
            <Tile label="Collected from customers" value={rupees(r.collected)} note={`Still to collect today: ${rupees(r.pending)}`} to={`/collections?period=${key}`} />
          </div>
          <div style={grid(420)}>
            <Card title={`Profit and loss, ${periodText(key)}`} style={CARD}><Statement report={r} open={open} /></Card>
            <Card title={isMonth(key) ? 'Last 6 months' : 'Month by month'} style={CARD}><Trend months={r.trend} /></Card>
          </div>
          <div style={grid(300)}>
            <Card title="Top referral partners" style={CARD}><Leaders people={r.partners} value={(p) => p.count} show={(p) => `${p.count} closed · ${rupees(p.turnover)}`} empty="No referral was closed in this period." /></Card>
            <Card title="Top employees" style={CARD}><Leaders people={r.employees} value={(p) => p.net} show={(p) => `${rupees(p.net)} · ${p.count} closed`} empty="No work item was closed in this period." /></Card>
            <Card title="Business by type" style={CARD}>
              <Table size="small" pagination={false} rowKey="type" dataSource={r.types} columns={[{ title: 'Type', dataIndex: 'type' }, { title: 'Closed', dataIndex: 'count', align: 'right' }, money('Turnover', 'turnover'), money('Income', 'income')]} />
            </Card>
          </div>
          <div ref={details}>
            <Card style={{ borderRadius: 12 }}>
              <Tabs activeKey={tab} onChange={(k) => setTab(k as Tab)} items={[
                { key: 'employees', label: 'Employees', children: <People people={r.employees} who="Employee" /> },
                { key: 'partners', label: 'Referral partners', children: <People people={r.partners} who="Askus Partner" /> },
                { key: 'entries', label: 'Expenses and other income', children: (
                  <>
                    <Table size="small" pagination={false} rowKey="id" dataSource={r.entries} scroll={{ x: true }} locale={{ emptyText: 'Nothing entered for this period yet.' }} columns={[
                      { title: 'Date', dataIndex: 'entryDate', render: (v: string) => dayjs(v).format('DD/MM/YYYY') }, { title: 'For', dataIndex: 'category' },
                      { title: 'Paid to / received from', dataIndex: 'party', render: (v) => v || '—' }, { title: 'Notes', dataIndex: 'notes', render: (v) => v || '—' },
                      { title: 'Amount', align: 'right', render: (_, e) => `${e.kind === 'OUT' ? '− ' : ''}${rupees(e.amount)}` },
                      { title: 'Entered by', render: (_, e) => (e.updatedByName ? `${e.createdByName}, changed by ${e.updatedByName}` : e.createdByName) },
                      { title: '', render: (_, e) => (
                        <span style={{ whiteSpace: 'nowrap' }}>
                          <Button size="small" type="link" onClick={() => setEditing({ kind: e.kind, entry: e })}>Edit</Button>
                          <Popconfirm title="Delete this entry? It cannot be brought back." okText="Delete" onConfirm={() => remove(e.id)}><Button size="small" type="link" danger>Delete</Button></Popconfirm>
                        </span>
                      ) },
                    ]} />
                    <p style={{ color: SOFT, margin: '10px 0 0' }}>Cash spent on the <Link to="/petty-cash">Petty Cash</Link> page is counted automatically, so do not enter it here again.</p>
                  </>
                ) },
                { key: 'missing', label: `Commission not entered (${r.noCommission.length})`, children: (
                  <Table size="small" pagination={false} rowKey="ticketId" dataSource={r.noCommission} scroll={{ x: true }} locale={{ emptyText: 'Every closed policy has its commission.' }} columns={[
                    { title: 'Work item', render: (_, i) => itemLink(i) }, { title: 'Customer', dataIndex: 'customerName' }, money('Premium', 'turnover'),
                  ]} />
                ) },
              ]} />
            </Card>
          </div>
          <p style={{ color: SOFT, fontSize: 13, marginTop: 12 }}>
            Work items count on the day they were closed. Turnover is the premium, loan or card amount; income is what Askus earned on it. A loan&apos;s commission is not kept on its work item: add it as other income.
          </p>
          {editing && <EntryModal editing={editing} last={periodDays(key)[1]} categories={r.categories} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); setTab('entries'); setAgain((n) => n + 1); }} />}
        </>
      )}
    </div>
  );
}
