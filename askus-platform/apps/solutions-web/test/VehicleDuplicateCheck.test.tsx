import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import VehicleDuplicateCheck from '../src/components/VehicleDuplicateCheck';
import { api } from '../src/api/mockApi';

vi.mock('../src/api/mockApi', () => ({ api: { vehicleCheck: vi.fn() } }));

const navigate = vi.fn();
vi.mock('react-router-dom', async (orig) => ({ ...(await orig<typeof import('react-router-dom')>()), useNavigate: () => navigate }));

beforeEach(() => { vi.useFakeTimers(); vi.mocked(api.vehicleCheck).mockReset(); navigate.mockReset(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

const flush = async () => { await act(async () => { await vi.runAllTimersAsync(); }); };

describe('vehicle duplicate check', () => {
  it('shows nothing for a short or unmatched registration number', async () => {
    vi.mocked(api.vehicleCheck).mockResolvedValue(null);
    render(<MemoryRouter><VehicleDuplicateCheck regNo="TN3" /></MemoryRouter>);
    await flush();
    expect(api.vehicleCheck).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('offers to open the existing work item once a match comes back, ignoring spaces and case', async () => {
    vi.mocked(api.vehicleCheck).mockResolvedValue({ exists: true, recent: true, ticketId: 't-9', ticketNumber: 'TKT-0009', customerName: 'Mani', createdByName: 'Eve', canOpen: true });
    render(<MemoryRouter><VehicleDuplicateCheck regNo="tn 38-cl 6129" /></MemoryRouter>);
    await flush();
    expect(api.vehicleCheck).toHaveBeenCalledWith('TN38CL6129');
    expect(screen.getByText(/already has a work item from the last 9 months \(TKT-0009\)/)).toBeTruthy();
    expect(screen.getByText('Mani')).toBeTruthy();
    expect(screen.getByText('Eve')).toBeTruthy();
    expect(screen.getByRole('alert').className).toContain('ant-alert-success'); // green
    fireEvent.click(screen.getByRole('button', { name: 'Open TKT-0009' }));
    expect(navigate).toHaveBeenCalledWith('/tickets/t-9');
  });

  it('has no Open button for a work item this person may not open, and no details when the server gives none', async () => {
    vi.mocked(api.vehicleCheck).mockResolvedValueOnce({ exists: true, recent: true, ticketId: 't-9', ticketNumber: 'TKT-0009', customerName: 'Mani', canOpen: false });
    const { rerender } = render(<MemoryRouter><VehicleDuplicateCheck regNo="TN38CL6129" /></MemoryRouter>);
    await flush();
    expect(screen.getByText('Mani')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
    vi.mocked(api.vehicleCheck).mockResolvedValueOnce({ exists: true, recent: true });
    rerender(<MemoryRouter><VehicleDuplicateCheck regNo="TN38CL6130" /></MemoryRouter>);
    await flush();
    expect(screen.getByRole('alert').textContent).toBe('This vehicle already has a work item. Please contact the Askus team.');
  });

  it('only checks once typing settles, and drops a stale answer that arrives after a newer one', async () => {
    let resolveFirst!: (v: unknown) => void;
    vi.mocked(api.vehicleCheck).mockImplementationOnce(() => new Promise((r) => { resolveFirst = r; }));
    const { rerender } = render(<MemoryRouter><VehicleDuplicateCheck regNo="TN38CL612" /></MemoryRouter>);
    await act(async () => { await vi.advanceTimersByTimeAsync(400); });
    expect(api.vehicleCheck).toHaveBeenCalledTimes(1);

    vi.mocked(api.vehicleCheck).mockResolvedValueOnce(null);
    rerender(<MemoryRouter><VehicleDuplicateCheck regNo="TN38CL6129" /></MemoryRouter>);
    await flush();
    resolveFirst({ ticketId: 'stale', ticketNumber: 'TKT-0001' });
    await flush();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says when the check failed instead of looking like there is no work item, and checks again on request', async () => {
    vi.mocked(api.vehicleCheck).mockRejectedValueOnce(new Error('offline'));
    render(<MemoryRouter><VehicleDuplicateCheck regNo="TN38CL6129" /></MemoryRouter>);
    await flush();
    expect(screen.getByText(/Could not check whether this vehicle/)).toBeTruthy();
    vi.mocked(api.vehicleCheck).mockResolvedValueOnce({ exists: true, recent: true, ticketId: 't-9', ticketNumber: 'TKT-0009', canOpen: true });
    fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
    await flush();
    expect(screen.getByText(/TKT-0009\)/)).toBeTruthy();
    expect(screen.queryByText(/Could not check/)).toBeNull();
  });
});
