import type { CSSProperties, ReactNode } from 'react';
import { Button, Form, Upload, message } from 'antd';
import { UploadOutlined } from '@ant-design/icons';
import type { UploadFile } from 'antd/es/upload/interface';
import { MAX_FILE_BYTES } from '../api/workItemFiles';
import { EXCEL_ACCEPT, EXCEL_TYPES, fileMime, isExcelName } from '../lib/fileTypes';

const DOC_TYPES = ['application/pdf', 'image/jpeg', 'image/png', ...EXCEL_TYPES];
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp', ...EXCEL_TYPES];

interface Props {
  name: string;
  label: string;
  /** Fewest files needed; 0 means optional. */
  min?: number;
  max?: number;
  photos?: boolean;
  style?: CSSProperties;
  /** Shown on the label line, right after the label (e.g. a related checkbox). */
  aside?: ReactNode;
}

/** A form field that keeps the chosen files until the work item has been created. */
export default function FileField({ name, label, min = 0, max = 1, photos, style, aside }: Props) {
  const types = photos ? PHOTO_TYPES : DOC_TYPES;
  // A set number of photos means photos: an Excel file may be added, but is not one of them.
  const counted = (files?: UploadFile[]) => (photos && min > 1 ? (files ?? []).filter((f) => !isExcelName(f.name)) : files ?? []).length;
  const upload = (
      <Upload
        multiple={max > 1}
        maxCount={max}
        accept={`${photos ? '.jpg,.jpeg,.png,.webp' : '.pdf,.jpg,.jpeg,.png'},${EXCEL_ACCEPT}`}
        listType={photos ? 'picture' : 'text'}
        beforeUpload={(file) => {
          if (!types.includes(fileMime(file))) { message.error(`${file.name}: this file type is not allowed`); return Upload.LIST_IGNORE; }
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
      label={aside ? <span style={{ display: 'inline-flex', alignItems: 'center', flexWrap: 'wrap', gap: '4px 16px' }}>{label}<span style={{ fontWeight: 400 }}>{aside}</span></span> : label}
      // The label holds a checkbox, so clicking it must not open the file picker.
      htmlFor={aside ? 'file-field-label' : undefined}
      required={min > 0}
      valuePropName="fileList"
      getValueFromEvent={(e) => e?.fileList}
      rules={[{
        validator: (_, files?: UploadFile[]) => (counted(files) >= min
          ? Promise.resolve()
          : Promise.reject(new Error(min > 1 ? `Add at least ${min} ${photos ? 'photos' : 'files'} (${counted(files)} added)` : 'Required'))),
      }]}
      extra={photos ? `JPG, PNG, WEBP or Excel, up to 10 MB each${min ? `. At least ${min} photos.` : ''}` : 'PDF, JPG, PNG or Excel, up to 10 MB'}
      style={style}
    >
      {upload}
    </Form.Item>
  );
}
