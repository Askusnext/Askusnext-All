import { describe, expect, it } from 'vitest';
import { calcQuote, quotePremium } from '../src/lib/quotes';
import type { QuoteRow } from '../src/types';

describe('a Goods Carrying commercial vehicle\'s GST', () => {
  it('taxes its TP premium at the lower rate; OD stays at the usual one', () => {
    expect(quotePremium({ odPremium: 3367, tpPremium: 27361 })).toMatchObject({ gst: 5531 });
    expect(quotePremium({ odPremium: 3367, tpPremium: 27361 }, true)).toMatchObject({ gst: 1974, total: 32702 });
  });

  it('is only applied when the quote is marked as Goods Carrying', () => {
    const row: QuoteRow = { insurer: 'Digit', odPremium: 1000, tpPremium: 1000, odCommissionPct: 50, tpCommissionPct: 50 };
    expect(calcQuote(row)).toMatchObject({ policyAmount: 2360 });
    expect(calcQuote(row, false, true)).toMatchObject({ policyAmount: 2230 });
  });

  it('keeps Legal Liability to Paid Driver and NFPP Liability (entered as TP add-ons) at the usual rate, not the lower one', () => {
    const gcv: QuoteRow = {
      insurer: 'Test Insurer', odPremium: 3367, tpPremium: 27361,
      addons: [{ label: 'Legal Liability to Paid Driver', amount: 100, side: 'TP' }, { label: 'NFPP Liability', amount: 75, side: 'TP' }],
    };
    expect(quotePremium(gcv, true)).toMatchObject({ gst: 1997, total: 32725 });
  });
});
