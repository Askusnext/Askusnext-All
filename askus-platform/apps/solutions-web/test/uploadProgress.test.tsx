import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import UploadProgress from '../src/components/UploadProgress';
import { activeUploads, putFile, trackUpload } from '../src/lib/uploadProgress';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.runAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); cleanup(); });

/** An upload the test moves along by hand. */
const start = (name: string) => {
  let report!: (pct: number) => void, finish!: () => void, fail!: (e: Error) => void;
  let done!: Promise<unknown>;
  act(() => { done = trackUpload(name, (p) => { report = p; return new Promise<void>((res, rej) => { finish = res; fail = rej; }); }); });
  done.catch(() => undefined);
  return { done, report: (n: number) => act(() => report(n)), finish: () => act(async () => { finish(); await done; }), fail: () => act(async () => { fail(new Error('No connection')); await done.catch(() => undefined); }) };
};

describe('upload alert', () => {
  it('shows from the start of an upload until it is saved', async () => {
    render(<UploadProgress />);
    expect(screen.queryByRole('alert')).toBeNull();
    const up = start('rc.pdf');
    expect(screen.getByText('Uploading…')).toBeTruthy();
    expect(screen.getByText('rc.pdf')).toBeTruthy();
    up.report(41.6);
    expect(screen.getByText('42%')).toBeTruthy();
    // Sent, but the server has not saved it yet.
    up.report(100);
    expect(screen.getByText('Saving…')).toBeTruthy();
    await up.finish();
    act(() => { vi.runAllTimers(); });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('stays open between files sent one after another, and goes at once when one fails', async () => {
    render(<UploadProgress />);
    await start('a.jpg').finish();
    expect(screen.getByRole('alert')).toBeTruthy();
    const b = start('b.jpg');
    act(() => { vi.runAllTimers(); });
    expect(activeUploads().map((u) => u.name)).toEqual(['b.jpg']);
    await b.fail();
    expect(screen.queryByRole('alert')).toBeNull();
    await expect(b.done).rejects.toThrow('No connection');
  });

  it('reports what the storage refuses', async () => {
    class Xhr { upload = {} as { onprogress?: (e: object) => void }; status = 403; statusText = ''; responseText = 'no'; onload?: () => void; open() {} setRequestHeader() {} getResponseHeader() { return null; }
      send() { this.upload.onprogress?.({ lengthComputable: true, loaded: 1, total: 2 }); this.onload?.(); } }
    vi.stubGlobal('XMLHttpRequest', Xhr);
    const seen: number[] = [];
    await expect(putFile('https://s', new File(['x'], 'x.pdf'), 'application/pdf', (p) => seen.push(p), 'Could not upload x.pdf')).rejects.toThrow('Could not upload x.pdf');
    expect(seen).toEqual([50]);
  });
});
