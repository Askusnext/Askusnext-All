import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Alert, Breadcrumb, Button, Card, Descriptions, Empty, Form, Input, Modal, Progress, Skeleton, Space, Tag, Timeline, Typography, Upload, message } from 'antd';
import { DeleteOutlined, DownloadOutlined, EditOutlined, HomeOutlined, LockOutlined, UploadOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { useAppSelector } from '../store';
import { ACCEPT, checkFile, documentsApi, formatSize, isExcel, kindLabel, type DocItemDetail } from '../api/documents';
import { PdfCanvas, ProtectedDocView } from '../components/ProtectedDocView';
import { DocIcon, EditDetailsModal, NoteModal } from './DocumentsPage';
import '../styles/documents.css';

const { Title, Text, Paragraph } = Typography;
const errText = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong');
const when = (iso?: string | null) => (iso ? dayjs(iso).format('DD MMM YYYY, h:mm A') : '');

function Content({ item, viewer }: { item: DocItemDetail; viewer: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [html, setHtml] = useState<string | null | undefined>(undefined);
  const [error, setError] = useState('');
  const locked = !item.canCopy;

  useEffect(() => {
    let revoke: string | null = null;
    let cancelled = false;
    setUrl(null); setHtml(undefined); setError('');
    (async () => {
      try {
        if (item.kind === 'video') {
          const u = await documentsApi.videoUrl(item.id);
          if (!cancelled) setUrl(u);
        } else if (item.format === 'pdf') {
          const u = await documentsApi.pdfUrl(item.id);
          revoke = u;
          if (!cancelled) setUrl(u);
        } else {
          const r = await documentsApi.preview(item.id);
          if (!cancelled) setHtml(r.html);
        }
      } catch (e) { if (!cancelled) setError(errText(e)); }
    })();
    return () => {
      cancelled = true;
      if (revoke) URL.revokeObjectURL(revoke);
    };
  }, [item.id, item.version, item.kind, item.format, item.body]);

  if (error) return <Alert type="error" showIcon message="Could not open this document" description={error} />;

  if (item.kind === 'video') {
    if (!url) return <Skeleton.Node active style={{ width: '100%', height: 360 }} />;
    return (
      <ProtectedDocView locked={locked} viewer={viewer}>
        <video className="docs-video" src={url} controls preload="metadata" playsInline
          controlsList={locked ? 'nodownload noremoteplayback' : undefined} disablePictureInPicture={locked}
          onContextMenu={locked ? (e) => e.preventDefault() : undefined} />
      </ProtectedDocView>
    );
  }

  if (item.format === 'pdf') {
    if (!url) return <Skeleton active paragraph={{ rows: 8 }} />;
    // Admins get the browser's own PDF viewer (select, copy, print); everyone else a picture of each page.
    return locked
      ? <ProtectedDocView locked viewer={viewer}><PdfCanvas url={url} /></ProtectedDocView>
      : <iframe className="docs-pdf-frame" src={url} title={item.title} />;
  }

  if (html === undefined) return <Skeleton active paragraph={{ rows: 8 }} />;
  if (!html) {
    return <Empty description={`A preview of this file could not be made. An Admin can download it, or upload it again as ${isExcel(item) ? '.xlsx' : '.docx'} or PDF.`} />;
  }
  return (
    <ProtectedDocView locked={locked} viewer={viewer}>
      {/* The server builds this HTML from the Word or Excel file or note and strips scripts, handlers and unsafe links. */}
      <article className="docs-text" dangerouslySetInnerHTML={{ __html: html }} />
    </ProtectedDocView>
  );
}

function NewVersionModal({ open, item, onClose, onSaved }: { open: boolean; item: DocItemDetail; onClose: () => void; onSaved: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [note, setNote] = useState('');
  const [progress, setProgress] = useState<number | null>(null);
  useEffect(() => { if (open) { setFile(null); setNote(''); setProgress(null); } }, [open]);
  const save = async () => {
    if (!file) return;
    setProgress(0);
    try {
      await documentsApi.replaceFile(item.id, file, note.trim() || undefined, setProgress);
      message.success(`Version ${item.version + 1} uploaded`);
      onSaved();
    } catch (e) { message.error(errText(e)); setProgress(null); }
  };
  const busy = progress !== null;
  const accept = item.kind === 'video' ? '.mp4,.webm,.mov' : '.pdf,.doc,.docx,.xls,.xlsx';
  return (
    <Modal open={open} title="Upload a new version" okText="Upload" onOk={save} okButtonProps={{ disabled: !file, loading: busy }} onCancel={() => !busy && onClose()} destroyOnClose>
      <Paragraph type="secondary">The current file stays in the history{item.canDownload ? '' : ' (Admins can still get it)'}.</Paragraph>
      <Upload accept={accept || ACCEPT} showUploadList={false} disabled={busy} beforeUpload={(f) => {
        const problem = checkFile(f);
        if (problem) { message.error(problem); return Upload.LIST_IGNORE; }
        setFile(f);
        return false;
      }}>
        <Button icon={<UploadOutlined />}>{file ? `${file.name} (${formatSize(file.size)})` : 'Choose file'}</Button>
      </Upload>
      <Form layout="vertical" style={{ marginTop: 16 }}>
        <Form.Item label="What changed (kept in the history)">
          <Input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="For example: Added the cashless claim steps" />
        </Form.Item>
      </Form>
      {busy && <Progress percent={progress} />}
    </Modal>
  );
}

export default function DocumentViewerPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const me = useAppSelector((s) => s.auth.user);
  const [item, setItem] = useState<DocItemDetail | null>(null);
  const [error, setError] = useState('');
  const [editOpen, setEditOpen] = useState(false);
  const [versionOpen, setVersionOpen] = useState(false);

  const load = useCallback(async () => {
    try { setItem(await documentsApi.item(id)); setError(''); } catch (e) { setError(errText(e)); }
  }, [id]);
  useEffect(() => { void load(); }, [load]);

  if (error) {
    return (
      <div className="docs-page">
        <Alert type="error" showIcon message="Could not open this document" description={error} action={<Button onClick={() => navigate('/documents')}>Back to Documents</Button>} />
      </div>
    );
  }
  if (!item) return <div className="docs-page"><Skeleton active /></div>;

  const remove = () => Modal.confirm({
    title: `Delete "${item.title}"?`,
    content: 'The document, its file and all its earlier versions are removed for everyone. This cannot be undone.',
    okText: 'Delete', okButtonProps: { danger: true },
    onOk: async () => {
      try {
        await documentsApi.deleteItem(item.id);
        message.success('Deleted');
        navigate(item.folderId ? `/documents?folder=${item.folderId}` : '/documents');
      } catch (e) { message.error(errText(e)); }
    },
  });
  const download = (versionId?: string, fileName?: string | null) =>
    documentsApi.download(item.id, fileName ?? item.fileName ?? item.title, versionId).catch((e) => message.error(errText(e)));

  return (
    <div className="docs-page">
      <Breadcrumb className="docs-crumbs" items={[
        { title: <Link to="/documents"><HomeOutlined /> All documents</Link> },
        ...item.breadcrumbs.map((c) => ({ title: <Link to={`/documents?folder=${c.id}`}>{c.name}</Link> })),
        { title: <strong>{item.title}</strong> },
      ]} />

      <div className="docs-head">
        <div className="docs-title">
          <DocIcon item={item} size={30} />
          <div>
            <Title level={3} style={{ margin: 0 }}>{item.title}</Title>
            <Space size={6} wrap>
              <Tag>{kindLabel(item)}</Tag>
              <Tag color="blue">Version {item.version}</Tag>
              {!item.canCopy && <Tag icon={<LockOutlined />} color="default">View only</Tag>}
            </Space>
          </div>
        </div>
        <Space wrap>
          {item.canEdit && item.kind === 'note' && <Button icon={<EditOutlined />} onClick={() => setEditOpen(true)}>Edit note</Button>}
          {item.canEdit && item.kind !== 'note' && <Button icon={<EditOutlined />} onClick={() => setEditOpen(true)}>Edit details</Button>}
          {item.canEdit && item.kind !== 'note' && <Button icon={<UploadOutlined />} onClick={() => setVersionOpen(true)}>New version</Button>}
          {item.canDownload && item.kind !== 'note' && <Button icon={<DownloadOutlined />} onClick={() => download()}>Download</Button>}
          {item.canDelete && <Button danger icon={<DeleteOutlined />} onClick={remove} style={{ background: '#fff', color: '#dc2626', borderColor: '#fca5a5' }}>Delete</Button>}
        </Space>
      </div>
      {item.description && <Paragraph type="secondary" style={{ marginTop: -4 }}>{item.description}</Paragraph>}

      <div className="docs-layout">
        <Card className="docs-content" styles={{ body: { padding: item.format === 'pdf' && item.canCopy ? 0 : 16 } }}>
          <Content item={item} viewer={me?.name ?? 'Askus staff'} />
        </Card>

        <div className="docs-side">
          <Card size="small" title="About this document">
            <Descriptions size="small" column={1} colon={false} labelStyle={{ width: 110 }}>
              <Descriptions.Item label="Prepared by">{item.createdByName}</Descriptions.Item>
              <Descriptions.Item label="Created">{when(item.createdAt)}</Descriptions.Item>
              <Descriptions.Item label="Updated by">{item.updatedByName ?? item.createdByName}</Descriptions.Item>
              <Descriptions.Item label="Updated">{when(item.updatedAt)}</Descriptions.Item>
              {item.fileName && <Descriptions.Item label="File">{item.fileName}</Descriptions.Item>}
              {item.sizeBytes ? <Descriptions.Item label="Size">{formatSize(item.sizeBytes)}</Descriptions.Item> : null}
            </Descriptions>
            {!item.canCopy && <Text type="secondary" style={{ fontSize: 14 }}>You can read this here. Downloading and copying are for Admins.</Text>}
          </Card>
          <Card size="small" title="History" style={{ marginTop: 12 }}>
            <Timeline items={item.history.map((h) => ({
              color: h.version === item.version ? 'blue' : 'gray',
              children: (
                <div>
                  <strong>Version {h.version}</strong> · {h.editedByName}
                  <div><Text type="secondary" style={{ fontSize: 14 }}>{when(h.createdAt)}</Text></div>
                  {h.changeNote && <div>{h.changeNote}</div>}
                  {h.fileName && <Text type="secondary" style={{ fontSize: 14 }}>{h.fileName}{h.sizeBytes ? ` · ${formatSize(h.sizeBytes)}` : ''}</Text>}
                  {h.downloadable && h.version !== item.version && (
                    <div><a onClick={() => download(h.id, h.fileName)}><DownloadOutlined /> Download this version</a></div>
                  )}
                </div>
              ),
            }))} />
          </Card>
        </div>
      </div>

      {item.kind === 'note'
        ? <NoteModal open={editOpen} folderId={item.folderId} note={item} onClose={() => setEditOpen(false)} onSaved={() => { setEditOpen(false); void load(); }} />
        : <EditDetailsModal open={editOpen} item={item} onClose={() => setEditOpen(false)} onSaved={() => { setEditOpen(false); void load(); }} />}
      <NewVersionModal open={versionOpen} item={item} onClose={() => setVersionOpen(false)} onSaved={() => { setVersionOpen(false); void load(); }} />
    </div>
  );
}
