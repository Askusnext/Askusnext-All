import { useState } from 'react';
import { Checkbox, message } from 'antd';
import { api } from '../api/mockApi';
import type { Ticket } from '../types';

export default function PaymentCollected({ ticket, onSaved }: { ticket: Pick<Ticket, 'id' | 'status' | 'payment'>; onSaved: () => void }) {
  const [saving, setSaving] = useState(false);

  const save = async (collected: boolean) => {
    setSaving(true);
    try {
      await api.updatePayment(ticket.id, { collected });
      message.success(collected ? 'Payment collection confirmed' : 'Payment collection confirmation removed');
      onSaved();
    } catch (e) {
      message.error(e instanceof Error ? e.message : 'Could not save payment collection confirmation');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ marginBottom: 14 }}>
      <Checkbox checked={ticket.payment?.collected === true} disabled={saving || ticket.status === 'Closed'}
        onChange={(e) => void save(e.target.checked)}>
        Payment collected
      </Checkbox>
      <div style={{ color: '#64748b', marginTop: 4 }}>
        Confirm manually after collecting payment. Required before an Admin or Super Admin can close this work item.
      </div>
    </div>
  );
}
