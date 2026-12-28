import { Input, Modal, Select } from 'antd';

export const LOST_REASONS = ['Price too high', 'Bought from someone else', 'Not interested now', 'Vehicle sold', 'Customer does not answer', 'Other'];

/** Why the customer did not go ahead. Resolves with the comment to save, or null if cancelled. */
export function askLost(number: string): Promise<string | null> {
  return new Promise((resolve) => {
    let reason = '';
    let note = '';
    const modal = Modal.confirm({
      title: `Mark ${number} as Lost`,
      okText: 'Mark as Lost',
      okButtonProps: { disabled: true },
      content: (
        <div style={{ display: 'grid', gap: 10 }}>
          <div>The customer is not going ahead. No payment is needed, and no more reminders are sent. It can be reopened later.</div>
          <Select aria-label="Reason" placeholder="Why did they not go ahead?" options={LOST_REASONS.map((r) => ({ value: r, label: r }))}
            onChange={(v: string) => { reason = v; check(); }} />
          <Input.TextArea aria-label="More details" rows={2} maxLength={500} placeholder="More details (required for Other)" onChange={(e) => { note = e.target.value.trim(); check(); }} />
        </div>
      ),
      onOk: () => resolve([reason === 'Other' ? '' : reason, note].filter(Boolean).join(': ')),
      onCancel: () => resolve(null),
    });
    const check = () => modal.update({ okButtonProps: { disabled: !reason || (reason === 'Other' && !note) } });
  });
}
