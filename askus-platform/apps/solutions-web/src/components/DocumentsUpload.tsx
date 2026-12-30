import { Button, Form, Upload, message } from 'antd';
import { UploadOutlined } from '@ant-design/icons';
import type { UploadFile } from 'antd/es/upload/interface';
import { MAX_FILE_BYTES } from '../api/workItemFiles';
import { EXCEL_ACCEPT, EXCEL_TYPES, fileMime } from '../lib/fileTypes';

const TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', ...EXCEL_TYPES];

/**
 * Supporting files for a work item, picked on the create form itself (images, PDFs, Word, Excel). They are kept until the work
 * item has been created and then uploaded with it (see TicketFormPage), so nobody has to come back to a Documents tab.
 */
export default function DocumentsUpload({ label = '📎 Documents (optional)' }: { label?: string }) {
  return (
    <div style={{ gridColumn: '1 / -1', marginTop: 4, paddingTop: 14, borderTop: '1px solid #f0f0f0' }}>
      <Form.Item
        name="docOther"
        label={<span style={{ fontWeight: 700 }}>{label}</span>}
        valuePropName="fileList"
        getValueFromEvent={(e) => (Array.isArray(e) ? e : e?.fileList)}
        extra="Images (JPG/PNG), PDFs, Word (DOC/DOCX) and Excel (XLS/XLSX) files, up to 10 MB each, up to 10 files."
        style={{ marginBottom: 14 }}
      >
        <Upload
          multiple maxCount={10} listType="text" accept={`.pdf,.jpg,.jpeg,.png,.doc,.docx,${EXCEL_ACCEPT}`}
          beforeUpload={(file: UploadFile & File) => {
            if (!TYPES.includes(fileMime(file))) { message.error(`${file.name}: only images, PDF, Word and Excel files can be added`); return Upload.LIST_IGNORE; }
            if (file.size > MAX_FILE_BYTES) { message.error(`${file.name} is larger than 10 MB`); return Upload.LIST_IGNORE; }
            return false;
          }}
        >
          <Button icon={<UploadOutlined />}>Add images, PDF, Word or Excel files</Button>
        </Upload>
      </Form.Item>
    </div>
  );
}
