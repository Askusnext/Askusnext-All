import { useEffect, useMemo, useState } from 'react';
import { Checkbox, Empty, Input, Modal, Segmented, Spin, message as toast } from 'antd';
import { chatApi, type Conversation, type Person } from '../api/chat';
import { initials } from './utils';

const errText = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong');

/** Pick one person to chat with, or several to start a group. */
export default function NewChatModal({ open, initialKind, online, onClose, onCreated }: {
  open: boolean; initialKind: 'direct' | 'group'; online: Set<string>; onClose: () => void; onCreated: (c: Conversation) => void;
}) {
  const [kind, setKind] = useState<'direct' | 'group'>(initialKind);
  const [people, setPeople] = useState<Person[] | null>(null);
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setKind(initialKind); setQ(''); setPicked([]); setTitle('');
    chatApi.people().then(setPeople).catch((e) => { toast.error(errText(e)); setPeople([]); });
  }, [open, initialKind]);

  const shown = useMemo(() => (people ?? []).filter((p) => p.name.toLowerCase().includes(q.trim().toLowerCase())), [people, q]);

  const startDirect = async (p: Person) => {
    setBusy(true);
    try { onCreated(await chatApi.openDirect(p.id)); } catch (e) { toast.error(errText(e)); } finally { setBusy(false); }
  };
  const createGroup = async () => {
    if (!title.trim()) return toast.warning('Give the group a name');
    if (!picked.length) return toast.warning('Pick at least one person');
    setBusy(true);
    try { onCreated(await chatApi.createGroup(title.trim(), picked)); } catch (e) { toast.error(errText(e)); } finally { setBusy(false); }
  };

  return (
    <Modal open={open} onCancel={onClose} title="Start a chat" destroyOnClose centered width={480}
      okText={kind === 'group' ? 'Create group' : undefined} onOk={kind === 'group' ? createGroup : undefined}
      footer={kind === 'group' ? undefined : null} confirmLoading={busy}>
      <Segmented block value={kind} onChange={(v) => setKind(v as 'direct' | 'group')} options={[{ label: 'One to one', value: 'direct' }, { label: 'Group', value: 'group' }]} style={{ marginBottom: 12 }} />
      {kind === 'group' && <Input placeholder="Group name" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} style={{ marginBottom: 8 }} aria-label="Group name" />}
      <Input.Search placeholder="Search people" allowClear value={q} onChange={(e) => setQ(e.target.value)} style={{ marginBottom: 8 }} aria-label="Search people" />
      <div className="chat-people" role="list">
        {people === null ? <Spin style={{ display: 'block', margin: 24 }} /> : shown.length === 0 ? <Empty description="No one found" image={Empty.PRESENTED_IMAGE_SIMPLE} /> : shown.map((p) => (
          <div key={p.id} role="listitem" className="chat-person">
            {kind === 'group'
              ? <Checkbox checked={picked.includes(p.id)} onChange={(e) => setPicked((l) => (e.target.checked ? [...l, p.id] : l.filter((x) => x !== p.id)))}><PersonLine p={p} online={online.has(p.id)} /></Checkbox>
              : <button type="button" onClick={() => void startDirect(p)} disabled={busy}><PersonLine p={p} online={online.has(p.id)} /></button>}
          </div>
        ))}
      </div>
      {kind === 'group' && picked.length > 0 && <div className="chat-picked">{picked.length} selected</div>}
    </Modal>
  );
}

export function PersonLine({ p, online }: { p: Person; online?: boolean }) {
  return (
    <span className="chat-person-line">
      <span className="chat-avatar sm" aria-hidden>{initials(p.name)}{online && <i className="chat-dot" />}</span>
      <span><strong>{p.name}</strong><em>{p.role === 'SuperAdmin' ? 'Super Admin' : p.role}</em></span>
    </span>
  );
}
