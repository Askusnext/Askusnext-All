import { useEffect, useRef, useState } from 'react';
import { message } from 'antd';
import { AudioMutedOutlined, AudioOutlined, PhoneFilled, DesktopOutlined, UserAddOutlined, VideoCameraAddOutlined, VideoCameraOutlined } from '@ant-design/icons';
import AddToCall from './AddToCall';
import { useChat } from './ChatProvider';
import { formatDuration, initials } from './utils';

/**
 * One person's sound, apart from their picture. A voice call also carries an empty picture line (for sharing a screen), and
 * a video element holding both waits for the first picture before it plays anything: the person was never heard.
 */
export function Sound({ stream }: { stream: MediaStream }) {
  const ref = useRef<HTMLAudioElement>(null);
  const tracks = stream.getAudioTracks();
  const key = tracks.map((t) => t.id).join();
  useEffect(() => {
    const el = ref.current;
    if (!el || !tracks.length) return;
    el.srcObject = new MediaStream(tracks);
    // A browser that blocks sound until the page is touched plays it at the next click or key.
    const play = () => { void el.play()?.then(stop, () => undefined); };
    const stop = () => ['pointerdown', 'keydown'].forEach((e) => window.removeEventListener(e, play));
    ['pointerdown', 'keydown'].forEach((e) => window.addEventListener(e, play));
    play();
    return () => { stop(); el.srcObject = null; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return <audio ref={ref} autoPlay />;
}

function Tile({ name, stream, muted, mirror, audioOn, videoOn, link, screen }: {
  name: string; stream: MediaStream | null; muted?: boolean; mirror?: boolean; audioOn: boolean; videoOn: boolean; screen?: boolean; link?: 'connecting' | 'connected' | 'failed';
}) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (el && el.srcObject !== stream) el.srcObject = stream;
  }, [stream]);
  const showVideo = Boolean(stream && videoOn && stream.getVideoTracks().length > 0);
  return (
    <div className={`call-tile${showVideo ? '' : ' no-video'}${screen ? ' is-screen' : ''}`}>
      {!muted && stream && <Sound stream={stream} />}
      <video ref={ref} autoPlay playsInline muted className={mirror ? 'is-mirror' : undefined} />
      {!showVideo && <span className="call-avatar" aria-hidden>{initials(name)}</span>}
      <div className="call-tile-name">
        {!audioOn && <AudioMutedOutlined aria-label="Muted" />}
        <span>{name}{screen ? ' (screen)' : ''}</span>
        {link === 'connecting' && <em>connecting…</em>}
        {link === 'failed' && <em className="is-bad">connection failed</em>}
      </div>
    </div>
  );
}

function Elapsed({ since }: { since: number | null }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  return <span className="call-timer">{since ? formatDuration((now - since) / 1000) : 'Ringing…'}</span>;
}

/** The incoming-call popup and the call screen. Rendered once, from the app layout, so a call rings on every page. */
export default function CallOverlay() {
  const { enabled, call, acceptCall, declineCall, hangup, toggleMic, toggleCamera, toggleScreen, clearCallMessages, nameOf } = useChat();

  const [adding, setAdding] = useState(false);
  useEffect(() => { if (call.phase === 'idle') setAdding(false); }, [call.phase]);

  // Problems and passing messages (declined, denied microphone...) show as a toast, once.
  useEffect(() => {
    if (call.error) { message.error(call.error, 6); clearCallMessages(); }
    else if (call.notice) { message.info(call.notice, 5); clearCallMessages(); }
  }, [call.error, call.notice, clearCallMessages]);

  if (!enabled || call.phase === 'idle') return null;

  if (call.phase === 'ringing-in') {
    const who = call.from?.name ?? 'Someone';
    return (
      <div className="call-ring" role="alertdialog" aria-label={`Incoming ${call.mode} call from ${who}`}>
        <div className="call-ring-card">
          <span className="call-ring-avatar" aria-hidden>{initials(who)}</span>
          <div className="call-ring-text">
            <strong>{who}</strong>
            <span>{call.isGroup && call.title ? `${call.title} · ` : ''}Incoming {call.mode === 'audio' ? 'voice' : 'video'} call…</span>
          </div>
          <div className="call-ring-actions">
            <button type="button" className="call-btn is-decline" onClick={declineCall} aria-label="Decline"><PhoneFilled /></button>
            {call.mode === 'video' && <button type="button" className="call-btn is-audio" onClick={() => acceptCall('audio')} aria-label="Answer with audio only" title="Answer with audio only"><AudioOutlined /></button>}
            <button type="button" className="call-btn is-accept" onClick={() => acceptCall()} aria-label="Answer">{call.mode === 'video' ? <VideoCameraOutlined /> : <PhoneFilled />}</button>
          </div>
        </div>
      </div>
    );
  }

  const tiles = call.participants;
  const count = tiles.length + 1;
  const cols = count <= 1 ? 1 : count <= 4 ? 2 : 3;
  // Phones' browsers cannot share a screen.
  const canShare = typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getDisplayMedia === 'function';
  const hasCamera = (call.localStream?.getVideoTracks().length ?? 0) > 0;
  return (
    <div className="call-screen" role="dialog" aria-label="Call">
      <header className="call-head">
        <strong>{call.title ?? 'Call'}</strong>
        <span>{call.mode === 'audio' ? 'Voice call' : 'Video call'} · <Elapsed since={call.startedAt} /></span>
      </header>
      <div className="call-grid" style={{ ['--cols' as string]: cols }}>
        {tiles.map((p) => <Tile key={p.userId} name={p.name || nameOf(p.userId)} stream={p.stream} audioOn={p.audio} videoOn={p.video} screen={p.screen} link={p.link} />)}
        <Tile name="You" stream={call.screenStream ?? call.localStream} muted mirror={!call.sharing} screen={call.sharing} audioOn={call.micOn} videoOn={call.sharing || call.cameraOn} />
        {call.phase === 'calling' && tiles.length === 0 && <div className="call-waiting">Calling… waiting for someone to join</div>}
      </div>
      <footer className="call-controls">
        <button type="button" className={`call-btn${call.micOn ? '' : ' is-off'}`} onClick={toggleMic} aria-pressed={!call.micOn} aria-label={call.micOn ? 'Mute microphone' : 'Unmute microphone'}>
          {call.micOn ? <AudioOutlined /> : <AudioMutedOutlined />}
        </button>
        {hasCamera && (
          <button type="button" className={`call-btn${call.cameraOn ? '' : ' is-off'}`} onClick={toggleCamera} aria-pressed={!call.cameraOn} aria-label={call.cameraOn ? 'Turn camera off' : 'Turn camera on'}>
            {call.cameraOn ? <VideoCameraOutlined /> : <VideoCameraAddOutlined />}
          </button>
        )}
        {canShare && (
          <button type="button" className={`call-btn${call.sharing ? ' is-on' : ''}`} onClick={toggleScreen} aria-pressed={call.sharing} aria-label={call.sharing ? 'Stop sharing screen' : 'Share screen'} title={call.sharing ? 'Stop sharing screen' : 'Share screen'}>
            <DesktopOutlined />
          </button>
        )}
        {call.callId && tiles.length < 5 && (
          <button type="button" className="call-btn" onClick={() => setAdding(true)} aria-label="Add person" title="Add person">
            <UserAddOutlined />
          </button>
        )}
        <button type="button" className="call-btn is-decline" onClick={hangup} aria-label="Hang up"><PhoneFilled /></button>
      </footer>
      <AddToCall open={adding} onClose={() => setAdding(false)} />
    </div>
  );
}
