import { useState } from 'react';
import { Button, message } from 'antd';
import { FilePdfOutlined, SaveOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import PremiumIntimationDoc from './PremiumIntimationDoc';
import { api } from '../api/mockApi';
import { openWorkItemFile } from '../api/workItemFiles';
import SendToCustomer from './SendToCustomer';
import { DEFAULT_PREMIUM_INTIMATION } from '../lib/premiumIntimation';
import type { PremiumIntimationInput, PremiumIntimationLine, Ticket } from '../types';

/**
 * Only what the server accepts. A saved Premium Intimation also carries the totals worked out from it (odTotal,
 * netPremium, ...); sending those back is refused, which made every save after the first one fail. Rows left
 * completely empty are dropped, and a row with an amount but no name is called "Other".
 */
function toInput(d: PremiumIntimationInput): PremiumIntimationInput {
  const rows = (rs: PremiumIntimationLine[]) => rs
    .filter((r) => r.label.trim() || Number(r.amount))
    .map((r) => ({ label: r.label.trim() || 'Other', amount: Number(r.amount) || 0 }));
  return {
    zone: d.zone, capacitySpecs: d.capacitySpecs, quoteRefNo: d.quoteRefNo, asOnDate: d.asOnDate,
    planYears: d.planYears, vehicleAgeYears: d.vehicleAgeYears, intermediary: d.intermediary,
    odRows: rows(d.odRows), tpRows: rows(d.tpRows), gstPercent: d.gstPercent,
  };
}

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
  const [loading, setLoading] = useState(false);

  const handleSave = async () => {
    setLoading(true);
    try {
      const r = await api.savePremiumIntimation(ticket.id, toInput(data));
      message.success('Premium Intimation saved: customer PDF generated');
      setCustomerDocId(r.customerDocumentId ?? null);
      onSaved();
    } catch (e) {
      // Say what the server objected to, not just that it failed.
      message.error(`Could not save the Premium Intimation: ${e instanceof Error ? e.message : 'unknown error'}`, 8);
    } finally {
      setLoading(false);
    }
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
