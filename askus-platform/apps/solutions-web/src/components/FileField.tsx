import { cloneElement, type CSSProperties, type ReactElement, type ReactNode } from 'react';
import { Button, Form, Upload, message } from 'antd';
import { UploadOutlined } from '@ant-design/icons';
import type { UploadFile } from 'antd/es/upload/interface';
import { MAX_FILE_BYTES } from '../api/workItemFiles';

const DOC_TYPES = ['application/pdf', 'image/jpeg', 'image/png'];
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

interface Props {
  name: string;
  label: string;
  /** Fewest files needed; 0 means optional. */
  min?: number;
  max?: number;
  photos?: boolean;
  style?: CSSProperties;
  /** Shown on the same line as the upload button (e.g. a related checkbox). */
  aside?: ReactNode;
}

/** Form.Item hands its value to this wrapper, which passes it to the Upload and lays the aside beside it. */
function WithAside({ aside, children, ...rest }: { aside: ReactNode; children: ReactElement }) {
  return (
    <div style={{ display: 'flex', alignItems: 'flex-start', flexWrap: 'wrap', gap: '6px 16px' }}>
      {cloneElement(children, rest)}
      <div style={{ paddingTop: 4 }}>{aside}</div>
    </div>
  );
}

/** A form field that keeps the chosen files until the work item has been created. */
export default function FileField({ name, label, min = 0, max = 1, photos, style, aside }: Props) {
  const types = photos ? PHOTO_TYPES : DOC_TYPES;
  const upload = (
      <Upload
        multiple={max > 1}
        maxCount={max}
        accept={photos ? '.jpg,.jpeg,.png,.webp' : '.pdf,.jpg,.jpeg,.png'}
        listType={photos ? 'picture' : 'text'}
        beforeUpload={(file) => {
          if (!types.includes(file.type)) { message.error(`${file.name}: this file type is not allowed`); return Upload.LIST_IGNORE; }
          if (file.size > MAX_FILE_BYTES) { message.error(`${file.name} is larger than 10 MB`); return Upload.LIST_IGNORE; }
          return false;
        }}
      >
        <Button icon={<UploadOutlined />}>{photos ? 'Add photos' : 'Select file'}</Button>
      </Upload>
  );
  return (
    <Form.Item
      name={name}
      label={label}
      required={min > 0}
      valuePropName="fileList"
      getValueFromEvent={(e) => e?.fileList}
      rules={[{
        validator: (_, files?: UploadFile[]) => ((files?.length ?? 0) >= min
          ? Promise.resolve()
          : Promise.reject(new Error(min > 1 ? `Add at least ${min} ${photos ? 'photos' : 'files'} (${files?.length ?? 0} added)` : 'Required'))),
      }]}
      extra={photos ? `JPG, PNG or WEBP, up to 10 MB each${min ? `. At least ${min} photos.` : ''}` : 'PDF, JPG or PNG, up to 10 MB'}
      style={style}
    >
      {aside ? <WithAside aside={aside}>{upload}</WithAside> : upload}
    </Form.Item>
  );
}
