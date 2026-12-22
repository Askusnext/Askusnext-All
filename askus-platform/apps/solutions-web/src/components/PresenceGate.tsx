import { useCallback, useEffect, useRef, useState } from 'react';
import { Tag } from 'antd';
import { presenceApi, type MyPresence } from '../api/presence';
import { STATE_COLOR, STATE_LABEL } from '../presence/logic';
import { registerPresenceStopper, takesPartInPresence } from '../presence/session';
import { PresenceLink } from '../presence/link';
import { PresenceTracker } from '../presence/tracker';

/**
 * Presence for Admin, Employee and Agent: always on, with a read-only indicator so people can see what their
 * managers see. Renders nothing for Super Admin and Customers.
 */
export default function PresenceGate({ role, dark = true }: { role?: string; dark?: boolean }) {
  const eligible = takesPartInPresence(role);
  const [me, setMe] = useState<MyPresence | null>(null);
  const trackerRef = useRef<PresenceTracker | null>(null);
  const alive = useRef(true);

  const stopTracker = useCallback((endRemote: boolean) => {
    trackerRef.current?.stop(endRemote);
    trackerRef.current = null;
  }, []);

  const refresh = useCallback(async () => {
    try {
      const m = await presenceApi.me();
      if (!alive.current) return null;
      setMe(m);
      return m;
    } catch {
      return null;
    }
  }, []);

  const startTracker = useCallback((m: MyPresence) => {
    if (trackerRef.current) return;
    // The label is the server's view of this person, so ask again whenever the tracker has told it something new.
    const t = new PresenceTracker(m.config.heartbeatSeconds, undefined, undefined, (s) => {
      if (s !== 'idle' && alive.current) void refresh();
    }, new PresenceLink());
    trackerRef.current = t;
    void t.start();
  }, [refresh]);

  useEffect(() => {
    alive.current = true;
    if (!eligible) return;
    registerPresenceStopper(() => stopTracker(true));
    void (async () => {
      const m = await refresh();
      if (m?.trackable && alive.current) startTracker(m);
    })();
    return () => {
      alive.current = false;
      registerPresenceStopper(null);
      stopTracker(true); // unmount (logout, role change): heartbeats stop and the session ends
    };
  }, [eligible, refresh, startTracker, stopTracker]);

  if (!eligible || !me || !me.trackable) return null;

  const label = me.state === 'offline' || me.state === 'not_enabled' ? 'Starting…' : STATE_LABEL[me.state];
  return (
    <div data-testid="presence-indicator" aria-label={`Browser presence: ${label}`} title={me.notice.summary}
      style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', padding: '6px 8px', gap: 8, fontSize: 14, color: dark ? '#fff' : undefined, marginBottom: 10 }}>
      <Tag color={STATE_COLOR[me.state]} style={{ margin: 0 }}>{label}</Tag>
      <span>Presence</span>
    </div>
  );
}
