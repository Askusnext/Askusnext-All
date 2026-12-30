import { useEffect, useRef, useState } from 'react';
import { Input, Popover, Progress, message as toast } from 'antd';
import { CloseCircleFilled, PaperClipOutlined, SendOutlined, SmileOutlined } from '@ant-design/icons';
import { ATTACH_ACCEPT, checkAttachment, chatApi, formatBytes, sendFile, type ChatMessage } from '../api/chat';
import { useChat } from './ChatProvider';

interface Pending { key: string; file: File; progress: number; state: 'ready' | 'uploading' | 'failed'; error?: string }

const errText = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong');
let counter = 0;

const EMOJIS = ['😀', '😂', '😊', '😍', '🙂', '😉', '😎', '🤔', '😅', '😢', '😡', '🙏', '👍', '👎', '👏', '🙌', '💪', '🎉', '🔥', '✅', '❌', '⚠️', '❤️', '💯', '👌', '🤝', '👋', '😴', '🤗', '😇', '🥳', '😬'];

export default function Composer({ conversationId, onSent, incoming, suggestions = [] }: {
  conversationId: string; onSent: (m: ChatMessage) => void; incoming: { n: number; files: File[] } | null; suggestions?: string[];
}) {
  const { sendTyping } = useChat();
  const [text, setText] = useState('');
  const [pending, setPending] = useState<Pending[]>([]);
  const [busy, setBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const lastTyping = useRef(0);
  const area = useRef<HTMLTextAreaElement | null>(null);
  const [emojiOpen, setEmojiOpen] = useState(false);

  useEffect(() => { setText(''); setPending([]); }, [conversationId]);

  const addFiles = (files: File[]) => {
    const ok: Pending[] = [];
    for (const f of files) {
      const problem = checkAttachment(f);
      if (problem) toast.warning(problem); else ok.push({ key: `f${++counter}`, file: f, progress: 0, state: 'ready' });
    }
    if (ok.length) setPending((p) => [...p, ...ok].slice(0, 10));
  };
  useEffect(() => { if (incoming?.files.length) addFiles(incoming.files); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [incoming?.n]);

  const send = async () => {
    const body = text.trim();
    if (busy || (!body && pending.length === 0)) return;
    setBusy(true);
    const queue = pending.filter((p) => p.state !== 'uploading');
    try {
      // Files go first (the typed text rides along with the first one as its caption), then any text on its own.
      let caption = body;
      for (const p of queue) {
        setPending((l) => l.map((x) => (x.key === p.key ? { ...x, state: 'uploading', progress: 0, error: undefined } : x)));
        try {
          const m = await sendFile(conversationId, p.file, caption, (pct) => setPending((l) => l.map((x) => (x.key === p.key ? { ...x, progress: pct } : x))));
          caption = '';
          setPending((l) => l.filter((x) => x.key !== p.key));
          onSent(m);
        } catch (e) {
          setPending((l) => l.map((x) => (x.key === p.key ? { ...x, state: 'failed', error: errText(e) } : x)));
          toast.error(errText(e));
          setText(caption);
          return;
        }
      }
      if (caption) {
        const m = await chatApi.send(conversationId, { body: caption });
        onSent(m);
      }
      setText('');
    } catch (e) {
      toast.error(errText(e));
    } finally { setBusy(false); }
  };

  const quick = async (reply: string) => {
    try { onSent(await chatApi.send(conversationId, { body: reply })); } catch (e) { toast.error(errText(e)); }
  };

  const addEmoji = (emoji: string) => {
    setText((t) => `${t}${emoji}`);
    setEmojiOpen(false);
    area.current?.focus();
  };

  const onChange = (v: string) => {
    setText(v);
    const now = Date.now();
    if (v && now - lastTyping.current > 2000) { lastTyping.current = now; sendTyping(conversationId); }
  };

  const emojiGrid = (
    <div className="chat-emoji-grid" role="listbox" aria-label="Emoji">
      {EMOJIS.map((e) => <button key={e} type="button" onClick={() => addEmoji(e)} aria-label={`Insert ${e}`}>{e}</button>)}
    </div>
  );
  const canSend = Boolean(text.trim()) || pending.length > 0;

  return (
    <div className="chat-composer">
      {suggestions.length > 0 && pending.length === 0 && !text && (
        <div className="chat-quick" aria-label="Quick replies">
          {suggestions.map((s) => <button key={s} type="button" onClick={() => void quick(s)}>{s}</button>)}
        </div>
      )}
      {pending.length > 0 && (
        <div className="chat-pending">
          {pending.map((p) => (
            <div key={p.key} className={`chat-chip${p.state === 'failed' ? ' is-failed' : ''}`} title={p.error}>
              <span className="chat-chip-name">{p.file.name}</span>
              <em>{formatBytes(p.file.size)}</em>
              {p.state === 'uploading' && <Progress percent={p.progress} size="small" showInfo={false} style={{ width: 60, margin: 0 }} />}
              {p.state !== 'uploading' && <button type="button" onClick={() => setPending((l) => l.filter((x) => x.key !== p.key))} aria-label={`Remove ${p.file.name}`}><CloseCircleFilled /></button>}
            </div>
          ))}
        </div>
      )}
      <div className="chat-compose-box">
        <input ref={fileInput} type="file" accept={ATTACH_ACCEPT} multiple hidden aria-label="Attach files"
          onChange={(e) => { addFiles(Array.from(e.target.files ?? [])); e.target.value = ''; }} />
        <Input.TextArea
          ref={(r) => { area.current = r?.resizableTextArea?.textArea ?? null; }}
          variant="borderless" value={text} autoSize={{ minRows: 1, maxRows: 6 }} maxLength={4000} placeholder="Type a message" aria-label="Message"
          onChange={(e) => onChange(e.target.value)}
          onPressEnter={(e) => { if (!e.shiftKey) { e.preventDefault(); void send(); } }}
          onPaste={(e) => {
            const files = Array.from(e.clipboardData.files ?? []);
            if (files.length) { e.preventDefault(); addFiles(files); }
          }}
        />
        <div className="chat-tools">
          <Popover content={emojiGrid} trigger="click" open={emojiOpen} onOpenChange={setEmojiOpen} placement="topRight" arrow={false} overlayClassName="chat-emoji-pop">
            <button type="button" className="chat-tool" aria-label="Emoji"><SmileOutlined /></button>
          </Popover>
          <button type="button" className="chat-tool" onClick={() => fileInput.current?.click()} aria-label="Attach a picture, video, PDF, Word or Excel file"><PaperClipOutlined /></button>
          <button type="button" className="chat-tool is-send" onClick={() => void send()} disabled={!canSend || busy} aria-label="Send"><SendOutlined /></button>
        </div>
      </div>
    </div>
  );
}
