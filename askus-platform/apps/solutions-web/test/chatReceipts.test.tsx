import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ChatMessage, Person } from '../src/api/chat';
import MessageBubble from '../src/chat/MessageBubble';
import { editableId, receipts } from '../src/chat/utils';

const at = (min: number) => new Date(Date.UTC(2026, 11, 24, 10, min)).toISOString();
const msg = (id: string, senderId: string, min: number, more: Partial<ChatMessage> = {}): ChatMessage =>
  ({ id, conversationId: 'c', senderId, senderName: senderId, kind: 'text', body: id, attachment: null, meta: null, createdAt: at(min), deleted: false, ...more });
const people = (...ids: string[]): Person[] => ids.map((id) => ({ id, name: id, role: 'Employee' }));
afterEach(cleanup);

describe('receipts', () => {
  const list = [msg('a', 'me', 1), msg('b', 'me', 2), msg('x', 'eli', 3), msg('c', 'me', 4)];
  const direct = (reads?: Record<string, string>) => receipts(list, { kind: 'direct', members: people('me', 'eli'), reads }, 'me');

  it('marks the newest message read, and the newest one still only sent', () => {
    expect(direct({ eli: at(3) })).toMatchObject({ b: { label: 'Seen' }, c: { label: 'Sent' } });
    expect(direct({ eli: at(5) })).toEqual({ c: { seen: true, label: 'Seen', names: ['eli'] } });
    expect(direct({})).toEqual({ c: { seen: false, label: 'Sent', names: [] } });
    expect(direct(undefined)).toEqual({}); // an API without receipts
  });
  it('counts who has seen it in a group', () => {
    const group = (reads: Record<string, string>) => receipts(list, { kind: 'group', members: people('me', 'eli', 'eve'), reads }, 'me').c.label;
    expect(group({ eli: at(5) })).toBe('Seen by 1 of 2');
    expect(group({ eli: at(5), eve: at(6) })).toBe('Seen by everyone');
  });
});

describe('editing', () => {
  it('is offered on your own last message only, for an hour', () => {
    const list = [msg('a', 'me', 1), msg('b', 'me', 2), msg('gone', 'me', 3, { deleted: true }), msg('x', 'eli', 4)];
    expect(editableId(list, 'me', Date.parse(at(61)))).toBe('b');
    expect(editableId(list, 'me', Date.parse(at(62)))).toBeNull();
  });
  it('saves with Enter and shows Edited', async () => {
    const onEdit = vi.fn().mockResolvedValue(true);
    const props = { meId: 'me', canDelete: false, onDelete: vi.fn(), showHeader: false, canEdit: true, onEdit };
    const { rerender } = render(<MessageBubble m={msg('helo', 'me', 1)} {...props} />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit message' }));
    const box = screen.getByRole('textbox', { name: 'Edit message' });
    fireEvent.change(box, { target: { value: 'hello' } });
    fireEvent.keyDown(box, { key: 'Enter', keyCode: 13 });
    await waitFor(() => expect(onEdit).toHaveBeenCalledWith(expect.objectContaining({ id: 'helo' }), 'hello'));
    await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull());
    rerender(<MessageBubble m={msg('hello', 'me', 1, { editedAt: at(2) })} {...props} />);
    expect(screen.getByText('Edited')).toBeTruthy();
  });
});
