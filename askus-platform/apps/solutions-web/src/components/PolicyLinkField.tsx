import { useEffect, useRef, useState } from 'react';
import { Alert, Form, Input, Radio } from 'antd';
import { api } from '../api/mockApi';
import type { PolicySummary } from '../types';
import { PolicyCard } from './PolicyLinks';

const plain = (v?: string) => (v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

/**
 * On a support work item: the vehicle number finds the insurance work item by itself and links to it. When the vehicle
 * has several (one a year), the policy in force is chosen and another can be picked.
 */
export default function PolicyLinkField({ required, inputStyle }: { required: boolean; inputStyle?: React.CSSProperties }) {
  const form = Form.useFormInstance();
  const regNo = Form.useWatch('vehicleRegNo', form) as string | undefined;
  const linked = Form.useWatch('linkedTicketId', { form, preserve: true }) as string | undefined;
  // The answer, together with the number it is for: an answer to an earlier number is never shown.
  const [found, setFound] = useState<{ key: string; list: PolicySummary[] } | null>(null);
  const key = plain(regNo);
  const latest = useRef(0);

  useEffect(() => {
    const mine = ++latest.current;
    if (key.length < 4) return undefined;
    const t = setTimeout(() => {
      api.policyLookup(key).then((list) => {
        if (latest.current !== mine) return;
        setFound({ key, list });
        if (!list.some((p) => p.ticketId === form.getFieldValue('linkedTicketId'))) form.setFieldValue('linkedTicketId', list[0]?.ticketId);
      }, () => { if (latest.current === mine) setFound(null); }); // the server links it on save all the same
    }, 400);
    return () => clearTimeout(t);
  }, [key, form]);

  const list = found?.key === key ? found.list : null;
  const chosen = list?.find((p) => p.ticketId === linked);
  return (
    <div style={{ gridColumn: '1 / -1', marginBottom: 11 }}>
      <Form.Item name="vehicleRegNo" label="Vehicle No." rules={[{ required, message: 'Enter the vehicle number' }]} style={{ marginBottom: 8, maxWidth: 360 }}>
        <Input placeholder="TN40AE6775" maxLength={20} style={inputStyle} onChange={() => form.setFieldValue('linkedTicketId', undefined)} />
      </Form.Item>
      <Form.Item name="linkedTicketId" hidden><Input /></Form.Item>
      {list?.length === 0 && (
        <Alert type={required ? 'error' : 'info'} showIcon
          message="No insurance work item found for this vehicle."
          description={required ? 'Check the number, or create its insurance work item first.' : undefined} />
      )}
      {list && list.length > 1 && (
        <Radio.Group value={linked} onChange={(e) => form.setFieldValue('linkedTicketId', e.target.value)} aria-label="Which policy is this about?" style={{ display: 'grid', gap: 8 }}>
          {list.map((p) => <Radio key={p.ticketId} value={p.ticketId} className="pol-radio"><PolicyCard policy={p} chosen={p.ticketId === linked} /></Radio>)}
        </Radio.Group>
      )}
      {list?.length === 1 && chosen && <PolicyCard policy={chosen} chosen />}
      {chosen?.state === 'pending' && (
        <Alert style={{ marginTop: 8 }} type="warning" showIcon message={`No policy has been issued on ${chosen.ticketNumber} yet.`} />
      )}
    </div>
  );
}
