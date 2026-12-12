/**
 * Getting someone's attention while they are on another tab or app: desktop notifications and a ringtone. Both work
 * only while this site is open in some tab; reaching a closed site would need Web Push.
 */
export type NotifyPermission = NotificationPermission | 'unsupported';

export function notifyPermission(): NotifyPermission {
  return typeof Notification === 'undefined' ? 'unsupported' : Notification.permission;
}

/** Browsers only show the permission question for a click, so call this from a button. */
export async function requestNotifications(): Promise<NotifyPermission> {
  try {
    if (typeof Notification === 'undefined') return 'unsupported';
    return await Notification.requestPermission();
  } catch {
    return notifyPermission();
  }
}

/** True when the person is not looking: another tab, another window or another app. */
export const isAway = () => typeof document !== 'undefined' && (document.hidden || !document.hasFocus());

/** Shows a desktop notification that brings this tab forward when clicked. Returns a function that removes it. */
export function notify(title: string, body: string, options: NotificationOptions = { tag: 'askus-chat' }): () => void {
  try {
    if (notifyPermission() !== 'granted') return () => undefined;
    const n = new Notification(title, { body, icon: '/askus-icon.png', ...options });
    n.onclick = () => { window.focus(); n.close(); };
    return () => n.close();
  } catch {
    return () => undefined; // some browsers only allow this from a service worker
  }
}

let audio: AudioContext | null = null;

function audioContext() {
  if (typeof AudioContext === 'undefined') return null;
  audio ??= new AudioContext();
  if (audio.state === 'suspended') void audio.resume().catch(() => undefined);
  return audio;
}

/** Sound is blocked until the person has clicked or typed on the page once; this claims it at that moment. */
export function unlockSoundOnFirstUse() {
  const events = ['pointerdown', 'keydown'] as const;
  const off = () => events.forEach((e) => window.removeEventListener(e, unlock));
  const unlock = () => { audioContext(); off(); };
  events.forEach((e) => window.addEventListener(e, unlock));
  return off;
}

/**
 * Rings until stopped. Every ring is scheduled on the audio clock up front, because a background tab's timers are
 * slowed down and would leave long silences.
 */
export function startRingtone(seconds = 45): () => void {
  const ctx = audioContext();
  if (!ctx) return () => undefined;
  const out = ctx.createGain();
  out.connect(ctx.destination);
  const beeps: OscillatorNode[] = [];
  for (let ring = 0; ring < seconds; ring += 3) {
    for (const offset of [0, 0.5]) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const at = ctx.currentTime + ring + offset;
      osc.frequency.value = 660;
      gain.gain.setValueAtTime(0.25, at);
      osc.connect(gain);
      gain.connect(out);
      osc.start(at);
      osc.stop(at + 0.35);
      beeps.push(osc);
    }
  }
  return () => {
    beeps.forEach((o) => { try { o.stop(); } catch { /* already finished */ } });
    out.disconnect();
  };
}
