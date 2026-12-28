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
});
