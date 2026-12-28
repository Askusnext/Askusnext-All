import { Modal } from 'antd';

/** Set by the server when someone else changed the same detail while this person had the work item open. */
export const isEditConflict = (e: unknown) => (e as { code?: string } | null)?.code === 'EDIT_CONFLICT';

/**
 * Saves; if someone else changed the same details meanwhile, says who and what, and lets the person choose. What they
 * typed stays on the screen either way. `send` gets true once they chose to replace the other person's details.
 */
export async function saveOver<T>(send: (overwrite: boolean) => Promise<T>): Promise<T> {
  try {
    return await send(false);
  } catch (e) {
    if (!isEditConflict(e)) throw e;
    const replace = await new Promise<boolean>((resolve) => {
      Modal.confirm({
        title: 'Someone else changed this too', content: `${(e as Error).message} Everything else they filled in is kept.`,
        okText: 'Save mine over theirs', cancelText: 'Do not save', onOk: () => resolve(true), onCancel: () => resolve(false),
      });
    });
    if (!replace) throw new Error('Not saved. What you typed is still here; open the work item again to see their details.');
    return send(true);
  }
}
