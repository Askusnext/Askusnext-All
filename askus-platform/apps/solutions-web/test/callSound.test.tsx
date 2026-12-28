// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { Sound } from '../src/chat/CallOverlay';

vi.mock('../src/chat/ChatProvider', () => ({ useChat: vi.fn() }));
vi.mock('../src/chat/AddToCall', () => ({ default: () => null }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const track = (kind: string, id: string) => ({ kind, id }) as MediaStreamTrack;
class Stream { constructor(readonly tracks: MediaStreamTrack[]) {} getAudioTracks() { return this.tracks.filter((t) => t.kind === 'audio'); } getVideoTracks() { return this.tracks.filter((t) => t.kind === 'video'); } }

it('plays a person without their (empty) picture line, and tries again at a click when the browser blocked it', async () => {
  vi.stubGlobal('MediaStream', Stream);
  const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockRejectedValueOnce(new Error('NotAllowedError')).mockResolvedValue(undefined);
  // The voice arrives after the picture line: the same stream object, one track more.
  const tracks = [track('video', 'v')];
  const stream = new Stream(tracks) as unknown as MediaStream;
  const { container, rerender } = render(<Sound stream={stream} />);
  expect(play).not.toHaveBeenCalled();
  tracks.push(track('audio', 'a'));
  rerender(<Sound stream={stream} />);
  const heard = container.querySelector('audio')!.srcObject as unknown as Stream;
  expect([heard.getAudioTracks().length, heard.getVideoTracks().length]).toEqual([1, 0]);
  expect(play).toHaveBeenCalledTimes(1);
  await Promise.resolve();
  window.dispatchEvent(new Event('pointerdown'));
  expect(play).toHaveBeenCalledTimes(2);
  await new Promise((r) => setTimeout(r));
  window.dispatchEvent(new Event('pointerdown'));
  expect(play).toHaveBeenCalledTimes(2);
});
