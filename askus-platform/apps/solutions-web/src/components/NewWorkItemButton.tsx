import type { ReactNode } from 'react';
import { Button, Dropdown, type ButtonProps } from 'antd';
import { DownOutlined, PlusOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';

// CC Bill Payment and CC Swipe are merged into one "Credit Card" entry here; which of the two it is
// gets chosen inside the form itself (they can also still be created from their own tab on Work Items).
const MENU_ITEMS = [
  { key: 'Insurance', label: 'Insurance' },
  { key: 'CreditCard', label: 'Credit Card' },
  { key: 'Loans', label: 'Loans' },
  { key: 'DailyActivity', label: 'Daily Activity' },
  { key: 'General', label: 'General' },
  // Both are support work on a policy we arranged; the form links them to the vehicle's insurance work item.
  { key: 'Support&about=Endorsement', label: 'Endorsement' },
  { key: 'Support&about=Claim', label: 'Claim' },
  { key: 'Support', label: 'Support' },
];

/** One "create" entry per kind of work item; each opens its own form. */
export default function NewWorkItemButton({ label = 'New work item', ...props }: { label?: ReactNode } & ButtonProps) {
  const navigate = useNavigate();
  return (
    <Dropdown
      trigger={['click']}
      menu={{ items: MENU_ITEMS, onClick: ({ key }) => navigate(`/tickets/new?type=${key}`) }}
    >
      <Button type="primary" icon={<PlusOutlined />} {...props}>{label} <DownOutlined /></Button>
    </Dropdown>
  );
}
