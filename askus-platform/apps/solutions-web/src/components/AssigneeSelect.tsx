import { useEffect, useState } from 'react';
import { Select, message, type SelectProps } from 'antd';
import { activityApi, type StaffMember } from '../api/activity';
import { roleLabel } from '../access';

/** Pick the Employee or Admin a work item belongs to (never a partner or the Super Admin). The value is their user id. */
export default function AssigneeSelect(props: SelectProps) {
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let live = true;
    activityApi.staff()
      .then((rows) => { if (live) setStaff(rows.filter((r) => r.role === 'Employee' || r.role === 'Admin')); })
      .catch(() => { if (live) message.error('Could not load the staff list'); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, []);

  return (
    <Select showSearch allowClear optionFilterProp="label" loading={loading} placeholder="Select a staff member"
      options={staff.map((s) => ({ value: s.id, label: `${s.name} (${roleLabel(s.role)})` }))} {...props} />
  );
}
