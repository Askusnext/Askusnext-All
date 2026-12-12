import { useEffect, useState } from 'react';
import { Button, Input, List, Modal, message } from 'antd';
import { chatApi, type Person } from '../api/chat';
import { useChat } from './ChatProvider';

/** Pick a colleague to ring into the running call. */
export default function AddToCall({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { call, online, invite } = useChat();
  const [people, setPeople] = useState<Person[]>([]);
  const [term, setTerm] = useState('');

  useEffect(() => {
    if (!open) return;
    setTerm('');
    chatApi.people().then(setPeople).catch(() => message.error('Could not load the staff list.'));
  }, [open]);

  const here = new Set(call.participants.map((p) => p.userId));
  const shown = people
    .filter((p) => !here.has(p.id) && p.name.toLowerCase().includes(term.trim().toLowerCase()))
    // Those who can be reached come first.
    .sort((a, b) => Number(online.has(b.id)) - Number(online.has(a.id)) || a.name.localeCompare(b.name));

  return (
    <Modal open={open} title="Add to call" onCancel={onClose} footer={null} zIndex={3000} destroyOnClose>
      <Input.Search placeholder="Search people" allowClear value={term} onChange={(e) => setTerm(e.target.value)} />
      <List
        style={{ maxHeight: 320, overflowY: 'auto', marginTop: 8 }}
        dataSource={shown}
        locale={{ emptyText: 'No one else to add' }}
        renderItem={(p) => (
          <List.Item actions={[
            <Button key="add" type="primary" size="small" disabled={!online.has(p.id)} onClick={() => { invite(p.id); onClose(); }}>Add</Button>,
          ]}>
            <List.Item.Meta title={p.name} description={online.has(p.id) ? 'Online' : 'Offline'} />
          </List.Item>
        )}
      />
    </Modal>
  );
}
