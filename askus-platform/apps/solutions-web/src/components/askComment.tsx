import { Input, Modal } from 'antd';

/** Asks for the comment that every stage move needs. Resolves with it, or with null if the move is cancelled. */
export function askComment(title: string, maxLength = 500): Promise<string | null> {
  return new Promise((resolve) => {
    let text = '';
    const modal = Modal.confirm({
      title,
      okText: 'Move',
      okButtonProps: { disabled: true },
      content: (
        <Input.TextArea autoFocus rows={3} maxLength={maxLength} placeholder="Comment (required)"
          onChange={(e) => { text = e.target.value.trim(); modal.update({ okButtonProps: { disabled: !text } }); }} />
      ),
      onOk: () => resolve(text),
      onCancel: () => resolve(null),
    });
  });
}
