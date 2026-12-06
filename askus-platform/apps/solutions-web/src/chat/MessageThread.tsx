import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Spin, message as toast } from 'antd';
import { chatApi, type ChatMessage, type Conversation } from '../api/chat';
import { isAdminRole } from '../access';
import { useAppSelector } from '../store';
import MessageBubble from './MessageBubble';
import { useChat } from './ChatProvider';
import { dayLabel } from './utils';

const errText = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong');

export interface ThreadHandle { append: (m: ChatMessage) => void }

/** The messages of one conversation: loads the latest, pages older ones in on scroll up, and follows live updates. */
export default function MessageThread({ conversation, registerAppend }: { conversation: Conversation; registerAppend: (fn: (m: ChatMessage) => void) => void }) {
  const { socket, meId } = useChat();
  const role = useAppSelector((s) => s.auth.user?.role);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const box = useRef<HTMLDivElement>(null);
  const stick = useRef(true); // keep the view at the bottom while the person has not scrolled up
  const restore = useRef<number | null>(null);
  const id = conversation.id;

  const append = useCallback((m: ChatMessage) => {
    setMessages((list) => (list.some((x) => x.id === m.id) ? list : [...list, m]));
  }, []);
  useEffect(() => { registerAppend(append); }, [append, registerAppend]);

  useEffect(() => {
    let live = true;
    setMessages([]); setHasMore(false); setLoading(true); stick.current = true;
    chatApi.history(id).then((r) => { if (live) { setMessages(r.messages); setHasMore(r.hasMore); } })
      .catch((e) => toast.error(errText(e))).finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [id]);

  useEffect(() => {
    if (!socket) return undefined;
    const offs = [
      socket.on('message:new', (m) => { if (m.message?.conversationId === id) append(m.message as ChatMessage); }),
      socket.on('message:deleted', (m) => {
        if (m.conversationId === id) setMessages((l) => l.map((x) => (x.id === m.messageId ? { ...x, deleted: true, body: null, attachment: null } : x)));
      }),
      // After a reconnect anything sent meanwhile is fetched again.
      socket.on('ready', () => { void chatApi.history(id).then((r) => setMessages((l) => {
        const have = new Set(l.map((x) => x.id));
        const fresh = r.messages.filter((x) => !have.has(x.id));
        return fresh.length ? [...l, ...fresh].sort((a, b) => a.createdAt.localeCompare(b.createdAt)) : l;
      })).catch(() => undefined); }),
    ];
    return () => offs.forEach((o) => o());
  }, [socket, id, append]);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    if (restore.current !== null) { el.scrollTop = el.scrollHeight - restore.current; restore.current = null; return; }
    if (stick.current) el.scrollTop = el.scrollHeight;
  }, [messages, loading]);

  const loadOlder = async () => {
    if (loading || !hasMore || !messages.length) return;
    const el = box.current;
    setLoading(true);
    try {
      const r = await chatApi.history(id, messages[0].createdAt);
      if (el) restore.current = el.scrollHeight;
      setMessages((l) => [...r.messages, ...l]);
      setHasMore(r.hasMore);
    } catch (e) { toast.error(errText(e)); } finally { setLoading(false); }
  };

  const onScroll = () => {
    const el = box.current;
    if (!el) return;
    stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    if (el.scrollTop < 60) void loadOlder();
  };

  const remove = async (m: ChatMessage) => {
    try { await chatApi.deleteMessage(m.id); setMessages((l) => l.map((x) => (x.id === m.id ? { ...x, deleted: true, body: null, attachment: null } : x))); }
    catch (e) { toast.error(errText(e)); }
  };

  return (
    <div className="chat-messages" ref={box} onScroll={onScroll}>
      {loading && <div className="chat-loading"><Spin size="small" /></div>}
      {!loading && !hasMore && messages.length === 0 && <div className="chat-empty">No messages yet. Say hello 👋</div>}
      {messages.map((m, i) => {
        const prev = messages[i - 1];
        const newDay = !prev || new Date(prev.createdAt).toDateString() !== new Date(m.createdAt).toDateString();
        const gapMs = prev ? new Date(m.createdAt).getTime() - new Date(prev.createdAt).getTime() : Infinity;
        const showHeader = newDay || prev.senderId !== m.senderId || (prev.kind !== 'text' && prev.kind !== 'file') || gapMs > 5 * 60_000;
        return (
          <div key={m.id}>
            {newDay && <div className="chat-day"><span>{dayLabel(m.createdAt)}</span></div>}
            <MessageBubble m={m} meId={meId} showHeader={showHeader}
              canDelete={m.kind !== 'system' && m.kind !== 'call' && !m.deleted && (m.senderId === meId || isAdminRole(role))} onDelete={remove} />
          </div>
        );
      })}
    </div>
  );
}
