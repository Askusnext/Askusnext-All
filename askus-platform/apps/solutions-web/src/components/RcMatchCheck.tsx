import { useEffect, useState } from 'react';
import { Alert, Form } from 'antd';
import type { UploadFile } from 'antd/es/upload/interface';
import { RC_FIELDS, notOnRc } from '../lib/rcMatch';
import { readRcText } from '../lib/rcText';

const filesOf = (list?: UploadFile[]) => (list ?? []).map((f) => f.originFileObj as File | undefined).filter((f): f is File => !!f);
/** Front and back may be separate files: their text is checked together. */
const readAll = async (files: File[]) => (await Promise.all(files.map(readRcText))).flatMap((t) => [...t, '|']);

const UNREADABLE = 'The RC could not be read. Upload a clearer photo or the PDF.';
const mismatch = (labels: string[]) => `Not matching the RC: ${labels.join(', ')}`;

function Status() {
  const form = Form.useFormInstance();
  const list = Form.useWatch('docRC', form) as UploadFile[] | undefined;
  const regNo = Form.useWatch('vehicleRegNo', form);
  const engineNo = Form.useWatch('engineNo', form);
  const chassisNo = Form.useWatch('chassisNo', form);
  const key = (list ?? []).map((f) => f.uid).join();
  const [read, setRead] = useState<{ key: string; texts: string[] | null }>();

  useEffect(() => {
    const files = filesOf(list);
    if (!files.length) return;
    let current = true;
    readAll(files).then((texts) => current && setRead({ key, texts }), () => current && setRead({ key, texts: null }));
    return () => { current = false; };
  }, [key]);

  if (!key) return null;
  if (read?.key !== key) return <Alert type="info" showIcon message="Reading the RC…" />;
  if (!read.texts) return <Alert type="error" showIcon message={UNREADABLE} />;
  const values = { vehicleRegNo: regNo, engineNo, chassisNo };
  const wrong = notOnRc(values, read.texts);
  if (wrong.length) return <Alert type="error" showIcon message={mismatch(wrong)} />;
  const filled = RC_FIELDS.every((f) => String(values[f.name] ?? '').trim());
  return filled
    ? <Alert type="success" showIcon message="Registration, engine and chassis numbers match the RC" />
    : <Alert type="info" showIcon message="Enter the registration, engine and chassis numbers to check them against the RC" />;
}

/** Stops the work item being created unless the three numbers are found on the uploaded RC. */
export default function RcMatchCheck() {
  const form = Form.useFormInstance();
  return (
    <Form.Item
      name="rcCheck"
      style={{ marginBottom: 14, gridColumn: '1 / -1' }}
      rules={[{
        validator: async () => {
          const files = filesOf(form.getFieldValue('docRC'));
          if (!files.length) return; // the RC field itself asks for the file
          const texts = await readAll(files).catch(() => { throw new Error(UNREADABLE); });
          const wrong = notOnRc(form.getFieldsValue(true), texts);
          if (wrong.length) throw new Error(mismatch(wrong));
        },
      }]}
    >
      <Status />
    </Form.Item>
  );
}
