import { Fragment, useEffect, useState } from 'react';
import { Input, Spin } from 'antd';
import { CloseOutlined, FileOutlined, SearchOutlined } from '@ant-design/icons';
import { chatApi, type ChatMessage } from '../api/chat';
import { stampLabel } from './utils';

/** Bold the words that were searched for. */
function Marked({ text, term }: { text: string; term: string }) {
  const t = term.trim();
  if (!t) return <>{text}</>;
  const parts = text.split(new RegExp(`(${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi'));
  return <>{parts.map((p, i) => (p.toLowerCase() === t.toLowerCase() ? <mark key={i}>{p}</mark> : <Fragment key={i}>{p}</Fragment>))}</>;
}

/** Search inside one conversation (the pane on the right). Picking a result jumps to that message. */
export default function ThreadSearch({ conversationId, onPick, onClose }: { conversationId: string; onPick: (m: ChatMessage) => void; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<ChatMessage[] | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) { setResults(null); return undefined; }
    let live = true;
    setBusy(true);
    const t = setTimeout(() => {
      chatApi.search(conversationId, term)
        .then((r) => { if (live) setResults(r.messages); })
        .catch(() => { if (live) setResults([]); })
        .finally(() => { if (live) setBusy(false); });
    }, 250);
    return () => { live = false; clearTimeout(t); };
  }, [q, conversationId]);

  return (
    <div className="chat-search" role="search">
      <div className="chat-search-bar">
        <Input autoFocus prefix={<SearchOutlined />} placeholder="Search in this chat" allowClear value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }} aria-label="Search in this chat" />
        <button type="button" className="chat-tool" onClick={onClose} aria-label="Close search"><CloseOutlined /></button>
      </div>
      <div className="chat-search-results">
        {busy && <div className="chat-search-note"><Spin size="small" /></div>}
        {!busy && results === null && <div className="chat-search-note">Type at least 2 letters to search messages and file names.</div>}
        {!busy && results?.length === 0 && <div className="chat-search-note">No messages found.</div>}
        {results?.map((m) => (
          <button key={m.id} type="button" className="chat-search-hit" onClick={() => onPick(m)}>
            <span className="chat-search-from"><strong>{m.senderName}</strong><em>{stampLabel(m.createdAt)}</em></span>
            <span className="chat-search-text">
              {m.attachment && <><FileOutlined /> <Marked text={m.attachment.fileName} term={q} /> </>}
              {m.body && <Marked text={m.body} term={q} />}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
