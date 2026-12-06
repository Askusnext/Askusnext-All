import { describe, expect, it } from 'vitest';
import { attachmentMime, checkAttachment } from '../src/api/chat';
import { callLine, conversationName, dayLabel, formatDuration, previewOf } from '../src/chat/utils';

const file = (name: string, size: number, type = '') => ({ name, size, type });
const MB = 1024 * 1024;

describe('what can be shared in a chat', () => {
  it('accepts pictures, videos, PDF and Word files', () => {
    for (const f of [file('a.jpg', 1000, 'image/jpeg'), file('a.PNG', 1000), file('a.webp', 1000), file('a.gif', 1000), file('v.mp4', 5 * MB, 'video/mp4'), file('v.webm', 1000), file('v.mov', 1000), file('d.pdf', 1000, 'application/pdf'), file('d.doc', 1000), file('d.docx', 1000)]) {
      expect(checkAttachment(f), f.name).toBeNull();
    }
  });

  it('uses the extension when the browser gives no type', () => {
    expect(attachmentMime(file('report.docx', 1))).toBe('application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    expect(attachmentMime(file('x.mov', 1, ''))).toBe('video/quicktime');
  });

  it('refuses other types, empty files and ones over the limit for their kind', () => {
    expect(checkAttachment(file('run.exe', 100, 'application/x-msdownload'))).toMatch(/Only pictures/);
    expect(checkAttachment(file('notes.txt', 100, 'text/plain'))).toMatch(/Only pictures/);
    expect(checkAttachment(file('a.jpg', 0, 'image/jpeg'))).toMatch(/empty/);
    expect(checkAttachment(file('a.jpg', 15 * MB + 1, 'image/jpeg'))).toMatch(/15 MB/);
    expect(checkAttachment(file('a.pdf', 25 * MB + 1, 'application/pdf'))).toMatch(/25 MB/);
    expect(checkAttachment(file('v.mp4', 100 * MB + 1, 'video/mp4'))).toMatch(/100 MB/);
    expect(checkAttachment(file('v.mp4', 100 * MB, 'video/mp4'))).toBeNull();
  });
});

describe('chat display helpers', () => {
  const direct = { id: 'c', kind: 'direct', title: null, createdById: 'a', members: [{ id: 'a', name: 'Asha', role: 'Admin' }, { id: 'b', name: 'Bala', role: 'Employee' }], lastMessage: null, unread: 0, lastMessageAt: '', activeCall: null } as const;
  it('names a one-to-one chat after the other person', () => {
    expect(conversationName(direct as never, 'a')).toBe('Bala');
    expect(conversationName(direct as never, 'b')).toBe('Asha');
    expect(conversationName({ ...direct, kind: 'group', title: 'Ops' } as never, 'a')).toBe('Ops');
  });
  it('formats call lines', () => {
    const m = (status: string, startedById = 'a', durationSec = 723, mode = 'video') => ({ kind: 'call', meta: { mode, status, durationSec, startedById } }) as never;
    expect(callLine(m('ended'), 'a')).toBe('Video call · 12m 03s');
    expect(callLine(m('missed'), 'b')).toBe('Missed video call');
    expect(callLine(m('missed'), 'a')).toBe('Video call · no answer');
    expect(callLine(m('ended', 'a', 65, 'audio'), 'b')).toBe('Voice call · 1m 05s');
    expect(formatDuration(3725)).toBe('1h 02m 05s');
  });
  it('previews the last entry', () => {
    const base = { id: 'm', conversationId: 'c', senderId: 'a', senderName: 'Asha', kind: 'text', body: 'hi', attachment: null, meta: null, createdAt: '', deleted: false };
    expect(previewOf(base as never, 'a')).toBe('You: hi');
    expect(previewOf({ ...base, kind: 'file', body: null, attachment: { fileName: 'x.pdf', size: 1, contentType: 'application/pdf', kind: 'file' } } as never, 'b')).toBe('x.pdf');
    expect(previewOf({ ...base, deleted: true } as never, 'a')).toBe('Message deleted');
    expect(previewOf(null)).toBe('No messages yet');
  });
  it('labels days', () => {
    const now = new Date('2026-12-07T10:00:00');
    expect(dayLabel('2026-12-07T01:00:00', now)).toBe('Today');
    expect(dayLabel('2026-12-06T23:00:00', now)).toBe('Yesterday');
  });
});
