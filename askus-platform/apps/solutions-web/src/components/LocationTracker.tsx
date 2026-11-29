import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert } from 'antd';
import { EnvironmentOutlined } from '@ant-design/icons';
import { attendanceApi, type Fix } from '../api/attendance';
import { leaveApi } from '../api/leave';
import { ATTENDANCE_CHANGED, getFix } from '../lib/location';

/** How often the location is checked while someone is checked in. */
const CHECK_EVERY_MS = 30 * 1000;
/** No keyboard / mouse / touch for this long = "idle". */
const IDLE_AFTER_MS = 5 * 60 * 1000;

const errText = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong');
const istToday = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);

type View =
  | { kind: 'off' }
  | { kind: 'on'; lastAt: Date | null; problem?: string }
  | { kind: 'blocked'; reason: string };

/**
 * Runs on every signed-in page. While the person is checked in it sends their location every 30 seconds,
 * and always says so on screen. It does nothing before check-in or after check-out.
 */
export default function LocationTracker() {
  const [view, setView] = useState<View>({ kind: 'off' });
  const lastActivity = useRef(Date.now());

  // only the fact that something happened is used; nothing about what was typed or clicked
  useEffect(() => {
    const mark = () => { lastActivity.current = Date.now(); };
    const events = ['mousemove', 'keydown', 'click', 'touchstart', 'scroll'];
    events.forEach((e) => window.addEventListener(e, mark, { passive: true }));
    return () => events.forEach((e) => window.removeEventListener(e, mark));
  }, []);

  useEffect(() => {
    let day: string | null = null; // the checked-in day being tracked, or null
    let running = false;
    let gone = false;
    const show = (v: View) => { if (!gone) setView(v); };

    /** One location check. Starts a new session when the last one was closed (app was shut, signal lost). */
    const sample = async () => {
      let fix: Fix = {};
      let problem: string | undefined;
      try { fix = await getFix(10000); } catch (e) { problem = errText(e); }
      if (gone || !day) return;
      const state = Date.now() - lastActivity.current > IDLE_AFTER_MS ? 'idle' : 'active';
      try {
        await attendanceApi.ping(fix, state);
        show({ kind: 'on', lastAt: problem ? null : new Date(), problem });
      } catch (pingError) {
        try {
          const me = await attendanceApi.me();
          if (!me.consented) { show({ kind: 'blocked', reason: 'The location notice has changed. Open Attendance and accept it to continue.' }); return; }
          if (me.active?.live) { show({ kind: 'on', lastAt: null, problem: errText(pingError) }); return; }
          if (problem) { show({ kind: 'on', lastAt: null, problem }); return; }
          await attendanceApi.start(fix);
          show({ kind: 'on', lastAt: new Date() });
        } catch (e) {
          show({ kind: 'blocked', reason: errText(e) });
        }
      }
    };

    const run = async (reread: boolean) => {
      if (running) return;
      running = true;
      try {
        if (reread || (day && day !== istToday())) {
          const today = await leaveApi.today();
          day = today.canCheckOut ? today.date : null;
          if (!day) show({ kind: 'off' });
        }
        if (day) await sample();
      } catch {
        // offline or signed out: try again on the next round
        if (day) show({ kind: 'on', lastAt: null, problem: 'Could not reach the server.' });
      } finally {
        running = false;
      }
    };

    const refresh = () => void run(true);
    const onVisible = () => { if (document.visibilityState === 'visible') refresh(); };
    refresh();
    // While not checked in this does nothing and sends nothing.
    const timer = setInterval(() => { if (day) void run(false); }, CHECK_EVERY_MS);
    window.addEventListener(ATTENDANCE_CHANGED, refresh);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      gone = true;
      clearInterval(timer);
      window.removeEventListener(ATTENDANCE_CHANGED, refresh);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  if (view.kind === 'off') return null;
  if (view.kind === 'blocked') {
    return <Alert type="warning" showIcon banner message={<span>Location tracking is not running: {view.reason} <Link to="/attendance">Attendance</Link></span>} />;
  }
  if (view.problem) {
    return <Alert type="error" showIcon banner message={`Location is required while you are checked in, but it is not updating. ${view.problem}`} />;
  }
  return (
    <Alert
      type="success" showIcon banner icon={<EnvironmentOutlined />}
      message={`Location is being shared while you are checked in (checked every 30 seconds${view.lastAt ? `, last at ${view.lastAt.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', second: '2-digit' })}` : ''}). Keep this app open.`}
    />
  );
}
