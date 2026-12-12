import { BASE, STAFF_KEYS, authFetch, authFileUrl } from './session';

/** Staff Documents library: folders, PDF / Word files, videos and notes. Only staff can reach any of it. */
export type DocKind = 'file' | 'video' | 'note';

export interface DocRights {
  canEdit: boolean;
  canDelete: boolean;
  canDownload?: boolean;
  canCopy?: boolean;
}

interface Authorship {
  createdById: string;
  createdByName: string;
  updatedById: string | null;
  updatedByName: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DocFolder extends Authorship, DocRights {
  id: string;
  parentId: string | null;
  name: string;
  description: string | null;
  folderCount?: number;
  itemCount?: number;
  location?: string;
}

export interface DocItem extends Authorship, DocRights {
  id: string;
  folderId: string | null;
  title: string;
  description: string | null;
  kind: DocKind;
  format: string | null;
  fileName: string | null;
  mimeType: string | null;
  sizeBytes: number | null;
  body: string | null;
  version: number;
  location?: string;
}

export interface Crumb { id: string; name: string }

export interface DocVersion {
  id: string;
  version: number;
  changeNote: string | null;
  title: string;
  fileName: string | null;
  sizeBytes: number | null;
  editedByName: string;
  createdAt: string;
  downloadable: boolean;
}

export interface DocItemDetail extends DocItem {
  breadcrumbs: Crumb[];
  history: DocVersion[];
}

export interface Listing {
  folder: DocFolder | null;
  breadcrumbs: Crumb[];
  folders: DocFolder[];
  items: DocItem[];
  rights: { canManage: boolean };
}

export const ACCEPT = '.pdf,.doc,.docx,.mp4,.webm,.mov';
export const MAX_DOC_MB = 50;
// 5 GB less 5 MB, the most storage takes in one upload.
export const MAX_VIDEO_MB = 5 * 1024 - 5;
/** Above this a video can only go straight to storage, which also means it cannot be used to replace a file. */
const MAX_SERVER_VIDEO_MB = 500;
const isVideo = (name: string) => /\.(mp4|webm|mov)$/i.test(name);

/** Checked again by the server; this only saves a wasted upload. */
export function checkFile(file: File): string | null {
  const ext = (file.name.split('.').pop() ?? '').toLowerCase();
  const video = ['mp4', 'webm', 'mov'].includes(ext);
  if (!video && !['pdf', 'doc', 'docx'].includes(ext)) return 'Only PDF, Word (.doc, .docx) and video (.mp4, .webm, .mov) files can be added.';
  const max = video ? MAX_VIDEO_MB : MAX_DOC_MB;
  if (file.size > max * 1024 * 1024) return `${file.name} is larger than ${video ? '5 GB' : `${max} MB`}.`;
  return null;
}

const q = (params: Record<string, string | undefined>) => {
  const s = new URLSearchParams(Object.entries(params).filter((e): e is [string, string] => Boolean(e[1]))).toString();
  return s ? `?${s}` : '';
};

/** Sends a file straight to storage with progress. */
function putToStorage(url: string, mime: string, file: File, onProgress?: (pct: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const failed = () => reject(new Error('Upload failed. Check your connection and try again.'));
    xhr.open('PUT', url);
    xhr.setRequestHeader('Content-Type', mime);
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress?.(Math.round((e.loaded / e.total) * 100)); };
    xhr.onload = () => (xhr.status < 300 ? resolve() : failed());
    xhr.onerror = failed;
    xhr.send(file);
  });
}

/** Multipart upload with progress (videos can be large). Retries once after a token refresh. */
function sendFile(method: 'POST' | 'PUT', path: string, form: FormData, onProgress?: (pct: number) => void): Promise<DocItemDetail> {
  const attempt = () => new Promise<{ status: number; body: any }>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method, `${BASE}${path}`);
    const token = localStorage.getItem(STAFF_KEYS.access);
    if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress?.(Math.round((e.loaded / e.total) * 100)); };
    xhr.onload = () => {
      let body: any = null;
      try { body = JSON.parse(xhr.responseText); } catch { body = null; }
      resolve({ status: xhr.status, body });
    };
    xhr.onerror = () => reject(new Error('Upload failed. Check your connection and try again.'));
    xhr.send(form);
  });
  return attempt().then(async (r) => {
    // An expired login: let the normal refresh run, then try once more.
    if (r.status === 401) {
      await authFetch(STAFF_KEYS, '/users/me').catch(() => undefined);
      r = await attempt();
    }
    if (r.status >= 400) {
      const m = r.body?.message;
      throw new Error((Array.isArray(m) ? m.join(', ') : m) || 'Upload failed');
    }
    return r.body as DocItemDetail;
  });
}

export const documentsApi = {
  browse: (folderId?: string | null) => authFetch<Listing>(STAFF_KEYS, `/documents/browse${q({ folderId: folderId ?? undefined })}`),
  search: (text: string, kind?: DocKind) => authFetch<{ folders: DocFolder[]; items: DocItem[] }>(STAFF_KEYS, `/documents/search${q({ q: text, kind })}`),

  createFolder: (name: string, parentId: string | null, description?: string) =>
    authFetch<DocFolder>(STAFF_KEYS, '/documents/folders', { method: 'POST', body: { name, parentId, description: description || null } }),
  updateFolder: (id: string, body: { name?: string; description?: string | null; parentId?: string | null }) =>
    authFetch<DocFolder>(STAFF_KEYS, `/documents/folders/${id}`, { method: 'PATCH', body }),
  deleteFolder: (id: string) => authFetch(STAFF_KEYS, `/documents/folders/${id}`, { method: 'DELETE' }),

  upload: (file: File, fields: { title?: string; description?: string; folderId?: string | null }, onProgress?: (pct: number) => void) => {
    const form = new FormData();
    if (fields.title) form.append('title', fields.title);
    if (fields.description) form.append('description', fields.description);
    if (fields.folderId) form.append('folderId', fields.folderId);
    form.append('file', file);
    const viaServer = () => sendFile('POST', '/documents/items/upload', form, onProgress);
    if (!isVideo(file.name)) return viaServer();
    return authFetch<{ direct: boolean; url: string; mime: string; token: string }>(STAFF_KEYS, '/documents/items/upload-url', { method: 'POST', body: { fileName: file.name, sizeBytes: file.size } })
      .then(async (to) => {
        if (!to.direct) return viaServer();
        try {
          await putToStorage(to.url, to.mime, file, onProgress);
        } catch (e) {
          if (file.size > MAX_SERVER_VIDEO_MB * 1024 * 1024) throw e;
          return viaServer();
        }
        return authFetch<DocItemDetail>(STAFF_KEYS, '/documents/items/upload-complete', {
          method: 'POST',
          body: { token: to.token, fileName: file.name, title: fields.title || undefined, description: fields.description || undefined, folderId: fields.folderId || undefined },
        });
      });
  },
  replaceFile: (id: string, file: File, changeNote?: string, onProgress?: (pct: number) => void) => {
    if (file.size > MAX_SERVER_VIDEO_MB * 1024 * 1024) return Promise.reject(new Error(`A replacement file can be up to ${MAX_SERVER_VIDEO_MB} MB. Upload this one as a new video.`));
    const form = new FormData();
    if (changeNote) form.append('changeNote', changeNote);
    form.append('file', file);
    return sendFile('PUT', `/documents/items/${id}/file`, form, onProgress);
  },
  createNote: (body: { title: string; body: string; description?: string; folderId?: string | null }) =>
    authFetch<DocItemDetail>(STAFF_KEYS, '/documents/items/note', { method: 'POST', body }),

  item: (id: string) => authFetch<DocItemDetail>(STAFF_KEYS, `/documents/items/${id}`),
  updateItem: (id: string, body: { title?: string; description?: string | null; folderId?: string | null; body?: string; changeNote?: string }) =>
    authFetch<DocItemDetail>(STAFF_KEYS, `/documents/items/${id}`, { method: 'PATCH', body }),
  deleteItem: (id: string) => authFetch(STAFF_KEYS, `/documents/items/${id}`, { method: 'DELETE' }),

  preview: (id: string) => authFetch<{ html: string | null }>(STAFF_KEYS, `/documents/items/${id}/preview`),
  /** A temporary in-page link to the PDF (revoke it when done). */
  pdfUrl: (id: string) => authFileUrl(STAFF_KEYS, `/documents/items/${id}/content`),
  /** Link for the in-app video player; the server refuses it outside a <video> element for Employees. */
  videoUrl: async (id: string) => {
    const { token } = await authFetch<{ token: string }>(STAFF_KEYS, `/documents/items/${id}/stream-token`, { method: 'POST' });
    return `${BASE}/documents/items/${id}/stream?t=${encodeURIComponent(token)}`;
  },

  /** Admin / Super Admin only (the server refuses everyone else). */
  async download(id: string, fileName: string, versionId?: string) {
    const url = await authFileUrl(STAFF_KEYS, `/documents/items/${id}/download${q({ versionId })}`);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  },
};

export const formatSize = (bytes?: number | null) => {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
};

export const kindLabel = (item: Pick<DocItem, 'kind' | 'format'>) =>
  item.kind === 'video' ? 'Video' : item.kind === 'note' ? 'Note' : item.format === 'pdf' ? 'PDF' : 'Word';
