import { describe, expect, it, vi, afterEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useLiveRefresh } from '../src/hooks/useLiveRefresh';

describe('dashboard counts stay live while the tab is open', () => {
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  it('calls the refresh function again on the interval', () => {
    vi.useFakeTimers();
    const fn = vi.fn();
    renderHook(() => useLiveRefresh(fn, 1000));
    expect(fn).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1000);
    expect(fn).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(2000);
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it('refreshes the moment the tab regains focus or becomes visible, not just on a timer', () => {
    vi.useFakeTimers();
    const fn = vi.fn();
    renderHook(() => useLiveRefresh(fn, 60_000));
    window.dispatchEvent(new Event('focus'));
    expect(fn).toHaveBeenCalledTimes(1);

    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('stops refreshing once the page is left (no leaked timers)', () => {
    vi.useFakeTimers();
    const fn = vi.fn();
    const { unmount } = renderHook(() => useLiveRefresh(fn, 1000));
    unmount();
    vi.advanceTimersByTime(5000);
    expect(fn).not.toHaveBeenCalled();
  });
});
