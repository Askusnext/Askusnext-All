import { useState } from 'react';
import { Button, Popconfirm, message, type ButtonProps } from 'antd';
import { DeleteOutlined } from '@ant-design/icons';
import { STAFF_KEYS, authFetch } from '../api/session';
import { isAdminRole } from '../access';
import { useAppSelector } from '../store';

interface Props extends Omit<ButtonProps, 'onClick'> {
  id: string;
  number: string;
  onDeleted: () => void;
}

/** Permanent delete, for an Admin or Super Admin only (the API enforces the same rule). */
export default function DeleteWorkItemButton({ id, number, onDeleted, children, ...props }: Props) {
  const allowed = isAdminRole(useAppSelector((s) => s.auth.user?.role));
  const [busy, setBusy] = useState(false);
  if (!allowed) return null;

  const remove = async () => {
    setBusy(true);
    try {
      await authFetch(STAFF_KEYS, `/tickets/${id}`, { method: 'DELETE' });
      message.success(`${number} deleted`);
      onDeleted();
    } catch (err) {
      message.error(err instanceof Error ? err.message : 'Could not delete the work item');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Popconfirm
      title={`Delete ${number} permanently?`}
      description="The work item, its history, comments and files are removed from the database. This cannot be undone."
      okText="Delete permanently"
      okButtonProps={{ danger: true }}
      onConfirm={remove}
    >
      <Button danger icon={<DeleteOutlined />} loading={busy} aria-label={`Delete ${number}`} {...props}>{children}</Button>
    </Popconfirm>
  );
}
