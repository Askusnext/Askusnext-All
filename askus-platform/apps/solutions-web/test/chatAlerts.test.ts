import { afterEach, describe, expect, it, vi } from 'vitest';
import { notify, notifyPermission, startRingtone } from '../src/chat/alerts';

afterEach(() => vi.unstubAllGlobals());

function fakeNotification(permission: string) {
  const shown: any[] = [];
  class N {
    static permission = permission;
    onclick: (() => void) | null = null;
    closed = false;
    constructor(public title: string, public options: any) { shown.push(this); }
    close() { this.closed = true; }
  }
  vi.stubGlobal('Notification', N);
  return shown;
}

describe('desktop notifications', () => {
  it('shows nothing until the person has allowed it', () => {
    const shown = fakeNotification('default');
    notify('Asha is calling', 'Voice call');
    expect(shown).toHaveLength(0);
  });

  it('shows one that can be taken down again', () => {
    const shown = fakeNotification('granted');
    const close = notify('Asha is calling', 'Voice call', { tag: 'askus-call' });
    expect(shown[0].title).toBe('Asha is calling');
    expect(shown[0].options).toMatchObject({ body: 'Voice call', tag: 'askus-call' });
    close();
    expect(shown[0].closed).toBe(true);
  });

  it('says so where the browser has none, and ringing stays harmless without audio', () => {
    vi.stubGlobal('Notification', undefined);
    vi.stubGlobal('AudioContext', undefined);
    expect(notifyPermission()).toBe('unsupported');
    expect(() => startRingtone()()).not.toThrow();
  });
});
