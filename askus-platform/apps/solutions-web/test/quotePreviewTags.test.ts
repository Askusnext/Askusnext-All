import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JS module used by the Cloudflare worker
import { quotationPreviewTags } from '../worker/og.js';

const token = 'abc-123.1800000000.sig_ok-1';
describe('quotation link preview tags', () => {
  it('points the preview image at the API picture for that link', () => {
    const t = quotationPreviewTags(`https://askussolutions.in/q/${token}?open=2`, 'https://api.example.com/api/');
    expect(t).toContain(`content="https://api.example.com/api/public/quotations/${token}/preview.png"`);
    expect(t).toContain('summary_large_image');
    expect(t).toContain(`content="https://askussolutions.in/q/${token}"`);
  });
  it('adds nothing for other pages, a bad token, or when no API address is set', () => {
    expect(quotationPreviewTags('https://askussolutions.in/home', 'https://api.example.com/api')).toBeNull();
    expect(quotationPreviewTags('https://askussolutions.in/q/not-a-token', 'https://api.example.com/api')).toBeNull();
    expect(quotationPreviewTags(`https://askussolutions.in/q/${token}`, '')).toBeNull();
  });
});
