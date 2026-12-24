import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Alert, Badge, Button, Empty, Input, Tooltip } from 'antd';
import { ArrowLeftOutlined, EditOutlined, PhoneOutlined, SearchOutlined, TeamOutlined, UsergroupAddOutlined, VideoCameraOutlined } from '@ant-design/icons';
import { chatApi, type ChatMessage, type Conversation, type Person } from '../api/chat';
import { roleLabel } from '../access';
import { useChat } from '../chat/ChatProvider';
import { GroupAvatar, PersonAvatar } from '../chat/Avatar';
import Composer from '../chat/Composer';
import GroupInfoModal from '../chat/GroupInfoModal';
import MessageThread from '../chat/MessageThread';
import NewChatModal from '../chat/NewChatModal';
import ThreadSearch from '../chat/ThreadSearch';
import SharedFiles from '../chat/SharedFiles';
import { conversationName, listStamp, otherPerson, previewOf } from '../chat/utils';

function Avatar({ c, meId, online, size = 40 }: { c: Conversation; meId: string | null; online: Set<string>; size?: number }) {
  if (c.kind === 'group') return <GroupAvatar size={size} />;
  const other = otherPerson(c, meId);
  return <PersonAvatar name={conversationName(c, meId)} size={size} online={Boolean(other && online.has(other.id))} />;
}

type Filter = 'all' | 'unread' | 'chats' | 'groups' | 'people';
const QUICK_REPLIES = ['Sure', 'Ok, sure', 'Call me'];

export default function ChatPage() {
  const { conversationId } = useParams();
  const navigate = useNavigate();
  const chat = useChat();
  const { conversations, loaded, meId, online, typing, call, status, setActiveConversation, markRead, startCall, upsertConversation } = chat;
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [tab, setTab] = useState<'chat' | 'shared'>('chat');
  const [people, setPeople] = useState<Person[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [newOpen, setNewOpen] = useState<null | 'direct' | 'group'>(null);
  const [infoOpen, setInfoOpen] = useState(false);
  const [dropped, setDropped] = useState<{ n: number; files: File[] } | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const appendRef = useRef<(m: ChatMessage) => void>(() => undefined);

  const active = useMemo(() => conversations.find((c) => c.id === conversationId) ?? null, [conversations, conversationId]);
  const activeId = active?.id ?? null;
  const unreadHere = active?.unread ?? 0;

  // What is open is read, now and whenever the window comes back into focus.
  useEffect(() => {
    setActiveConversation(activeId);
    if (activeId && unreadHere > 0 && !document.hidden) markRead(activeId);
    return () => setActiveConversation(null);
  }, [activeId, unreadHere, setActiveConversation, markRead]);
  useEffect(() => {
    const onFocus = () => { if (activeId && !document.hidden) markRead(activeId); };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => { window.removeEventListener('focus', onFocus); document.removeEventListener('visibilitychange', onFocus); };
  }, [activeId, markRead]);

  // Every active employee, so anyone can be found and messaged from the list (not only people already chatted with).
  useEffect(() => {
    let live = true;
    chatApi.people().then((p) => { if (live) setPeople(p); }).catch(() => undefined);
    return () => { live = false; };
  }, []);
  useEffect(() => { setSearchOpen(false); setFocusId(null); }, [conversationId]);

  const registerAppend = useCallback((fn: (m: ChatMessage) => void) => { appendRef.current = fn; }, []);

  const q = search.trim().toLowerCase();
  const shown = useMemo(() => {
    const byFilter = conversations.filter((c) => (filter === 'unread' ? c.unread > 0 : filter === 'groups' ? c.kind === 'group' : filter === 'people' ? false : true));
    return q ? byFilter.filter((c) => conversationName(c, meId).toLowerCase().includes(q)) : byFilter;
  }, [conversations, filter, q, meId]);
  // People who have no one-to-one chat yet (or everybody, in the People view), narrowed by the search box.
  const contacts = useMemo(() => {
    if (filter === 'unread' || filter === 'groups' || filter === 'chats') return [];
    const chatted = new Set(conversations.filter((c) => c.kind === 'direct').flatMap((c) => c.members.map((m) => m.id)));
    return people
      .filter((p) => filter === 'people' || !chatted.has(p.id))
      .filter((p) => !q || p.name.toLowerCase().includes(q) || roleLabel(p.role).toLowerCase().includes(q))
      .sort((x, y) => x.name.localeCompare(y.name));
  }, [people, conversations, filter, q]);
  const unreadCount = conversations.filter((c) => c.unread > 0).length;

  const openPerson = async (p: Person) => {
    try {
      const c = await chatApi.openDirect(p.id);
      upsertConversation(c);
      navigate(`/chat/${c.id}`);
    } catch { /* the toast-free path: the list simply stays */ }
  };

  const open = (c: Conversation) => { upsertConversation(c); setNewOpen(null); navigate(`/chat/${c.id}`); };
  const typingNames = active ? (typing[active.id] ?? []).map((t) => t.name) : [];
  const inThisCall = call.phase !== 'idle' && call.conversationId === activeId;
  const busyElsewhere = call.phase !== 'idle' && !inThisCall;
  const other = active ? otherPerson(active, meId) : undefined;
  // Teams-style suggested replies, offered under the last message from someone else.
  const last = active?.lastMessage;
  const suggest = last && last.kind === 'text' && !last.deleted && last.senderId !== meId && Date.now() - new Date(last.createdAt).getTime() < 86_400_000 ? QUICK_REPLIES : [];
  useEffect(() => { setTab('chat'); }, [activeId]);

  return (
    <div className={`chat-page${conversationId ? ' has-thread' : ''}`}>
      <aside className="chat-list">
        <div className="chat-list-head">
          <h1>Chat</h1>
          <div className="chat-list-actions">
            <Tooltip title="New group"><Button type="text" icon={<UsergroupAddOutlined />} onClick={() => setNewOpen('group')} aria-label="New group" /></Tooltip>
            <Tooltip title="New chat"><Button type="text" icon={<EditOutlined />} onClick={() => setNewOpen('direct')} aria-label="New chat" /></Tooltip>
          </div>
        </div>
        <Input prefix={<SearchOutlined />} placeholder="Search chats" allowClear value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search chats" />
        <div className="chat-pills" role="tablist" aria-label="Filter chats">
          {([['unread', `Unread${unreadCount ? ` (${unreadCount})` : ''}`], ['chats', 'Chats'], ['groups', 'Groups'], ['people', 'People']] as [Filter, string][]).map(([k, label]) => (
            <button key={k} type="button" role="tab" aria-selected={filter === k} className={filter === k ? 'is-on' : undefined} onClick={() => setFilter(filter === k ? 'all' : k)}>{label}</button>
          ))}
        </div>
        {status !== 'ready' && loaded && <div className="chat-offline" role="status">{status === 'connecting' ? 'Connecting…' : 'Reconnecting… new messages may be delayed'}</div>}
        <div className="chat-items" role="list">
          {loaded && shown.length === 0 && contacts.length === 0 && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={search || filter !== 'all' ? 'No chats or people match' : 'No chats yet. Start one with the pencil button.'} />}
          {shown.map((c) => (
            <button key={c.id} type="button" role="listitem" className={`chat-item${c.id === conversationId ? ' is-active' : ''}${c.unread ? ' has-unread' : ''}`} onClick={() => navigate(`/chat/${c.id}`)}>
              <Avatar c={c} meId={meId} online={online} />
              <span className="chat-item-main">
                <span className="chat-item-top"><strong>{conversationName(c, meId)}</strong><em>{listStamp(c.lastMessageAt)}</em></span>
                <span className="chat-item-bottom">
                  <span className="chat-item-preview">
                    {c.activeCall && <VideoCameraOutlined className="chat-live" aria-label="Call in progress" />}
                    {(typing[c.id]?.length ?? 0) > 0 ? <i>typing…</i> : previewOf(c.lastMessage, meId)}
                  </span>
                  {c.unread > 0 && <Badge count={c.unread} overflowCount={99} />}
                </span>
              </span>
            </button>
          ))}
          {contacts.length > 0 && <div className="chat-section">People</div>}
          {contacts.map((p) => (
            <button key={p.id} type="button" role="listitem" className="chat-item" onClick={() => void openPerson(p)} title={`Message ${p.name}`}>
              <PersonAvatar name={p.name} size={40} online={online.has(p.id)} />
              <span className="chat-item-main">
                <span className="chat-item-top"><strong>{p.name}</strong></span>
                <span className="chat-item-bottom"><span className="chat-item-preview">{roleLabel(p.role)}</span></span>
              </span>
            </button>
          ))}
        </div>
      </aside>

      <section className="chat-thread"
        onDragOver={(e) => { if (active && e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDragOver(true); } }}
        onDragLeave={(e) => { if (e.currentTarget === e.target) setDragOver(false); }}
        onDrop={(e) => { e.preventDefault(); setDragOver(false); const files = Array.from(e.dataTransfer.files); if (active && files.length) setDropped((d) => ({ n: (d?.n ?? 0) + 1, files })); }}>
        {!active ? (
          <div className="chat-placeholder">
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={conversationId && loaded ? 'That chat was not found.' : 'Pick a chat, or start a new one. You can message, call and share files with your team here.'} />
          </div>
        ) : (
          <>
            <header className="chat-thread-head">
              <Button className="chat-back" type="text" icon={<ArrowLeftOutlined />} onClick={() => navigate('/chat')} aria-label="Back to chats" />
              <Avatar c={active} meId={meId} online={online} size={36} />
              <div className="chat-thread-title">
                <strong>{conversationName(active, meId)}</strong>
                <span>
                  {typingNames.length ? `${typingNames.join(', ')} typing…`
                    : active.kind === 'group' ? `${active.members.length} people · ${active.members.filter((m) => online.has(m.id)).length} online`
                    : other && online.has(other.id) ? 'Online' : 'Offline'}
                </span>
              </div>
              <nav className="chat-tabs" aria-label="Conversation views">
                <button type="button" className={tab === 'chat' ? 'is-on' : undefined} onClick={() => setTab('chat')}>Chat</button>
                <button type="button" className={tab === 'shared' ? 'is-on' : undefined} onClick={() => setTab('shared')}>Shared</button>
              </nav>
              <div className="chat-thread-actions">
                <Tooltip title="Search in this chat"><Button type="text" icon={<SearchOutlined />} onClick={() => setSearchOpen((o) => !o)} aria-label="Search in this chat" aria-pressed={searchOpen} /></Tooltip>
                {active.kind === 'group' && <Tooltip title="People"><Button type="text" icon={<TeamOutlined />} onClick={() => setInfoOpen(true)} aria-label="Group info" /></Tooltip>}
                <Tooltip title="Voice call"><Button type="text" icon={<PhoneOutlined />} disabled={busyElsewhere || inThisCall} onClick={() => startCall(active.id, 'audio')} aria-label="Start a voice call" /></Tooltip>
                <Tooltip title="Video call"><Button type="text" icon={<VideoCameraOutlined />} disabled={busyElsewhere || inThisCall} onClick={() => startCall(active.id, 'video')} aria-label="Start a video call" /></Tooltip>
              </div>
            </header>
            {searchOpen && <ThreadSearch conversationId={active.id} onClose={() => setSearchOpen(false)} onPick={(m) => { setTab('chat'); setSearchOpen(false); setFocusId(m.id); }} />}
            {active.activeCall && !inThisCall && (
              <Alert type="success" showIcon className="chat-join-banner" message={`A ${active.activeCall.mode === 'audio' ? 'voice' : 'video'} call is in progress (${active.activeCall.participantIds.length} in the call)`}
                action={<Button size="small" type="primary" disabled={busyElsewhere} onClick={() => startCall(active.id, active.activeCall!.mode)}>Join call</Button>} />
            )}
            {tab === 'shared' ? <SharedFiles key={active.id} conversationId={active.id} /> : (
              <>
                <MessageThread key={active.id} conversation={active} registerAppend={registerAppend} focusId={focusId} onFocused={() => setFocusId(null)} />
                <Composer conversationId={active.id} onSent={(m) => appendRef.current(m)} incoming={dropped} suggestions={suggest} />
              </>
            )}
            {dragOver && <div className="chat-drop" aria-hidden>Drop files to share</div>}
            <GroupInfoModal conversation={active} open={infoOpen} online={online} meId={meId} onClose={() => setInfoOpen(false)}
              onChanged={(c) => upsertConversation(c)} onLeft={() => { setInfoOpen(false); void chat.refresh(); navigate('/chat'); }} />
          </>
        )}
      </section>

      <NewChatModal open={newOpen !== null} initialKind={newOpen ?? 'direct'} online={online} onClose={() => setNewOpen(null)} onCreated={open} />
    </div>
  );
}
