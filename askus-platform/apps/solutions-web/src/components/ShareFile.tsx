import { Button, Space, message } from 'antd';
import { DownloadOutlined, FilePdfOutlined } from '@ant-design/icons';
import type { SentVia } from '../api/sent';

/** True where the browser can hand a file to WhatsApp, Mail and so on through its share sheet. */
export const canShareFile = (file: File) =>
  typeof navigator !== 'undefined' && typeof navigator.share === 'function' && !!navigator.canShare?.({ files: [file] });

export function downloadFile(file: File) {
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/**
 * Sends the PDF itself. A WhatsApp or email link can only carry text, so the file goes through the share sheet, or is
 * downloaded for staff to attach. The file is fetched before this shows: sharing must follow the click at once.
 */
export default function ShareFile({ file, text, onSent }: { file: File; text: string; onSent?: (via: SentVia) => void }) {
  const share = () => {
    navigator.share({ files: [file], text }).then(() => onSent?.('share')).catch((e) => {
      // Closing the share sheet is not a failure.
      if ((e as Error).name !== 'AbortError') { message.error('Could not share the file. Download it and attach it instead.'); }
    });
  };
  return (
    <Space wrap style={{ marginBottom: 8 }}>
      {canShareFile(file) && <Button type="primary" icon={<FilePdfOutlined />} onClick={share}>Send PDF file</Button>}
      <Button icon={<DownloadOutlined />} onClick={() => { downloadFile(file); onSent?.('download'); }}>Download PDF</Button>
    </Space>
  );
}
