import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { useTicket } from '../src/hooks';
import { api } from '../src/api/mockApi';

vi.mock('../src/api/mockApi', () => ({ api: { getTicketById: vi.fn() } }));
afterEach(cleanup);

describe('useTicket', () => {
  it('shows loading for a new work item, not while refreshing the one on screen', async () => {
    vi.mocked(api.getTicketById).mockImplementation(async (id: string) => ({ id }) as never);
    const seen: boolean[] = [];
    const { result, rerender } = renderHook(({ id }) => { const r = useTicket(id); seen.push(r.loading); return r; }, { initialProps: { id: 'a' } });
    await waitFor(() => expect(result.current.loading).toBe(false));
    seen.length = 0;
    await act(() => result.current.refetch());
    expect(seen).not.toContain(true);
    rerender({ id: 'b' });
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.ticket?.id).toBe('b'));
  });
});
