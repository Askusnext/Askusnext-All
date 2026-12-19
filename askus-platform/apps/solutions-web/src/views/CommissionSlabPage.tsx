import { Typography } from 'antd';
import { SlabTable } from '../components/AskusCommissionSlab';

/** What Askus keeps out of each commission, for every 50 rupees. Super Admin only (the route and the menu both check). */
export default function CommissionSlabPage() {
  return (
    <div style={{ padding: 24 }}>
      <Typography.Title level={3} style={{ marginTop: 0 }}>Commission Slab Rate</Typography.Title>
      <p style={{ color: '#475569', maxWidth: 620 }}>
        The total commission is what is left after TDS. Askus keeps the amount shown and the rest goes to the customer as a discount.
      </p>
      <div style={{ display: 'flex' }}><SlabTable /></div>
    </div>
  );
}
