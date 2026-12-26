import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Alert, Card, Table } from 'antd';
import dayjs from 'dayjs';
import PeriodPicker from '../components/PeriodPicker';
import { monthPeriod, periodText } from '../lib/period';
import { apiClient } from '../api/api';
import type { CollectionReport, PersonCollections } from '../types';

const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`;
const item = (r: { ticketId: string; ticketNumber: string }) => <Link to={`/tickets/${r.ticketId}`}>{r.ticketNumber}</Link>;

function Details({ person }: { person: PersonCollections }) {
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div>
        <b>Pending ({person.dues.length})</b>
        <Table size="small" pagination={false} rowKey="ticketId" dataSource={person.dues} scroll={{ x: true }} columns={[
          { title: 'Work item', render: (_, r) => item(r) },
          { title: 'Customer', dataIndex: 'customerName' },
          { title: 'Net payable', dataIndex: 'netPayable', render: rupees },
          { title: 'Collected', dataIndex: 'collected', render: rupees },
          { title: 'Remaining', dataIndex: 'remaining', render: (v: number) => <b style={{ color: '#b45309' }}>{rupees(v)}</b> },
        ]} />
      </div>
      <div>
        <b>Collected in the period ({person.receipts.length})</b>
        <Table size="small" pagination={false} rowKey={(r) => `${r.ticketId}-${r.at}`} dataSource={person.receipts} scroll={{ x: true }} columns={[
          { title: 'Date', dataIndex: 'at', render: (v: string) => dayjs(v).format('DD/MM/YYYY') },
          { title: 'Work item', render: (_, r) => item(r) },
          { title: 'Customer', dataIndex: 'customerName' },
          { title: 'Amount', dataIndex: 'amount', render: rupees },
        ]} />
      </div>
    </div>
  );
}

export default function CollectionsPage() {
  const [params] = useSearchParams();
  const userId = params.get('userId') ?? undefined;
  const [key, setKey] = useState(() => params.get('period') ?? monthPeriod(dayjs()));
  const [report, setReport] = useState<CollectionReport | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let current = true;
    setReport(null);
    setError('');
    apiClient.getCollections(key, userId)
      .then((r) => { if (current) setReport(r); })
      .catch((e) => { if (current) setError(e instanceof Error ? e.message : 'Could not load the collections.'); });
    return () => { current = false; };
  }, [key, userId]);

  return (
    <Card title="Payment collections" style={{ borderRadius: 12 }}>
      <div style={{ marginBottom: 14 }}><PeriodPicker value={key} onChange={setKey} /></div>
      {error ? <Alert type="error" message={error} /> : (
        <>
          <div style={{ marginBottom: 12, fontSize: 15 }}>
            {periodText(key)}: collected <b style={{ color: '#059669' }}>{rupees(report?.achieved ?? 0)}</b>
            {' · '}still to collect (as of today) <b style={{ color: '#b45309' }}>{rupees(report?.pending ?? 0)}</b>
          </div>
          <Table loading={!report} pagination={false} rowKey={(p) => p.id ?? 'unassigned'} dataSource={report?.people ?? []} scroll={{ x: true }}
            expandable={{ expandedRowRender: (p) => <Details person={p} />, expandRowByClick: true }}
            columns={[
              { title: 'Employee', dataIndex: 'name' },
              { title: 'Collected', dataIndex: 'achieved', render: rupees, sorter: (a, b) => a.achieved - b.achieved },
              { title: 'Pending', dataIndex: 'pending', render: rupees, sorter: (a, b) => a.pending - b.pending },
              { title: 'Pending items', render: (_, p) => p.dues.length },
            ]} />
        </>
      )}
    </Card>
  );
}
