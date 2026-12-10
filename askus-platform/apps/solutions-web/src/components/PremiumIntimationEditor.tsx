import { useState } from 'react';
import { Button, message } from 'antd';
import { FilePdfOutlined, SaveOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import PremiumIntimationDoc from './PremiumIntimationDoc';
import { useMutation } from '../hooks';
import { api } from '../api/mockApi';
import { openWorkItemFile } from '../api/workItemFiles';
import SendToCustomer from './SendToCustomer';
import { DEFAULT_PREMIUM_INTIMATION } from '../lib/premiumIntimation';
import type { PremiumIntimationInput, Ticket } from '../types';

/** The Insurance work item's Premium Intimation: fetches nothing on its own — everything it needs already
 *  came down with the ticket. Lets staff add/remove OD and TP rows, then saves a regenerated PDF. */
export default function PremiumIntimationEditor({ ticket, onSaved }: { ticket: Ticket; onSaved: () => void }) {
  const details = ticket.insuranceDetails;
  const initial: PremiumIntimationInput = ticket.premiumIntimation ?? {
    ...DEFAULT_PREMIUM_INTIMATION,
    vehicleAgeYears: details?.registrationDate ? dayjs().diff(dayjs(details.registrationDate), 'year') : undefined,
    planYears: details?.planDurationYears ?? 1,
  };
  const [data, setData] = useState<PremiumIntimationInput>(initial);
  const [customerDocId, setCustomerDocId] = useState<string | null>(
    ticket.documents.find((d) => d.type === 'PremiumIntimationCustomer')?.id ?? null,
  );
  const { mutate: save, loading } = useMutation(api.savePremiumIntimation);

  const handleSave = async () => {
    const r = await save(ticket.id, data);
    if (!r) { message.error('Could not save the Premium Intimation'); return; }
    message.success('Premium Intimation saved: customer PDF generated');
    setCustomerDocId(r.customerDocumentId ?? null);
    onSaved();
  };

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 8, marginBottom: 16 }}>
        <span style={{ fontSize: 12, color: '#64748b', marginRight: 'auto' }}>
          The OD/TP line items are for working out the totals; the customer's PDF shows only the totals.
        </span>
        {customerDocId && (
          <Button icon={<FilePdfOutlined />} onClick={() => openWorkItemFile(ticket.id, customerDocId)}>
            View customer PDF
          </Button>
        )}
        <SendToCustomer ticket={ticket} docId={customerDocId} label="Send Premium Intimation"
          subject={`Premium Intimation for ${ticket.vehicleRegNo || ticket.ticketNumber}`}
          text={(url, till) => [
            `Dear ${ticket.customerName || 'Customer'},`,
            `Your motor insurance Premium Intimation for ${ticket.vehicleRegNo || 'your vehicle'} is ready.`,
            ticket.premiumIntimation ? `Total premium payable (incl. GST): ₹${Math.round(ticket.premiumIntimation.totalPayable).toLocaleString('en-IN')}` : '',
            '',
            `View the PDF (valid till ${till}): ${url}`,
            '',
            '- Askus Next Global Solutions',
          ].filter((l, i, a) => l || a[i - 1]).join('\n')} />
        <Button type="primary" icon={<SaveOutlined />} loading={loading} onClick={handleSave}>
          Save &amp; generate PDF
        </Button>
      </div>
      <PremiumIntimationDoc
        insuredName={ticket.customerName}
        vehicleRegNo={ticket.vehicleRegNo}
        policyTypeLabel={details?.newCoverType || ticket.policy.policyType}
        totalIdv={details?.newIdv ?? ticket.policy.idv}
        fuelType={details?.fuelType}
        data={data}
        onChange={setData}
      />
    </div>
  );
}
