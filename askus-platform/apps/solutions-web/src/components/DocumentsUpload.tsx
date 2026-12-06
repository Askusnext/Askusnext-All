import { Button, Form, Upload, message } from 'antd';
import { UploadOutlined } from '@ant-design/icons';
import type { UploadFile } from 'antd/es/upload/interface';
import { MAX_FILE_BYTES } from '../api/workItemFiles';

const TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'];

/**
 * Supporting files for a work item, picked on the create form itself (images, PDFs, Word). They are kept until the work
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
        extra="Images (JPG/PNG), PDFs and Word documents (DOC/DOCX), up to 10 MB each, up to 10 files."
        style={{ marginBottom: 14 }}
      >
        <Upload
          multiple maxCount={10} listType="text" accept=".pdf,.jpg,.jpeg,.png,.doc,.docx"
          beforeUpload={(file: UploadFile & File) => {
            if (!TYPES.includes(file.type)) { message.error(`${file.name}: only images, PDF and Word files can be added`); return Upload.LIST_IGNORE; }
            if (file.size > MAX_FILE_BYTES) { message.error(`${file.name} is larger than 10 MB`); return Upload.LIST_IGNORE; }
            return false;
          }}
        >
          <Button icon={<UploadOutlined />}>Add images, PDF or Word files</Button>
        </Upload>
      </Form.Item>
    </div>
  );
}
