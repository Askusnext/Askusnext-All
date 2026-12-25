/** The files being uploaded right now, for the progress alert in the middle of the screen (see UploadProgress). */
export interface ActiveUpload { id: number; name: string; pct: number }

/** Files sent one after another keep the alert open between them instead of making it flicker. */
const LINGER_MS = 350;

let active: ActiveUpload[] = [];
let nextId = 1;
const listeners = new Set<() => void>();
const set = (next: ActiveUpload[]) => { active = next; listeners.forEach((l) => l()); };

export const activeUploads = () => active;
export const onUploadsChange = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

/** Runs an upload with the alert showing until it has finished or failed. `work` reports how much has been sent, in percent. */
export async function trackUpload<T>(name: string, work: (onProgress: (pct: number) => void) => Promise<T>): Promise<T> {
  const id = nextId++;
  // One that has just finished makes way for this one.
  set([...active.filter((u) => u.pct <= 100), { id, name, pct: 0 }]);
  const update = (pct: number) => set(active.map((u) => (u.id === id ? { ...u, pct } : u)));
  try {
    return await work((pct) => update(Math.min(100, Math.max(0, Math.round(pct)))));
  } catch (e) {
    set(active.filter((u) => u.id !== id));
    throw e;
  } finally {
    if (active.some((u) => u.id === id)) {
      update(DONE);
      setTimeout(() => { if (active.some((u) => u.id === id)) set(active.filter((u) => u.id !== id)); }, LINGER_MS);
    }
  }
}

/** Past 100: everything is saved, and the entry is only waiting to be taken away. */
export const DONE = 101;

/** Sends a file or form with progress (fetch cannot report it). Answers like fetch does: only a lost connection rejects. */
export function sendWithProgress(method: string, url: string, headers: Record<string, string>, body: XMLHttpRequestBodyInit, onProgress?: (pct: number) => void): Promise<Response> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method, url);
    Object.entries(headers).forEach(([k, v]) => xhr.setRequestHeader(k, v));
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress?.((e.loaded / e.total) * 100); };
    xhr.onload = () => {
      const type = xhr.getResponseHeader('Content-Type');
      resolve(new Response([204, 205, 304].includes(xhr.status) ? null : xhr.responseText, { status: xhr.status, statusText: xhr.statusText, headers: type ? { 'Content-Type': type } : {} }));
    };
    xhr.onerror = () => reject(new Error('Upload failed. Check your connection and try again.'));
    xhr.send(body);
  });
}

/** Puts a file straight into storage through its signed link. */
export async function putFile(url: string, file: File, contentType: string, onProgress?: (pct: number) => void, failed = 'Upload failed. Please try again.') {
  const res = await sendWithProgress('PUT', url, { 'Content-Type': contentType }, file, onProgress);
  if (!res.ok) throw new Error(failed);
}
