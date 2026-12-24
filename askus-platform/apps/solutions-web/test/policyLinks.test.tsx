import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Form } from 'antd';
import { MemoryRouter } from 'react-router-dom';
import PolicyLinkField from '../src/components/PolicyLinkField';
import PolicyLinks from '../src/components/PolicyLinks';
import { api } from '../src/api/mockApi';
import type { PolicySummary, Ticket } from '../src/types';

vi.mock('../src/api/mockApi', () => ({ api: { policyLookup: vi.fn() } }));
const navigate = vi.fn();
vi.mock('react-router-dom', async (orig) => ({ ...(await orig<typeof import('react-router-dom')>()), useNavigate: () => navigate }));
beforeEach(() => { vi.mocked(api.policyLookup).mockReset(); navigate.mockReset(); });
afterEach(cleanup);

const policy = (n: number, state: PolicySummary['state']): PolicySummary => ({
  ticketId: `t${n}`, ticketNumber: `TKT-${n}`, status: 'Closed', vehicleRegNo: 'TN38CL6129', vehicleName: 'Honda Shine', customerName: 'Mani',
  insurer: 'Acko', policyNumber: `P${n}`, startDate: '2026-01-01', expiryDate: '2026-12-31', state, canOpen: true,
});
let form: ReturnType<typeof Form.useForm>[0];
function Host({ required = true, initial = {} }: { required?: boolean; initial?: object }) {
  [form] = Form.useForm();
  return <Form form={form} initialValues={initial}><PolicyLinkField required={required} /></Form>;
}
const type = (v: string) => fireEvent.change(screen.getByLabelText('Vehicle No.'), { target: { value: v } });

describe('choosing the policy by vehicle number', () => {
  it('links the first one found by itself and lets another be picked', async () => {
    vi.mocked(api.policyLookup).mockResolvedValue([policy(2, 'active'), policy(1, 'expired')]);
    render(<Host />);
    type('tn 38 cl 6129');
    await waitFor(() => expect(form.getFieldValue('linkedTicketId')).toBe('t2'));
    expect(api.policyLookup).toHaveBeenCalledWith('TN38CL6129');
    fireEvent.click(screen.getAllByRole('radio')[1]);
    expect(form.getFieldValue('linkedTicketId')).toBe('t1');
    type('TN38CL612'); // correcting the number drops the choice made for the earlier one
    expect(form.getFieldValue('linkedTicketId')).toBeUndefined();
  });
  it('keeps the policy already saved on the work item', async () => {
    vi.mocked(api.policyLookup).mockResolvedValue([policy(2, 'active'), policy(1, 'expired')]);
    render(<Host initial={{ vehicleRegNo: 'TN38CL6129', linkedTicketId: 't1' }} />);
    await screen.findByText(/TKT-1/);
    expect(form.getFieldValue('linkedTicketId')).toBe('t1');
  });
  it('says when nothing is insured with us', async () => {
    vi.mocked(api.policyLookup).mockResolvedValue([]);
    render(<Host />);
    type('TN99ZZ9999');
    expect(await screen.findByText('No insurance work item found for this vehicle.')).toBeTruthy();
  });
});

describe('the links beside a work item', () => {
  const show = (t: Partial<Ticket>, canCreate = true) => render(<MemoryRouter><PolicyLinks ticket={{ id: 'p1', vehicleRegNo: 'TN38CL6129', ...t } as Ticket} canCreate={canCreate} /></MemoryRouter>);
  it('lists what was raised on an insurance item and starts a new one with its vehicle', () => {
    show({ ticketType: 'Insurance', linkedRequests: [{ id: 'c1', ticketNumber: 'TKT-9', status: 'Open', createdAt: '2026-12-01', assignedToName: 'Eve', category: 'Claim', summary: 'Dent', canOpen: true, otherPolicy: null }] });
    fireEvent.click(screen.getByRole('button', { name: 'TKT-9' }));
    expect(navigate).toHaveBeenLastCalledWith('/tickets/c1');
    fireEvent.click(screen.getByRole('button', { name: /Endorsement/ }));
    expect(navigate).toHaveBeenLastCalledWith('/tickets/new?type=Support&about=Endorsement', { state: { vehicleRegNo: 'TN38CL6129', linkedTicketId: 'p1' } });
  });
  it('opens the policy from a claim only when the person may see it', () => {
    show({ ticketType: 'Support', linkedPolicy: { ...policy(1, 'active'), canOpen: false } });
    expect(screen.getByText(/TKT-1/)).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });
});
