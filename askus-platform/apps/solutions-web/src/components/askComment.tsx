import { Input, Modal } from 'antd';

/** Asks for the comment of a stage move (required unless `optional`). Resolves with it ('' if left empty), or null if cancelled. */
export function askComment(title: string, maxLength = 500, optional = false, okText = 'Move', hint = 'Comment'): Promise<string | null> {
  return new Promise((resolve) => {
    let text = '';
    const modal = Modal.confirm({
      title,
      okText,
      okButtonProps: { disabled: !optional },
      content: (
        <Input.TextArea autoFocus rows={3} maxLength={maxLength} placeholder={`${hint} (${optional ? 'optional' : 'required'})`}
          onChange={(e) => { text = e.target.value.trim(); modal.update({ okButtonProps: { disabled: !optional && !text } }); }} />
      ),
      onOk: () => resolve(text),
      onCancel: () => resolve(null),
    });
  });
}
