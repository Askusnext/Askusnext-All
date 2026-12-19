import { BadRequestException } from '@nestjs/common';
import { missingNewPolicy, parseNewPolicy } from '../src/solutions/new-policy';

const full = {
  insurer: 'IFFCO Tokio', policyNumber: 'P1', coverType: 'Comprehensive', startDate: '2026-12-20', expiryDate: '2027-12-19',
  idv: 500000, ncbPercent: 20, netPremium: 10000, gst: 1800, totalPremium: 11800, internalNotes: 'Policy copy checked',
};

describe('new policy details', () => {
  it('has nothing missing when every field is filled', () => {
    expect(missingNewPolicy(parseNewPolicy(full))).toEqual([]);
  });
  it('lists what is still empty, so closing can be refused', () => {
    expect(missingNewPolicy(null)).toContain('Policy number');
    expect(missingNewPolicy(parseNewPolicy({ ...full, policyNumber: '  ', gst: '' }))).toEqual(['Policy number', 'GST']);
  });
  it('needs internal notes, and ignores blank ones', () => {
    expect(missingNewPolicy(parseNewPolicy({ ...full, internalNotes: '   ' }))).toEqual(['Internal notes']);
  });
  it('does not ask for an IDV on Third Party', () => {
    expect(missingNewPolicy(parseNewPolicy({ ...full, coverType: 'Third Party', idv: undefined }))).toEqual([]);
    expect(missingNewPolicy(parseNewPolicy({ ...full, idv: undefined }))).toEqual(['IDV']);
  });
  it('accepts zero for NCB and refuses bad values', () => {
    expect(missingNewPolicy(parseNewPolicy({ ...full, ncbPercent: 0 }))).toEqual([]);
    expect(() => parseNewPolicy({ ...full, netPremium: -1 })).toThrow(BadRequestException);
    expect(() => parseNewPolicy({ ...full, startDate: 'soon' })).toThrow(BadRequestException);
    expect(() => parseNewPolicy({ ...full, expiryDate: '2026-12-01' })).toThrow(BadRequestException);
  });
});
