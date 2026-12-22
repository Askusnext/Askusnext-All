import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card, Col, Row } from 'antd';
import { apiClient } from '../api/api';
import type { CollectionReport } from '../types';

/** This month's collections at a glance; opens the person-by-person list. */
export default function CollectionsTile({ userId }: { userId?: string }) {
  const navigate = useNavigate();
  const [report, setReport] = useState<CollectionReport | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let current = true;
    setReport(null);
    setFailed(false);
    apiClient.getCollections(undefined, userId).then((r) => { if (current) setReport(r); }).catch(() => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [userId]);

  const open = () => navigate(`/collections${userId ? `?userId=${userId}` : ''}`);
  const figure = (label: string, value: number | undefined, color: string) => (
    <Col xs={12}>
      <div style={{ color: '#64748b', fontSize: 13 }}>{label}</div>
      <div style={{ fontSize: 24, fontWeight: 700, color }}>{value == null ? '—' : `₹${value.toLocaleString('en-IN')}`}</div>
    </Col>
  );

  return (
    <Card hoverable title="💰 Payment collections — this month" style={{ borderRadius: 12, marginBottom: 16 }} styles={{ body: { padding: '12px 16px' } }}
      extra={<span style={{ color: '#1d4ed8' }}>View list →</span>}
      role="link" tabIndex={0} aria-label="Payment collections. Open the list" onClick={open}
      onKeyDown={(e) => { if (e.key === 'Enter') open(); }}>
      {failed ? <div style={{ color: '#b91c1c' }}>Could not load the collections.</div> : (
        <Row gutter={12}>
          {figure('Collected', report?.achieved, '#059669')}
          {figure('Still to collect', report?.pending, '#b45309')}
        </Row>
      )}
    </Card>
  );
}
