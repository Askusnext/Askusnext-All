/** What an online payment sets off: the work item starts, the owner is told, the customer gets a receipt. */
import { customerReceipt, rowOfLink, staffAlert, statusAfterPayment } from '../src/solutions/payment-automation';
import { ticketOfLink } from '../src/solutions/quotation-payment.service';

describe('status after the first payment', () => {
  it('starts an untouched insurance item', () => {
    expect(statusAfterPayment('Open', 'Insurance')).toBe('InProgress');
    expect(statusAfterPayment('Open', 'NewInsurance')).toBe('InProgress');
  });
  it('leaves anything a person has already moved, and other kinds of work, alone', () => {
    for (const s of ['InProgress', 'AwaitingResponse', 'Resolved', 'Closed', 'Reopened']) expect(statusAfterPayment(s, 'Insurance')).toBeNull();
    expect(statusAfterPayment('Open', 'Loans')).toBeNull();
    expect(statusAfterPayment('Open', 'General')).toBeNull();
  });
});

describe('the quotation row of a payment link', () => {
  const id = '19d737a2-c4f2-464b-ac49-836d0c781b97';
  const link = (row: number) => `q-${id.replace(/-/g, '')}-${row}-abc123`;
  it('reads the row back out of the link id', () => {
    expect(rowOfLink(link(0))).toBe(0);
    expect(rowOfLink(link(11))).toBe(11);
    expect(ticketOfLink(link(3))).toBe(id);
  });
  it('gives nothing for an id that is not one of ours', () => {
    expect(rowOfLink('something-else')).toBeNull();
    expect(rowOfLink('q-xyz-1-abc123')).toBeNull();
  });
});

describe('the messages', () => {
  it('gives the customer a receipt with the amount, insurer and reference', () => {
    const t = customerReceipt({ name: 'Priya', amount: 12803, insurer: 'New India Assurance', ticketNumber: 'TKT-1', transactionId: 'T9' });
    expect(t).toContain('₹12,803');
    expect(t).toContain('New India Assurance');
    expect(t).toContain('TKT-1');
  });
  it('tells the owner to issue the policy on a first payment', () => {
    const a = staffAlert({ ticketNumber: 'TKT-1', customerName: 'Priya', amount: 9108, insurer: 'National', transactionId: 'T9', duplicate: false });
    expect(a.subject).toBe('Payment received: TKT-1');
    expect(a.text).toContain('issue the policy');
  });
  it('warns of a possible double payment on a second one', () => {
    const a = staffAlert({ ticketNumber: 'TKT-1', customerName: 'Priya', amount: 9108, transactionId: 'T10', duplicate: true });
    expect(a.subject).toContain('Check');
    expect(a.text).toContain('double payment');
  });
});
