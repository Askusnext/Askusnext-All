import { useEffect, useState } from 'react';
import { Select, message, type SelectProps } from 'antd';
import { activityApi, type StaffMember } from '../api/activity';

/** Pick the Askus Partner who referred the customer: only partner accounts already registered in the portal are listed. */
export default function PartnerSelect(props: SelectProps) {
  const [partners, setPartners] = useState<StaffMember[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let live = true;
    activityApi.staff()
      .then((rows) => { if (live) setPartners(rows.filter((s) => s.role === 'Agent')); })
      .catch(() => { if (live) message.error('Could not load the partner list'); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, []);

  return (
    <Select showSearch optionFilterProp="label" loading={loading} placeholder="Select the referring partner"
      options={partners.map((p) => ({ value: p.id, label: p.name }))}
      {...props} />
  );
}
