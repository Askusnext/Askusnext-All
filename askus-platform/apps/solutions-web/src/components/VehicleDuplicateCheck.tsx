import { useEffect, useRef, useState } from 'react';
import { Alert, Button } from 'antd';
import { useNavigate } from 'react-router-dom';
import dayjs from 'dayjs';
import { api } from '../api/mockApi';
import type { VehicleTicket } from '../types';
import { statusLabel } from './shared';

const plain = (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, '');

/**
 * Below the Registration No. field on a new insurance work item: if that vehicle already has one, whoever
 * created it, says so with its details. One from the last nine months is opened instead of creating another
 * (the server refuses the duplicate anyway); an older one is passed to the form, which fills itself in. The
 * server decides what this person may see: an Askus Partner gets no details of one they did not create.
 * A check that could not be made says so: silence would read as "no work item".
 */
export default function VehicleDuplicateCheck({ regNo, onFound }: { regNo?: string; onFound?: (hit: VehicleTicket | null) => void }) {
  const navigate = useNavigate();
  const [hit, setHit] = useState<VehicleTicket | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const key = plain(regNo ?? '');
  const latest = useRef(0);
  const tell = useRef(onFound);
  tell.current = onFound;

  useEffect(() => {
    const mine = ++latest.current;
    const found = (r: VehicleTicket | null) => { if (latest.current === mine) { setHit(r); tell.current?.(r); } };
    setFailed(false);
    found(null);
    if (key.length < 4) return;
    const t = setTimeout(() => {
      api.vehicleCheck(key).then(found, () => { if (latest.current === mine) setFailed(true); });
    }, 400);
    return () => clearTimeout(t);
  }, [key, attempt]);

  if (failed) {
    return (
      <Alert type="error" showIcon style={{ gridColumn: '1 / -1', marginTop: -2, marginBottom: 11 }}
        message="Could not check whether this vehicle already has a work item."
        action={<Button size="small" onClick={() => setAttempt((n) => n + 1)}>Check again</Button>} />
    );
  }
  if (!hit) return null;
  const details = [
    ['Customer', hit.customerName], ['Vehicle', hit.vehicleName], ['Status', hit.status && statusLabel(hit.status, 'Insurance')],
    ['Created by', hit.createdByName], ['Assigned to', hit.assignedToName], ['Created on', hit.createdAt && dayjs(hit.createdAt).format('DD/MM/YYYY')],
  ].filter(([, v]) => v);
  return (
    <Alert
      type={hit.recent ? 'success' : 'info'}
      showIcon
      style={{ gridColumn: '1 / -1', marginTop: -2, marginBottom: 11 }}
      message={!hit.ticketNumber ? 'This vehicle already has a work item. Please contact the Askus team.'
        : hit.recent ? `This vehicle already has a work item from the last 9 months (${hit.ticketNumber}). Open it to see the complete details.`
        : `Details filled in from the earlier work item (${hit.ticketNumber}), which is over 9 months old. Check them, then create the new one.`}
      description={details.length ? (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '2px 18px' }}>
          {details.map(([k, v]) => <span key={k}>{k}: <b>{v}</b></span>)}
        </div>
      ) : undefined}
      action={hit.ticketId && hit.canOpen ? <Button size="small" type={hit.recent ? 'primary' : 'default'} onClick={() => navigate(`/tickets/${hit.ticketId}`)}>Open {hit.ticketNumber}</Button> : undefined}
    />
  );
}
