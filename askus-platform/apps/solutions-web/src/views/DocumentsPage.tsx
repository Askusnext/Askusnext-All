import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Alert, Breadcrumb, Button, Dropdown, Empty, Form, Input, Modal, Segmented, Space, Table, Tag, Tooltip, Typography, message,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
  DeleteOutlined, DownloadOutlined, EditOutlined, FileAddOutlined, FileExcelOutlined, FilePdfOutlined, FileTextOutlined, FileWordOutlined, FolderAddOutlined,
  FolderFilled, HomeOutlined, InboxOutlined, MoreOutlined, PlaySquareOutlined, SearchOutlined, UploadOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import {
  ACCEPT, MAX_DOC_MB, MAX_VIDEO_MB, checkFile, documentsApi, formatSize, isExcel, kindLabel,
  type DocFolder, type DocItem, type DocKind, type Listing,
} from '../api/documents';
import '../styles/documents.css';

const { Title, Text } = Typography;

const errText = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong');
const when = (iso?: string | null) => (iso ? dayjs(iso).format('DD MMM YYYY, h:mm A') : '');

type Row = { key: string; type: 'folder'; folder: DocFolder } | { key: string; type: 'item'; item: DocItem };
type KindFilter = 'all' | DocKind;

export function DocIcon({ item, size = 18 }: { item: Pick<DocItem, 'kind' | 'format'>; size?: number }) {
  const style = { fontSize: size };
  if (item.kind === 'video') return <PlaySquareOutlined style={{ ...style, color: '#7c3aed' }} />;
  if (item.kind === 'note') return <FileTextOutlined style={{ ...style, color: '#0f766e' }} />;
  if (item.format === 'pdf') return <FilePdfOutlined style={{ ...style, color: '#dc2626' }} />;
  if (isExcel(item)) return <FileExcelOutlined style={{ ...style, color: '#15803d' }} />;
  return <FileWordOutlined style={{ ...style, color: '#2563eb' }} />;
}

function FolderModal({ open, folder, parentId, onClose, onSaved }: {
  open: boolean; folder: DocFolder | null; parentId: string | null; onClose: () => void; onSaved: () => void;
}) {
  const [form] = Form.useForm<{ name: string; description?: string }>();
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (open) form.setFieldsValue({ name: folder?.name ?? '', description: folder?.description ?? '' });
  }, [open, folder, form]);
  const save = async () => {
    const v = await form.validateFields();
    setSaving(true);
    try {
      if (folder) await documentsApi.updateFolder(folder.id, { name: v.name, description: v.description || null });
      else await documentsApi.createFolder(v.name, parentId, v.description);
      message.success(folder ? 'Folder updated' : 'Folder created');
      onSaved();
    } catch (e) { message.error(errText(e)); } finally { setSaving(false); }
  };
  return (
    <Modal open={open} title={folder ? 'Rename folder' : 'New folder'} okText={folder ? 'Save' : 'Create'} onOk={save} confirmLoading={saving} onCancel={onClose} destroyOnClose>
      <Form form={form} layout="vertical" requiredMark={false}>
        <Form.Item name="name" label="Folder name" rules={[{ required: true, whitespace: true, message: 'Give the folder a name' }, { max: 120 }]}>
          <Input autoFocus placeholder="For example: Insurance claims" />
        </Form.Item>
        <Form.Item name="description" label="What goes in here (optional)" rules={[{ max: 500 }]}>
          <Input.TextArea rows={2} />
        </Form.Item>
      </Form>
    </Modal>
  );
}

/** Calls `onFiles` when files are dropped anywhere in the window; true while they are being dragged over it. */
function useFileDrop(onFiles: (files: File[]) => void) {
  const [over, setOver] = useState(false);
  const latest = useRef(onFiles);
  latest.current = onFiles;
  useEffect(() => {
    const hasFiles = (e: DragEvent) => Boolean(e.dataTransfer?.types.includes('Files'));
    const drag = (e: DragEvent) => { if (hasFiles(e)) { e.preventDefault(); setOver(true); } }; // without this the browser opens the file instead
    const leave = (e: DragEvent) => { if (!e.relatedTarget) setOver(false); }; // out of the window, not onto another part of the page
    const drop = (e: DragEvent) => {
      setOver(false);
      if (!hasFiles(e)) return;
      e.preventDefault();
      latest.current(Array.from(e.dataTransfer?.files ?? []));
    };
    window.addEventListener('dragover', drag);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragover', drag);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', drop);
    };
  }, []);
  return over;
}

export function NoteModal({ open, folderId, note, onClose, onSaved }: {
  open: boolean; folderId: string | null; note?: DocItem | null; onClose: () => void; onSaved: (id: string) => void;
}) {
  const [form] = Form.useForm<{ title: string; description?: string; body: string; changeNote?: string }>();
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (open) form.setFieldsValue({ title: note?.title ?? '', description: note?.description ?? '', body: note?.body ?? '', changeNote: '' });
  }, [open, note, form]);
  const save = async () => {
    const v = await form.validateFields();
    setSaving(true);
    try {
      const saved = note
        ? await documentsApi.updateItem(note.id, { title: v.title, description: v.description || null, body: v.body, changeNote: v.changeNote })
        : await documentsApi.createNote({ title: v.title, description: v.description, body: v.body, folderId });
      message.success(note ? 'Saved' : 'Note created');
      onSaved(saved.id);
    } catch (e) { message.error(errText(e)); } finally { setSaving(false); }
  };
  return (
    <Modal open={open} width={760} title={note ? 'Edit note' : 'New note'} okText={note ? 'Save' : 'Create'} onOk={save} confirmLoading={saving} onCancel={onClose} destroyOnClose>
      <Form form={form} layout="vertical" requiredMark={false}>
        <Form.Item name="title" label="Title" rules={[{ required: true, whitespace: true, message: 'Give the note a title' }, { max: 200 }]}><Input /></Form.Item>
        <Form.Item name="description" label="Short description (optional)" rules={[{ max: 1000 }]}><Input /></Form.Item>
        <Form.Item name="body" label="Text" rules={[{ required: true, message: 'Write something' }]} extra="Leave an empty line between paragraphs.">
          <Input.TextArea autoSize={{ minRows: 10, maxRows: 24 }} />
        </Form.Item>
        {note && <Form.Item name="changeNote" label="What changed (kept in the history)" rules={[{ max: 500 }]}><Input placeholder="For example: Updated the office timings" /></Form.Item>}
      </Form>
    </Modal>
  );
}

export function EditDetailsModal({ open, item, onClose, onSaved }: { open: boolean; item: DocItem | null; onClose: () => void; onSaved: () => void }) {
  const [form] = Form.useForm<{ title: string; description?: string }>();
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (open && item) form.setFieldsValue({ title: item.title, description: item.description ?? '' });
  }, [open, item, form]);
  const save = async () => {
    if (!item) return;
    const v = await form.validateFields();
    setSaving(true);
    try {
      await documentsApi.updateItem(item.id, { title: v.title, description: v.description || null });
      message.success('Saved');
      onSaved();
    } catch (e) { message.error(errText(e)); } finally { setSaving(false); }
  };
  return (
    <Modal open={open} title="Edit details" okText="Save" onOk={save} confirmLoading={saving} onCancel={onClose} destroyOnClose>
      <Form form={form} layout="vertical" requiredMark={false}>
        <Form.Item name="title" label="Title" rules={[{ required: true, whitespace: true }, { max: 200 }]}><Input /></Form.Item>
        <Form.Item name="description" label="Short description" rules={[{ max: 1000 }]}><Input.TextArea rows={3} /></Form.Item>
      </Form>
    </Modal>
  );
}

export default function DocumentsPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const folderId = params.get('folder');
  const [listing, setListing] = useState<Listing | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState<KindFilter>('all');
  const [results, setResults] = useState<{ folders: DocFolder[]; items: DocItem[] } | null>(null);
  const [folderModal, setFolderModal] = useState<{ open: boolean; folder: DocFolder | null }>({ open: false, folder: null });
  const [noteOpen, setNoteOpen] = useState(false);
  const [editItem, setEditItem] = useState<DocItem | null>(null);
  const [tick, setTick] = useState(0);

  const load = useCallback(async () => {
    setTick((n) => n + 1); // search results follow any change too
    setLoading(true);
    try {
      setListing(await documentsApi.browse(folderId));
      setError('');
    } catch (e) { setError(errText(e)); } finally { setLoading(false); }
  }, [folderId]);
  useEffect(() => { void load(); }, [load]);
  const latestLoad = useRef(load);
  latestLoad.current = load;

  // Files go straight into the open folder, one after another; the progress alert shows each one.
  const picker = useRef<HTMLInputElement>(null);
  const uploadFiles = async (files: File[]) => {
    let done = 0;
    for (const file of files) {
      const problem = checkFile(file);
      if (problem) { message.error(files.length > 1 ? `${file.name}: ${problem}` : problem); continue; }
      try { await documentsApi.upload(file, { folderId }); done += 1; } catch (e) { message.error(`${file.name}: ${errText(e)}`); }
    }
    if (!done) return;
    message.success(done === 1 ? 'Uploaded' : `${done} files uploaded`);
    void latestLoad.current(); // whichever folder is open by now
  };
  const dragging = useFileDrop((files) => void uploadFiles(files));

  // Typing searches the whole library; the type filter alone narrows the open folder.
  const term = search.trim();
  useEffect(() => {
    if (!term) { setResults(null); return undefined; }
    const t = setTimeout(() => {
      documentsApi.search(term, kind === 'all' ? undefined : kind).then(setResults).catch((e) => message.error(errText(e)));
    }, 300);
    return () => clearTimeout(t);
  }, [term, kind, tick]);

  const openFolder = (id: string | null) => {
    setSearch('');
    setParams(id ? { folder: id } : {});
  };

  const rows: Row[] = useMemo(() => {
    const src = results ?? listing;
    if (!src) return [];
    const folders = kind === 'all' ? src.folders : [];
    const items = kind === 'all' ? src.items : src.items.filter((i) => i.kind === kind);
    return [
      ...folders.map((f) => ({ key: `f-${f.id}`, type: 'folder' as const, folder: f })),
      ...items.map((i) => ({ key: `i-${i.id}`, type: 'item' as const, item: i })),
    ];
  }, [listing, results, kind]);

  const removeFolder = (f: DocFolder) => Modal.confirm({
    title: `Delete the folder "${f.name}"?`,
    content: 'Only an empty folder can be deleted. This cannot be undone.',
    okText: 'Delete', okButtonProps: { danger: true },
    onOk: async () => {
      try { await documentsApi.deleteFolder(f.id); message.success('Folder deleted'); void load(); } catch (e) { message.error(errText(e)); }
    },
  });

  const removeItem = (i: DocItem) => Modal.confirm({
    title: `Delete "${i.title}"?`,
    content: 'The document, its file and all its earlier versions are removed for everyone. This cannot be undone.',
    okText: 'Delete', okButtonProps: { danger: true },
    onOk: async () => {
      try { await documentsApi.deleteItem(i.id); message.success('Deleted'); void load(); } catch (e) { message.error(errText(e)); }
    },
  });

  const columns: ColumnsType<Row> = [
    {
      title: 'Name', width: '38%',
      render: (_, r) => r.type === 'folder' ? (
        <button type="button" className="docs-name" onClick={() => openFolder(r.folder.id)}>
          <FolderFilled style={{ fontSize: 20, color: '#f5b301' }} />
          <span>
            <strong>{r.folder.name}</strong>
            <Text type="secondary" className="docs-sub">
              {[r.folder.location, r.folder.description, r.folder.folderCount !== undefined ? `${r.folder.folderCount} folders · ${r.folder.itemCount} documents` : ''].filter(Boolean).join(' · ')}
            </Text>
          </span>
        </button>
      ) : (
        <Link to={`/documents/item/${r.item.id}`} className="docs-name">
          <DocIcon item={r.item} size={20} />
          <span>
            <strong>{r.item.title}</strong>
            <Text type="secondary" className="docs-sub">{[r.item.location, r.item.description].filter(Boolean).join(' · ')}</Text>
          </span>
        </Link>
      ),
    },
    {
      title: 'Type', width: 110, responsive: ['md'],
      render: (_, r) => (r.type === 'folder' ? <Text type="secondary">Folder</Text> : (
        <Space size={4}><Tag style={{ marginRight: 0 }}>{kindLabel(r.item)}</Tag>{r.item.version > 1 && <Tooltip title="Version"><Text type="secondary">v{r.item.version}</Text></Tooltip>}</Space>
      )),
    },
    { title: 'Size', width: 90, responsive: ['lg'], render: (_, r) => (r.type === 'item' ? formatSize(r.item.sizeBytes) : '') },
    {
      title: 'Prepared by', width: 190, responsive: ['md'],
      render: (_, r) => {
        const x = r.type === 'folder' ? r.folder : r.item;
        return <span>{x.createdByName}<Text type="secondary" className="docs-sub">{when(x.createdAt)}</Text></span>;
      },
    },
    {
      title: 'Last updated', width: 190, responsive: ['lg'],
      render: (_, r) => {
        const x = r.type === 'folder' ? r.folder : r.item;
        return <span>{x.updatedByName ?? x.createdByName}<Text type="secondary" className="docs-sub">{when(x.updatedAt)}</Text></span>;
      },
    },
    {
      title: '', width: 56, align: 'right',
      render: (_, r) => {
        const x = r.type === 'folder' ? r.folder : r.item;
        const menu = [
          x.canEdit && { key: 'edit', icon: <EditOutlined />, label: r.type === 'folder' ? 'Rename' : 'Edit details' },
          r.type === 'item' && r.item.canDownload && r.item.kind !== 'note' && { key: 'download', icon: <DownloadOutlined />, label: 'Download' },
          x.canDelete && { key: 'delete', icon: <DeleteOutlined />, label: 'Delete', danger: true },
        ].filter(Boolean) as { key: string; icon: JSX.Element; label: string; danger?: boolean }[];
        if (!menu.length) return null;
        return (
          <Dropdown trigger={['click']} menu={{
            items: menu,
            onClick: ({ key }) => {
              if (r.type === 'folder') {
                if (key === 'edit') setFolderModal({ open: true, folder: r.folder });
                if (key === 'delete') removeFolder(r.folder);
              } else {
                if (key === 'edit') setEditItem(r.item);
                if (key === 'download') documentsApi.download(r.item.id, r.item.fileName ?? r.item.title).catch((e) => message.error(errText(e)));
                if (key === 'delete') removeItem(r.item);
              }
            },
          }}>
            <Button type="text" aria-label={`Actions for ${r.type === 'folder' ? r.folder.name : r.item.title}`} icon={<MoreOutlined />} style={{ color: '#111827', background: 'transparent', borderColor: 'transparent' }} />
          </Dropdown>
        );
      },
    },
  ];

  const crumbs = listing?.breadcrumbs ?? [];

  return (
    <div className="docs-page">
      <div className="docs-head">
        <div>
          <Title level={3} style={{ margin: 0 }}>Documents</Title>
          <Text type="secondary">Askus knowledge in one place: guides, processes, forms and training videos. Only staff can see this.</Text>
        </div>
        <Space wrap>
          <Button icon={<FolderAddOutlined />} onClick={() => setFolderModal({ open: true, folder: null })}>New folder</Button>
          <Button icon={<FileAddOutlined />} onClick={() => setNoteOpen(true)}>New note</Button>
          <Button type="primary" icon={<UploadOutlined />} onClick={() => picker.current?.click()}>Upload</Button>
          <input ref={picker} type="file" multiple hidden accept={ACCEPT} aria-label="Choose files to upload"
            onChange={(e) => { const files = Array.from(e.target.files ?? []); e.target.value = ''; void uploadFiles(files); }} />
        </Space>
      </div>

      <Breadcrumb className="docs-crumbs" items={[
        { title: <a onClick={() => openFolder(null)}><HomeOutlined /> All documents</a> },
        ...crumbs.map((c, i) => ({ title: i === crumbs.length - 1 ? <strong>{c.name}</strong> : <a onClick={() => openFolder(c.id)}>{c.name}</a> })),
      ]} />

      <div className="docs-tools">
        <Input allowClear prefix={<SearchOutlined />} placeholder="Search all documents and folders by name" value={search} onChange={(e) => setSearch(e.target.value)} style={{ maxWidth: 420 }} aria-label="Search documents" />
        <Segmented<KindFilter> value={kind} onChange={setKind} options={[
          { value: 'all', label: 'All' }, { value: 'file', label: 'PDF, Word & Excel' }, { value: 'video', label: 'Videos' }, { value: 'note', label: 'Notes' },
        ]} />
      </div>

      {listing?.folder?.description && !results && <Alert type="info" showIcon={false} message={listing.folder.description} style={{ marginBottom: 12 }} />}
      {error && <Alert type="error" showIcon message="Could not load documents" description={error} style={{ marginBottom: 12 }} />}
      {results && <Text type="secondary" style={{ display: 'block', marginBottom: 8 }}>Results for “{term}” in all folders</Text>}

      <Table<Row> rowKey="key" columns={columns} dataSource={rows} loading={loading} pagination={rows.length > 50 ? { pageSize: 50, showSizeChanger: false } : false}
        onRow={(r) => ({ onDoubleClick: () => (r.type === 'folder' ? openFolder(r.folder.id) : navigate(`/documents/item/${r.item.id}`)) })}
        locale={{ emptyText: <Empty description={results ? 'Nothing matches' : 'This folder is empty. Drag files here to upload them.'} /> }} scroll={{ x: 640 }} />
      <button type="button" className="docs-drop" onClick={() => picker.current?.click()}>
        <InboxOutlined /> <span><b>Drag files here</b> or click to choose</span>
        <small>PDF, Word or Excel up to {MAX_DOC_MB} MB · Video up to {Math.ceil(MAX_VIDEO_MB / 1024)} GB</small>
      </button>
      {dragging && <div className="docs-dropping" role="status"><InboxOutlined /> Drop to upload to “{listing?.folder?.name ?? 'All documents'}”</div>}

      <FolderModal open={folderModal.open} folder={folderModal.folder} parentId={folderId} onClose={() => setFolderModal({ open: false, folder: null })}
        onSaved={() => { setFolderModal({ open: false, folder: null }); void load(); }} />
      <NoteModal open={noteOpen} folderId={folderId} onClose={() => setNoteOpen(false)} onSaved={(id) => { setNoteOpen(false); navigate(`/documents/item/${id}`); }} />
      <EditDetailsModal open={Boolean(editItem)} item={editItem} onClose={() => setEditItem(null)} onSaved={() => { setEditItem(null); void load(); }} />
    </div>
  );
}
