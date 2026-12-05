import type { ReactNode } from 'react';
import { Button, Dropdown, type ButtonProps } from 'antd';
import { DownOutlined, PlusOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { WORK_ITEM_TYPES } from './workItemTypes';

// CC Bill Payment and CC Swipe are created from their own tab on the Work Items page instead, not from this menu.
const MENU_TYPES = WORK_ITEM_TYPES.filter((t) => t.value !== 'CCBillPayment' && t.value !== 'CCSwipe');

/** One "create" entry per kind of work item; each opens its own form. */
export default function NewWorkItemButton({ label = 'New work item', ...props }: { label?: ReactNode } & ButtonProps) {
  const navigate = useNavigate();
  return (
    <Dropdown
      trigger={['click']}
      menu={{ items: MENU_TYPES.map((t) => ({ key: t.value, label: `${t.label} work item` })), onClick: ({ key }) => navigate(`/tickets/new?type=${key}`) }}
    >
      <Button type="primary" icon={<PlusOutlined />} {...props}>{label} <DownOutlined /></Button>
    </Dropdown>
  );
}
