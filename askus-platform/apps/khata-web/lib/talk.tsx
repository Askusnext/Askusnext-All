import type { ReactNode } from 'react';
import { when } from './bell';
import type { TicketMessage } from './types';
import { cx } from './ui';

/** The messages of a support ticket, theirs and ours. */
export function Talk({ messages, mine, file }: { messages: TicketMessage[]; mine: 'shop' | 'support'; file: (id: string) => ReactNode }) {
  return <ol className="space-y-3">{messages.map((m) => { const own = (mine === 'support') === m.fromSupport; return <li key={m.id} className={cx('w-fit max-w-[85%] rounded-xl px-4 py-2.5', own ? 'ml-auto bg-petrol-soft' : 'bg-paper')}><p className="break-words whitespace-pre-wrap">{m.text}</p>{m.fileId && <div className="mt-2">{file(m.fileId)}</div>}<p className="mt-1 text-sm text-muted">{m.fromSupport ? 'Askus' : m.byName ?? 'Shop'}, {when(m.createdAt)}</p></li>; })}</ol>;
}
