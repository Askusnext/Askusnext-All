import { useEffect, useState } from 'react';
import { Button, Image, Popconfirm, Tooltip, message as toast } from 'antd';
import { DeleteOutlined, DownloadOutlined, FileOutlined, FilePdfOutlined, FileWordOutlined, PhoneOutlined, PlayCircleFilled, VideoCameraOutlined } from '@ant-design/icons';
import { chatApi, formatBytes, type ChatMessage } from '../api/chat';
import { PersonAvatar } from './Avatar';
import { callLine, stampLabel, timeLabel } from './utils';

const errText = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong');

export function ImageAttachment({ m }: { m: ChatMessage }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    chatApi.attachmentUrl(m.id).then((u) => { if (live) setUrl(u); }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [m.id]);
  if (failed) return <FileCard m={m} />;
  return url
    ? <Image src={url} alt={m.attachment?.fileName} className="chat-img" rootClassName="chat-img-root" />
    : <div className="chat-media-skeleton" aria-busy="true" />;
}

export function VideoAttachment({ m }: { m: ChatMessage }) {
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = async () => {
    setBusy(true);
    try { setUrl(await chatApi.attachmentUrl(m.id)); } catch (e) { toast.error(errText(e)); } finally { setBusy(false); }
  };
  if (url) return <video className="chat-video" src={url} controls autoPlay preload="metadata" />;
  return (
    <button type="button" className="chat-video-poster" onClick={load} disabled={busy} aria-label={`Play ${m.attachment?.fileName}`}>
      <PlayCircleFilled />
      <span>{m.attachment?.fileName}</span>
      <em>{formatBytes(m.attachment?.size)}</em>
    </button>
  );
}

export function FileCard({ m }: { m: ChatMessage }) {
  const a = m.attachment!;
  const [busy, setBusy] = useState(false);
  const open = async () => {
    setBusy(true);
    try { window.open(await chatApi.attachmentUrl(m.id), '_blank', 'noopener,noreferrer'); } catch (e) { toast.error(errText(e)); } finally { setBusy(false); }
  };
  const ext = (a.fileName.split('.').pop() ?? '').toLowerCase();
  const icon = ext === 'pdf' ? <FilePdfOutlined className="is-pdf" /> : ext === 'doc' || ext === 'docx' ? <FileWordOutlined className="is-word" /> : <FileOutlined />;
  return (
    <div className="chat-file">
      <span className="chat-file-icon" aria-hidden>{icon}</span>
      <span className="chat-file-text"><strong title={a.fileName}>{a.fileName}</strong><em>{ext.toUpperCase()} · {formatBytes(a.size)}</em></span>
      <Tooltip title="Open / download"><Button shape="circle" icon={<DownloadOutlined />} loading={busy} onClick={open} aria-label={`Open ${a.fileName}`} /></Tooltip>
    </div>
  );
}

export default function MessageBubble({ m, meId, canDelete, onDelete, showHeader }: {
  m: ChatMessage; meId: string | null; canDelete: boolean; onDelete: (m: ChatMessage) => void; showHeader: boolean;
}) {
  if (m.kind === 'system') return <div className="chat-system"><span>{m.body}</span></div>;
  if (m.kind === 'call') {
    const missed = m.meta?.status === 'missed' || m.meta?.status === 'cancelled' || m.meta?.status === 'declined';
    return (
      <div className="chat-system">
        <span className={missed ? 'is-missed' : undefined}>
          {m.meta?.mode === 'audio' ? <PhoneOutlined /> : <VideoCameraOutlined />} {callLine(m, meId)} · {timeLabel(m.createdAt)}
        </span>
      </div>
    );
  }
  const mine = m.senderId === meId;
  const a = m.attachment;
  return (
    <div className={`tm-row${mine ? ' is-mine' : ''}${showHeader ? ' has-head' : ''}`}>
      {!mine && <div className="tm-avatar-slot">{showHeader && <PersonAvatar name={m.senderName} size={32} />}</div>}
      <div className="tm-col">
        {showHeader && (
          <div className="tm-head">
            {!mine && <strong>{m.senderName}</strong>}
            <span>{stampLabel(m.createdAt)}</span>
          </div>
        )}
        {m.deleted ? (
          <div className="tm-bubble is-deleted">This message was deleted</div>
        ) : (
          <div className={`tm-bubble${a && a.kind !== 'file' ? ' has-media' : ''}`} title={new Date(m.createdAt).toLocaleString('en-IN')}>
            {a?.kind === 'image' && <ImageAttachment m={m} />}
            {a?.kind === 'video' && <VideoAttachment m={m} />}
            {a?.kind === 'file' && <FileCard m={m} />}
            {m.body && <div className="chat-text">{m.body}</div>}
            {canDelete && (
              <Popconfirm title="Delete this message for everyone?" okText="Delete" okButtonProps={{ danger: true }} onConfirm={() => onDelete(m)}>
                <button type="button" className="tm-del" aria-label="Delete message"><DeleteOutlined /></button>
              </Popconfirm>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
