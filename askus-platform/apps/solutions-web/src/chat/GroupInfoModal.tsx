import { useEffect, useState } from 'react';
import { Button, Input, Modal, Popconfirm, Select, message as toast } from 'antd';
import { chatApi, type Conversation, type Person } from '../api/chat';
import { isAdminRole } from '../access';
import { useAppSelector } from '../store';
import { PersonLine } from './NewChatModal';

const errText = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong');

export default function GroupInfoModal({ conversation, open, online, meId, onClose, onChanged, onLeft }: {
  conversation: Conversation; open: boolean; online: Set<string>; meId: string | null; onClose: () => void; onChanged: (c: Conversation) => void; onLeft: () => void;
}) {
  const role = useAppSelector((s) => s.auth.user?.role);
  const manager = isAdminRole(role) || conversation.createdById === meId;
  const [title, setTitle] = useState(conversation.title ?? '');
  const [everyone, setEveryone] = useState<Person[]>([]);
  const [adding, setAdding] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTitle(conversation.title ?? ''); setAdding([]);
    chatApi.people().then(setEveryone).catch(() => setEveryone([]));
  }, [open, conversation.id, conversation.title]);

  /** Runs one change; resolves true when it went through (errors are shown, not thrown). */
  const run = async (fn: () => Promise<Conversation | { ok: boolean }>, after?: (r: Conversation) => void): Promise<boolean> => {
    setBusy(true);
    try { const r = await fn(); if (after && 'members' in r) after(r); return true; } catch (e) { toast.error(errText(e)); return false; } finally { setBusy(false); }
  };
  const refreshMe = () => chatApi.conversations().then((l) => { const c = l.find((x) => x.id === conversation.id); if (c) onChanged(c); });
  const inGroup = new Set(conversation.members.map((m) => m.id));

  return (
    <Modal open={open} onCancel={onClose} footer={null} title="Group" centered width={480} destroyOnClose>
      {manager && (
        <div className="chat-rename">
          <Input value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} aria-label="Group name" />
          <Button disabled={!title.trim() || title.trim() === conversation.title} loading={busy} onClick={() => void run(() => chatApi.rename(conversation.id, title.trim()), onChanged)}>Rename</Button>
        </div>
      )}
      <h4 className="chat-subhead">{conversation.members.length} people</h4>
      <div className="chat-people">
        {conversation.members.map((p) => (
          <div key={p.id} className="chat-person is-row">
            <PersonLine p={p} online={online.has(p.id)} />
            {p.id === conversation.createdById && <span className="chat-owner">Owner</span>}
            {p.id !== meId && manager && (
              <Popconfirm title={`Remove ${p.name}?`} okText="Remove" okButtonProps={{ danger: true }} onConfirm={() => void run(() => chatApi.removeMember(conversation.id, p.id)).then((ok) => { if (ok) void refreshMe(); })}>
                <Button size="small" danger type="text">Remove</Button>
              </Popconfirm>
            )}
          </div>
        ))}
      </div>
      <h4 className="chat-subhead">Add people</h4>
      <div className="chat-rename">
        <Select mode="multiple" style={{ flex: 1 }} placeholder="Search and select" value={adding} onChange={setAdding} optionFilterProp="label" aria-label="Add people"
          options={everyone.filter((p) => !inGroup.has(p.id)).map((p) => ({ value: p.id, label: p.name }))} />
        <Button type="primary" disabled={!adding.length} loading={busy} onClick={() => void run(() => chatApi.addMembers(conversation.id, adding), (c) => { onChanged(c); setAdding([]); })}>Add</Button>
      </div>
      <div style={{ marginTop: 20, textAlign: 'right' }}>
        <Popconfirm title="Leave this group?" okText="Leave" okButtonProps={{ danger: true }} onConfirm={() => void run(() => chatApi.removeMember(conversation.id, meId ?? '')).then((ok) => { if (ok) onLeft(); })}>
          <Button danger>Leave group</Button>
        </Popconfirm>
      </div>
    </Modal>
  );
}
