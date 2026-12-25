import { useSyncExternalStore } from 'react';
import { Progress } from 'antd';
import { CloudUploadOutlined } from '@ant-design/icons';
import { activeUploads, onUploadsChange } from '../lib/uploadProgress';

/** Shown in the middle of the screen for as long as any file is uploading; the page behind it waits, so nothing is left half sent. */
export default function UploadProgress() {
  const uploads = useSyncExternalStore(onUploadsChange, activeUploads, activeUploads);
  if (!uploads.length) return null;
  const saving = uploads.every((u) => u.pct >= 100);
  return (
    <div className="upload-overlay">
      <div className="upload-alert" role="alert" aria-label="Uploading">
        <CloudUploadOutlined className="upload-alert-icon" />
        <div className="upload-alert-title">{saving ? 'Saving…' : uploads.length > 1 ? `Uploading ${uploads.length} files…` : 'Uploading…'}</div>
        {uploads.map((u) => (
          <div key={u.id} className="upload-alert-file">
            <div className="upload-alert-name" title={u.name}>{u.name}</div>
            <Progress percent={Math.min(100, u.pct)} status={u.pct > 100 ? 'success' : 'active'} format={(p) => `${p}%`} />
          </div>
        ))}
        <div className="upload-alert-note">Please wait. Do not close or refresh this page.</div>
      </div>
    </div>
  );
}
