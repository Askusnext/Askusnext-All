import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  me: vi.fn(),
  startSession: vi.fn(), heartbeat: vi.fn(), endSession: vi.fn(),
}));

vi.mock('../src/api/presence', async (orig) => ({
  ...(await orig<typeof import('../src/api/presence')>()),
  presenceApi: api,
  endSessionBestEffort: vi.fn(),
}));

import PresenceGate from '../src/components/PresenceGate';
import { stopPresenceForLogout } from '../src/presence/session';
import * as presenceModule from '../src/api/presence';

const me = (o: Record<string, unknown> = {}) => ({
  role: 'Employee', trackable: true, notice: { title: 'Workspace presence', summary: 'Records whether this workspace is in view.' },
  config: { heartbeatSeconds: 30 }, state: 'active', stateSince: null, lastSeenAt: null, ...o,
});

beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset());
  api.me.mockResolvedValue(me());
  api.startSession.mockResolvedValue({ sessionId: 'S'.repeat(24), heartbeatSeconds: 30 });
  api.heartbeat.mockResolvedValue({ ok: true, ignored: false });
});
afterEach(() => cleanup());

describe('always-on presence', () => {
  it.each(['Admin', 'Employee', 'Agent'])('starts for %s without asking and offers nothing to change', async (role) => {
    render(<PresenceGate role={role} />);
    await waitFor(() => expect(api.startSession).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByTestId('presence-indicator').textContent).toMatch(/Available/);
  });

  it.each(['SuperAdmin', 'Customer', undefined])('does nothing for %s', async (role) => {
    render(<PresenceGate role={role} />);
    await act(async () => { await Promise.resolve(); });
    expect(screen.queryByTestId('presence-indicator')).toBeNull();
    expect(api.me).not.toHaveBeenCalled();
    expect(api.startSession).not.toHaveBeenCalled();
  });

  it('leaves "Starting…" as soon as the session is running', async () => {
    api.me.mockResolvedValueOnce(me({ state: 'offline' }));
    render(<PresenceGate role="Employee" />);
    await waitFor(() => expect(screen.getByTestId('presence-indicator').textContent).toMatch(/Available/));
  });

  it('tries again when the first attempt to start fails', async () => {
    vi.useFakeTimers();
    try {
      api.startSession.mockRejectedValueOnce(new Error('Server unavailable'));
      render(<PresenceGate role="Employee" />);
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      expect(api.startSession).toHaveBeenCalledTimes(1);
      await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
      expect(api.startSession).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('logout stops heartbeats and ends the session', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(<PresenceGate role="Employee" />);
    await waitFor(() => expect(api.startSession).toHaveBeenCalled());
    stopPresenceForLogout();
    expect(presenceModule.endSessionBestEffort).toHaveBeenCalledWith('S'.repeat(24));
    await vi.advanceTimersByTimeAsync(120_000);
    expect(api.heartbeat).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it('unmounting (sign-out navigation) also stops heartbeats', async () => {
    const { unmount } = render(<PresenceGate role="Employee" />);
    await waitFor(() => expect(api.startSession).toHaveBeenCalled());
    unmount();
    expect(presenceModule.endSessionBestEffort).toHaveBeenCalled();
  });
});
