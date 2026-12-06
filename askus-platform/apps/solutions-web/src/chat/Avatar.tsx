import { TeamOutlined } from '@ant-design/icons';
import { avatarColor, initials } from './utils';

/** A round avatar with the person's initials in a colour that stays the same for that name. */
export function PersonAvatar({ name, size = 36, online }: { name: string; size?: number; online?: boolean }) {
  return (
    <span className="chat-avatar" aria-hidden style={{ width: size, height: size, fontSize: Math.round(size * 0.38), background: avatarColor(name) }}>
      {initials(name)}
      {online && <i className="chat-dot" />}
    </span>
  );
}

export function GroupAvatar({ size = 36 }: { size?: number }) {
  return <span className="chat-avatar is-group" aria-hidden style={{ width: size, height: size, fontSize: Math.round(size * 0.5) }}><TeamOutlined /></span>;
}
