import type { ReactNode } from 'react';
import { Button, Dropdown, type ButtonProps } from 'antd';
import { DownOutlined, PlusOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { useAppSelector } from '../store';

// CC Bill Payment and CC Swipe are merged into one "Credit Card" entry here; which of the two it is
// gets chosen inside the form itself (they can also still be created from their own tab on Work Items).
const MENU_ITEMS = [
  { key: 'Insurance', label: 'Insurance' },
  { key: 'CreditCard', label: 'Credit Card' },
  { key: 'Loans', label: 'Loans' },
  { key: 'DailyActivity', label: 'Daily Activity' },
  { key: 'General', label: 'General' },
  // Endorsements and claims are support work too: they are chosen as the issue category inside the form.
  { key: 'Support', label: 'Support' },
];

/** An Askus Partner raises customer business only. */
const PARTNER_KEYS = ['Insurance', 'CreditCard', 'Loans'];

/** One "create" entry per kind of work item; each opens its own form. */
export default function NewWorkItemButton({ label = 'New work item', ...props }: { label?: ReactNode } & ButtonProps) {
  const navigate = useNavigate();
  const isPartner = useAppSelector((s) => s.auth.user?.role) === 'Agent';
  return (
    <Dropdown
      trigger={['click']}
      menu={{ items: isPartner ? MENU_ITEMS.filter((i) => PARTNER_KEYS.includes(i.key)) : MENU_ITEMS, onClick: ({ key }) => navigate(`/tickets/new?type=${key}`) }}
    >
      <Button type="primary" icon={<PlusOutlined />} {...props}>{label} <DownOutlined /></Button>
    </Dropdown>
  );
}
