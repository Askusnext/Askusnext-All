import { useEffect, useState } from 'react';
import { Alert, Checkbox, Form } from 'antd';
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
  const manual = Form.useWatch('rcManual', form) as boolean | undefined;
  const key = (list ?? []).map((f) => f.uid).join();
  const [read, setRead] = useState<{ key: string; texts: string[] | null }>();

  useEffect(() => {
    const files = filesOf(list);
    if (!files.length || manual) return;
    let current = true;
    readAll(files).then((texts) => current && setRead({ key, texts }), () => current && setRead({ key, texts: null }));
    return () => { current = false; };
  }, [key, manual]);

  if (!key) return null;
  // The numbers are typed in by hand and the RC photo is only attached: nothing is read or compared.
  if (manual) return <Alert type="info" showIcon message="Entered manually: the RC photo is attached, but its numbers are not checked." />;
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

/** Sits under the RC upload: for an RC that cannot be read, the numbers are typed in and only the photo is attached. */
export function RcManualToggle() {
  const form = Form.useFormInstance();
  return (
    <Form.Item name="rcManual" valuePropName="checked" style={{ marginBottom: 0 }}>
      <Checkbox onChange={() => form.validateFields(['rcCheck']).catch(() => undefined)}>
        RC not readable? Enter the numbers manually (upload only the RC photo)
      </Checkbox>
    </Form.Item>
  );
}


/** Stops the work item being created unless the three numbers are found on the uploaded RC. */
export default function RcMatchCheck() {
  const form = Form.useFormInstance();
  return (
    <>
    <Form.Item
      name="rcCheck"
      style={{ marginBottom: 14, gridColumn: '1 / -1' }}
      rules={[{
        validator: async () => {
          if (form.getFieldValue('rcManual')) return; // typed in by hand: not compared with the photo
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
    </>
  );
}
