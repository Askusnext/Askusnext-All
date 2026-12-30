import { Button, Tag, Upload, message } from 'antd';
import { DeleteOutlined, UploadOutlined } from '@ant-design/icons';
import type { Ticket } from '../types';
import { api } from '../api/mockApi';
import { FILE_KIND_LABEL, MAX_FILE_BYTES, openWorkItemFile, uploadWorkItemFile, type WorkItemFileKind } from '../api/workItemFiles';
import { EXCEL_ACCEPT } from '../lib/fileTypes';

/** The files of one kind on this work item, with an upload button. They are saved at once, apart from the form. */
export default function DocBox({ ticket, kind, onChanged, hint, short }: { ticket: Ticket; kind: WorkItemFileKind; onChanged: () => void; hint?: string; short?: boolean }) {
  const docs = ticket.documents.filter((d) => d.type === kind);
  const add = async (file: File) => {
    if (file.size > MAX_FILE_BYTES) { message.error(`${file.name} is larger than 10 MB`); return; }
    try { await uploadWorkItemFile(ticket.id, file, kind); message.success(`${FILE_KIND_LABEL[kind]} uploaded`); onChanged(); }
    catch (e) { message.error(e instanceof Error ? e.message : 'Upload failed'); }
  };
  const open = (d: Ticket['documents'][number]) => {
    if (d.fileUrl) { window.open(d.fileUrl, '_blank', 'noopener'); return; }
    openWorkItemFile(ticket.id, d.id).catch((e) => message.error((e as Error).message || 'Could not open the file'));
  };
  return (
    <div>
      {docs.map((d) => (
        <div key={d.id} style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
          <Tag color="green">Uploaded</Tag>
          <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{d.fileName}</span>
          <Button size="small" disabled={false} onClick={() => open(d)}>View</Button>
          <Button size="small" danger icon={<DeleteOutlined />} onClick={async () => {
            try { await api.deleteDocument(ticket.id, d.id); onChanged(); } catch (e) { message.error(e instanceof Error ? e.message : 'Could not delete the file'); }
          }} />
        </div>
      ))}
      <Upload showUploadList={false} accept={`.pdf,.jpg,.jpeg,.png,${EXCEL_ACCEPT}`} beforeUpload={(f) => { void add(f); return false; }}>
        <Button icon={<UploadOutlined />}>{docs.length ? 'Add another file' : short ? (kind === 'PolicyCopy' ? 'Upload policy copy' : 'Upload screenshot') : `Upload ${FILE_KIND_LABEL[kind]}`}</Button>
      </Upload>
      {hint !== '' && <div style={{ fontSize: 12, color: '#64748b', marginTop: 2 }}>{hint ?? 'PDF, JPG, PNG or Excel, up to 10 MB'}</div>}
    </div>
  );
}

