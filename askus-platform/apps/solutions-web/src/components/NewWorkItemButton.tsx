import type { ReactNode } from 'react';
import { Button, Dropdown, type ButtonProps } from 'antd';
import { DownOutlined, PlusOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { WORK_ITEM_TYPES } from './workItemTypes';

/** One "create" entry per kind of work item; each opens its own form. */
export default function NewWorkItemButton({ label = 'New work item', ...props }: { label?: ReactNode } & ButtonProps) {
  const navigate = useNavigate();
  return (
    <Dropdown
      trigger={['click']}
      menu={{ items: WORK_ITEM_TYPES.map((t) => ({ key: t.value, label: `New ${t.label} work item` })), onClick: ({ key }) => navigate(`/tickets/new?type=${key}`) }}
    >
      <Button type="primary" icon={<PlusOutlined />} {...props}>{label} <DownOutlined /></Button>
    </Dropdown>
  );
}
