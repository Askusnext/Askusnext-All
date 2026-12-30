'use client';
import { useRouter } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { useSave } from './shop';
import type { ApprovalKind } from './types';
import { Button, Dialog, Field, Input } from './ui';

/** Opens when the server says a thing needs someone's yes. The same form is sent as a request instead of being saved. */
export function AskApproval({ kind, reason, body, close, sent }: { kind: ApprovalKind; reason: string; body: object; close: () => void; sent?: () => void }) {
  const router = useRouter();
  const [clientId] = useState(() => crypto.randomUUID());
  const [note, setNote] = useState('');
  const ask = useSave<void>((_, call) => call('POST', '/approvals', { clientId, kind, note, ...body }), { say: 'Sent for approval', then: () => { close(); if (sent) sent(); else router.push('/app/approvals'); } });
  return <Dialog title="This needs approval" onClose={close}><form className="space-y-4" onSubmit={(e: FormEvent) => { e.preventDefault(); e.stopPropagation(); ask.mutate(); }}>
    <p>{reason}</p><p className="text-muted">{kind === 'BILL_CANCEL' ? 'Nothing changes until it is approved.' : 'It is sent just as you filled it in. Nothing is saved until it is approved.'}</p>
    <Field label="Why is it needed?"><Input autoFocus maxLength={300} placeholder="Regular customer, bought ten" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
    <div className="flex gap-2"><Button type="submit" busy={ask.isPending}>Ask for approval</Button><Button tone="plain" onClick={close}>Go back</Button></div></form></Dialog>;
}
