import { useState } from 'react';
import { Button, message } from 'antd';
import { FilePdfOutlined, SaveOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import PremiumIntimationDoc from './PremiumIntimationDoc';
import { useMutation } from '../hooks';
import { api } from '../api/mockApi';
import { openWorkItemFile } from '../api/workItemFiles';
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
  const [savedDocId, setSavedDocId] = useState<string | null>(
    ticket.documents.find((d) => d.type === 'PremiumIntimation')?.id ?? null,
  );
  const { mutate: save, loading } = useMutation(api.savePremiumIntimation);

  const handleSave = async () => {
    const r = await save(ticket.id, data);
    if (!r) { message.error('Could not save the Premium Intimation'); return; }
    message.success('Premium Intimation saved as PDF');
    setSavedDocId(r.documentId);
    onSaved();
  };

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginBottom: 16 }}>
        {savedDocId && (
          <Button icon={<FilePdfOutlined />} onClick={() => openWorkItemFile(ticket.id, savedDocId)}>
            View saved PDF
          </Button>
        )}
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
