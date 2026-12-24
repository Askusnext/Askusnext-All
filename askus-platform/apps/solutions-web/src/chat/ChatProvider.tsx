import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { chatApi, type ChatMessage, type Conversation, type Person } from '../api/chat';
import { useAppSelector } from '../store';
import { CallEngine, type CallState } from './call';
import { isAway, notify, startRingtone, unlockSoundOnFirstUse } from './alerts';
import { ChatSocket, type SocketStatus } from './socket';
import { conversationName, previewOf } from './utils';

interface Typing { userId: string; name: string; at: number }

export interface ChatContextValue {
  enabled: boolean;
  meId: string | null;
  status: SocketStatus;
  conversations: Conversation[];
  loaded: boolean;
  unreadTotal: number;
  online: Set<string>;
  typing: Record<string, Typing[]>;
  socket: ChatSocket | null;
  call: CallState;
  startCall: (conversationId: string, mode: 'audio' | 'video') => void;
  acceptCall: (mode?: 'audio' | 'video') => void;
  declineCall: () => void;
  invite: (userId: string) => void;
  hangup: () => void;
  toggleMic: () => void;
  toggleCamera: () => void;
  toggleScreen: () => void;
  clearCallMessages: () => void;
  /** The conversation open on screen: new messages in it are read straight away. */
  setActiveConversation: (id: string | null) => void;
  refresh: () => Promise<void>;
  markRead: (id: string) => void;
  upsertConversation: (c: Conversation) => void;
  nameOf: (userId: string) => string;
  sendTyping: (conversationId: string) => void;
}

const IDLE_CALL: CallState = {
  phase: 'idle', callId: null, conversationId: null, mode: 'video', title: null, isGroup: false, from: null, participants: [], localStream: null,
  micOn: true, cameraOn: true, sharing: false, screenStream: null, startedAt: null, error: null, notice: null,
};
const noop = () => undefined;
const Inert: ChatContextValue = {
  enabled: false, meId: null, status: 'closed', conversations: [], loaded: true, unreadTotal: 0, online: new Set(), typing: {}, socket: null, call: IDLE_CALL,
  startCall: noop, acceptCall: noop, declineCall: noop, invite: noop, hangup: noop, toggleMic: noop, toggleCamera: noop, toggleScreen: noop, clearCallMessages: noop,
  setActiveConversation: noop, refresh: async () => undefined, markRead: noop, upsertConversation: noop, nameOf: () => 'Someone', sendTyping: noop,
};

const ChatContext = createContext<ChatContextValue>(Inert);
export const useChat = () => useContext(ChatContext);

const TYPING_MS = 4000;

/**
 * Everything live about team chat for the signed-in person, mounted once inside the app layout. Only Admin, Super
 * Admin and Employee get a connection (`enabled`); for anyone else this is inert and opens nothing.
 */
export default function ChatProvider({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  const me = useAppSelector((s) => s.auth.user);
  const meId = me?.id ?? null;
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [status, setStatus] = useState<SocketStatus>('closed');
  const [online, setOnline] = useState<Set<string>>(new Set());
  const [typing, setTyping] = useState<Record<string, Typing[]>>({});
  const activeRef = useRef<string | null>(null);
  const convRef = useRef<Conversation[]>([]);
  convRef.current = conversations;
  const meRef = useRef({ id: meId, name: me?.name ?? '' });
  meRef.current = { id: meId, name: me?.name ?? '' };

  const socket = useMemo(() => (enabled ? new ChatSocket() : null), [enabled]);

  const nameOf = useCallback((userId: string) => {
    for (const c of convRef.current) {
      const p = c.members.find((m) => m.id === userId);
      if (p) return p.name;
    }
    return 'Someone';
  }, []);

  const engine = useMemo(() => {
    if (!socket) return null;
    return new CallEngine({
      socket,
      me: () => (meRef.current.id ? { id: meRef.current.id, name: meRef.current.name } : null),
      nameOf,
      getIceServers: () => chatApi.iceServers(),
    });
  }, [socket, nameOf]);

  const call = useSyncExternalStore(
    useCallback((fn: () => void) => (engine ? engine.subscribe(fn) : () => undefined), [engine]),
    () => (engine ? engine.getState() : IDLE_CALL),
    () => IDLE_CALL,
  );

  const refresh = useCallback(async () => {
    try { setConversations(await chatApi.conversations()); } catch { /* shows the old list; the next live event retries */ }
    setLoaded(true);
  }, []);

  const markRead = useCallback((id: string) => {
    setConversations((list) => list.map((c) => (c.id === id && c.unread ? { ...c, unread: 0 } : c)));
    void chatApi.markRead(id).catch(() => undefined);
  }, []);

  const upsertConversation = useCallback((c: Conversation) => {
    setConversations((list) => [c, ...list.filter((x) => x.id !== c.id)].sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt)));
  }, []);

  useEffect(() => {
    if (!socket || !engine) return undefined;
    engine.attach();
    void refresh();
    const offs = [
      socket.onStatus(setStatus),
      socket.on('ready', (m) => { setOnline(new Set<string>(m.online ?? [])); void refresh(); }),
      socket.on('presence', (m) => setOnline((s) => { const n = new Set(s); if (m.online) n.add(m.userId); else n.delete(m.userId); return n; })),
      socket.on('conversation:new', () => void refresh()),
      socket.on('conversation:updated', () => void refresh()),
      socket.on('read', (m) => setConversations((l) => l.map((c) => (c.id === m.conversationId ? { ...c, unread: 0 } : c)))),
      socket.on('seen', (m) => setConversations((l) => l.map((c) => (c.id === m.conversationId ? { ...c, reads: { ...c.reads, [m.userId]: m.at } } : c)))),
      socket.on('message:edited', (m) => setConversations((l) => l.map((c) => (c.lastMessage?.id === m.message?.id ? { ...c, lastMessage: m.message as ChatMessage } : c)))),
      socket.on('typing', (m) => {
        setTyping((t) => ({ ...t, [m.conversationId]: [...(t[m.conversationId] ?? []).filter((x) => x.userId !== m.userId), { userId: m.userId, name: m.name, at: Date.now() }] }));
      }),
      socket.on('message:deleted', (m) => setConversations((l) => l.map((c): Conversation => {
        const last = c.lastMessage;
        return c.id === m.conversationId && last && last.id === m.messageId ? { ...c, lastMessage: { ...last, deleted: true, body: null, attachment: null } } : c;
      }))),
      socket.on('message:new', (m) => {
        const msg = m.message as ChatMessage;
        const known = convRef.current.some((c) => c.id === msg.conversationId);
        if (!known) { void refresh(); return; }
        const mine = msg.senderId === meRef.current.id;
        const viewing = activeRef.current === msg.conversationId && typeof document !== 'undefined' && !document.hidden;
        setTyping((t) => (t[msg.conversationId] ? { ...t, [msg.conversationId]: t[msg.conversationId].filter((x) => x.userId !== msg.senderId) } : t));
        setConversations((list) => {
          const next = list.map((c) => (c.id === msg.conversationId
            ? {
              ...c, lastMessage: msg, lastMessageAt: msg.createdAt, unread: mine || viewing ? c.unread : c.unread + 1,
              // Whoever writes has read what came before.
              ...(c.reads && msg.senderId && { reads: { ...c.reads, [msg.senderId]: msg.createdAt } }),
            }
            : c));
          return next.sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt));
        });
        if (viewing && !mine) void chatApi.markRead(msg.conversationId).catch(() => undefined);
        if (!mine && !viewing && msg.kind !== 'system') {
          const c = convRef.current.find((x) => x.id === msg.conversationId);
          if (isAway()) notify(c ? conversationName(c, meRef.current.id) : 'Team chat', `${c?.kind === 'group' ? `${msg.senderName}: ` : ''}${previewOf({ ...msg, senderId: null }, null)}`);
        }
      }),
    ];
    socket.start();
    return () => { offs.forEach((o) => o()); socket.stop(); engine.destroy(); };
  }, [socket, engine, refresh]);

  // Typing indicators fade on their own.
  useEffect(() => {
    const t = setInterval(() => setTyping((cur) => {
      const now = Date.now();
      let changed = false;
      const next: Record<string, Typing[]> = {};
      for (const [k, v] of Object.entries(cur)) {
        const keep = v.filter((x) => now - x.at < TYPING_MS);
        if (keep.length !== v.length) changed = true;
        if (keep.length) next[k] = keep;
      }
      return changed ? next : cur;
    }), 1000);
    return () => clearInterval(t);
  }, []);

  const unreadTotal = conversations.reduce((n, c) => n + c.unread, 0);

  // The tab title shows what is waiting.
  useEffect(() => {
    if (!enabled || typeof document === 'undefined') return undefined;
    const base = document.title.replace(/^\(\d+\) /, '');
    document.title = unreadTotal ? `(${unreadTotal}) ${base}` : base;
    return () => { document.title = base; };
  }, [unreadTotal, enabled]);

  useEffect(() => (enabled ? unlockSoundOnFirstUse() : undefined), [enabled]);

  // An incoming call rings, and is announced outside the page to someone who is looking elsewhere.
  const ringingId = call.phase === 'ringing-in' ? call.callId : null;
  const caller = call.from?.name ?? 'Someone';
  const callKind = call.mode === 'audio' ? 'voice' : 'video';
  useEffect(() => {
    if (!ringingId) return undefined;
    const stopRinging = startRingtone();
    const dismiss = isAway() ? notify(`${caller} is calling`, `Incoming ${callKind} call. Click to answer.`, { tag: 'askus-call', requireInteraction: true }) : null;
    // The tab's own title says so too, which needs no permission.
    const before = document.title;
    const alarm = `📞 ${caller} is calling`;
    document.title = alarm;
    const blink = setInterval(() => { document.title = document.title === alarm ? before : alarm; }, 1000);
    return () => { stopRinging(); dismiss?.(); clearInterval(blink); document.title = before; };
  }, [ringingId, caller, callKind]);

  const value = useMemo<ChatContextValue>(() => {
    if (!enabled) return Inert;
    const meta = (id: string) => convRef.current.find((c) => c.id === id);
    return {
      enabled, meId, status, conversations, loaded, unreadTotal, online, typing, socket, call,
      startCall: (id, mode) => { const c = meta(id); void engine?.start(id, mode, { title: c ? conversationName(c, meId) : null, isGroup: c?.kind === 'group' }); },
      acceptCall: (mode) => void engine?.accept(mode),
      declineCall: () => engine?.decline(),
      invite: (userId) => engine?.invite(userId),
      hangup: () => engine?.hangup(),
      toggleMic: () => engine?.toggleMic(),
      toggleCamera: () => engine?.toggleCamera(),
      toggleScreen: () => void engine?.toggleScreen(),
      clearCallMessages: () => engine?.clearMessages(),
      setActiveConversation: (id) => { activeRef.current = id; },
      refresh, markRead, upsertConversation, nameOf,
      sendTyping: (id) => { socket?.send({ type: 'typing', conversationId: id }); },
    };
  }, [enabled, meId, status, conversations, loaded, unreadTotal, online, typing, socket, call, engine, refresh, markRead, upsertConversation, nameOf]);

  return <ChatContext.Provider value={value}>{children}</ChatContext.Provider>;
}

export type { Person };
