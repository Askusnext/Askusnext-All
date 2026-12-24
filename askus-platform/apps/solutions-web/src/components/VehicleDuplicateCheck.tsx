import { useEffect, useRef, useState } from 'react';
import { Alert, Button } from 'antd';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/mockApi';

const plain = (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, '');

/**
 * Below the Registration No. field on a new insurance work item: if that vehicle already has an open
 * work item, offers to open it instead of creating a duplicate (the server refuses the duplicate anyway).
 */
export default function VehicleDuplicateCheck({ regNo }: { regNo?: string }) {
  const navigate = useNavigate();
  const [hit, setHit] = useState<{ ticketId: string; ticketNumber: string } | null>(null);
  const key = plain(regNo ?? '');
  const latest = useRef(0);

  useEffect(() => {
    if (key.length < 4) { setHit(null); return; }
    const mine = ++latest.current;
    const t = setTimeout(() => {
      api.vehicleCheck(key).then((r) => { if (latest.current === mine) setHit(r); }, () => { if (latest.current === mine) setHit(null); });
    }, 400);
    return () => clearTimeout(t);
  }, [key]);

  if (!hit) return null;
  return (
    <Alert
      type="warning"
      showIcon
      style={{ gridColumn: '1 / -1', marginTop: -2, marginBottom: 11 }}
      message={`This vehicle already has an open work item (${hit.ticketNumber}).`}
      action={<Button size="small" onClick={() => navigate(`/tickets/${hit.ticketId}`)}>Open {hit.ticketNumber}</Button>}
    />
  );
}
