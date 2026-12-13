// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import ShareFile from '../src/components/ShareFile';

const file = new File(['%PDF-'], 'Insurance_Quotation_TN.pdf', { type: 'application/pdf' });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('sending the quotation PDF itself', () => {
  it('hands the file and message to the share sheet where the browser can', () => {
    const share = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { share, canShare: () => true });
    render(<ShareFile file={file} text="Dear Customer" />);
    fireEvent.click(screen.getByRole('button', { name: /Send PDF file/ }));
    expect(share).toHaveBeenCalledWith({ files: [file], text: 'Dear Customer' });
  });

  it('still offers the download where it cannot', () => {
    vi.stubGlobal('navigator', {});
    render(<ShareFile file={file} text="x" />);
    expect(screen.queryByRole('button', { name: /Send PDF file/ })).toBeNull();
    expect(screen.getByRole('button', { name: /Download PDF/ })).toBeTruthy();
  });
});
