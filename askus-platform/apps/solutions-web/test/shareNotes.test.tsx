// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import ShareLink from '../src/components/ShareLink';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('noting what was sent', () => {
  it('says which app was opened, and a copy only once it worked', async () => {
    vi.stubGlobal('open', vi.fn());
    const writeText = vi.fn().mockRejectedValueOnce(new Error('blocked')).mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const onSent = vi.fn();
    render(<ShareLink url="https://x.in/q" text="Hello" subject="s" mobile="9000000001" onSent={onSent} />);
    fireEvent.click(screen.getByRole('button', { name: /WhatsApp/ }));
    expect(onSent).toHaveBeenLastCalledWith('whatsapp');
    fireEvent.click(screen.getByRole('button', { name: /Copy link/ }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(onSent).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: /Copy link/ }));
    await waitFor(() => expect(onSent).toHaveBeenLastCalledWith('copy_link'));
  });
});
