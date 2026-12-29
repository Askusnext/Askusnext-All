import { describe, expect, it } from 'vitest';
import { calcQuote, quotePremium, toCurrentRow, withTpAddons } from '../src/lib/quotes';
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

  it('works the TP add-ons out from the GVW, so the total matches the insurer without typing them in', () => {
    const row: QuoteRow = { insurer: 'Test Insurer', odPremium: 3367, tpPremium: 27361 };
    for (const gvw of ['9950', '9,950 kg']) expect(calcQuote(withTpAddons(row, true, gvw), false, true)).toMatchObject({ policyAmount: 32725 });
    // Exactly the set rate, another vehicle's rate, no usable GVW or not a goods vehicle: nothing is split off.
    expect(withTpAddons({ ...row, tpPremium: 27186 }, true, '9950').addons).toBeUndefined();
    expect(withTpAddons(row, true, '7500').addons).toBeUndefined();
    expect(withTpAddons(row, true, '25000').addons).toBeUndefined();
    expect(withTpAddons(row, true, '').addons).toBeUndefined();
    expect(withTpAddons(row, false, '9950').addons).toBeUndefined();
    // Worked out afresh on reopening, so a changed TP or GVW is followed.
    expect(toCurrentRow(withTpAddons(row, true, '9950'))).not.toHaveProperty('addons');
  });
});
