import { useEffect, useState } from 'react';
import { Empty, Spin } from 'antd';
import { chatApi, type ChatMessage } from '../api/chat';
import { FileCard, ImageAttachment, VideoAttachment } from './MessageBubble';
import { stampLabel } from './utils';

/** Every picture, video and document shared in the conversation (the latest 100 messages), newest first. */
export default function SharedFiles({ conversationId }: { conversationId: string }) {
  const [items, setItems] = useState<ChatMessage[] | null>(null);
  useEffect(() => {
    let live = true;
    setItems(null);
    chatApi.history(conversationId, undefined, 100)
      .then((r) => { if (live) setItems(r.messages.filter((m) => m.attachment && !m.deleted).reverse()); })
      .catch(() => { if (live) setItems([]); });
    return () => { live = false; };
  }, [conversationId]);

  if (!items) return <div className="chat-shared"><Spin style={{ margin: 40 }} /></div>;
  if (!items.length) return <div className="chat-shared"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No files shared yet" /></div>;
  return (
    <div className="chat-shared">
      {items.map((m) => (
        <div key={m.id} className="chat-shared-item">
          <div className="chat-shared-from"><strong>{m.senderName}</strong><span>{stampLabel(m.createdAt)}</span></div>
          {m.attachment?.kind === 'image' && <ImageAttachment m={m} />}
          {m.attachment?.kind === 'video' && <VideoAttachment m={m} />}
          {m.attachment?.kind === 'file' && <FileCard m={m} />}
        </div>
      ))}
    </div>
  );
}
