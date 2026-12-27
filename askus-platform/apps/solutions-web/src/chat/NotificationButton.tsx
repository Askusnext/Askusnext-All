import { useState } from 'react';
import { message, Tooltip } from 'antd';
import { BellOutlined } from '@ant-design/icons';
import { useChat } from './ChatProvider';
import { notify, notifyPermission, requestNotifications } from './alerts';

/** Header button that turns desktop notifications on. Gone once they are on. */
export default function NotificationButton() {
  const { enabled } = useChat();
  const [permission, setPermission] = useState(notifyPermission);
  if (!enabled || permission === 'granted' || permission === 'unsupported') return null;

  const turnOn = async () => {
    const next = await requestNotifications();
    setPermission(next);
    if (next === 'granted') notify('Notifications are on', 'You will be told about calls and messages.');
    else if (next === 'denied') message.warning('Notifications are blocked. Allow them from the icon beside the address bar.', 8);
  };

  const blocked = permission === 'denied';
  return (
    <Tooltip title={blocked ? 'Blocked in this browser. Click the icon beside the address bar, allow Notifications, then reload.' : 'Get told about calls and messages while you are on another tab'}>
      <button type="button" className="workspace-visit" aria-label={blocked ? 'Notifications blocked' : 'Enable notifications'} onClick={() => void turnOn()}>
        <BellOutlined aria-hidden /> <span className="workspace-visit-text">{blocked ? 'Notifications blocked' : 'Enable notifications'}</span>
      </button>
    </Tooltip>
  );
}
