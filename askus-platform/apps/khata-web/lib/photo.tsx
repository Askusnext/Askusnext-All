'use client';
import { type ChangeEvent, useEffect, useState } from 'react';
import { api, blob } from './api';
import { useShop } from './shop';
import { cx, useToast } from './ui';

/** Shows a photo that only this shop may see. */
export function Picture({ id, ...p }: { id: string; className?: string; alt?: string }) {
  const { base } = useShop();
  return <Shown path={`${base}/files/${id}`} {...p} />;
}
/** Any file that needs a login to open. */
export function Shown({ path, className, alt = 'Attached photo' }: { path: string; className?: string; alt?: string }) {
  const [file, setFile] = useState<{ url: string; pdf: boolean } | null>(null);
  useEffect(() => { let u: string | undefined, gone = false; blob(path).then((b) => { if (!gone) setFile({ url: (u = URL.createObjectURL(b)), pdf: b.type === 'application/pdf' }); }).catch(() => {}); return () => { gone = true; if (u) URL.revokeObjectURL(u); }; }, [path]);
  if (!file) return <span className={cx('block animate-pulse bg-paper-deep', className)} />;
  // eslint-disable-next-line @next/next/no-img-element
  return file.pdf ? <a href={file.url} target="_blank" rel="noreferrer" className="font-medium text-petrol underline">Open the attached PDF</a> : <a href={file.url} target="_blank" rel="noreferrer"><img src={file.url} alt={alt} className={className} /></a>;
}
/** Phone photos are 3 to 8 MB. Shrinking them first keeps uploads quick and storage cheap. */
export async function shrink(file: File, most: number, type: string): Promise<Blob> {
  const img = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const k = Math.min(1, most / Math.max(img.width, img.height));
  const c = Object.assign(document.createElement('canvas'), { width: Math.round(img.width * k), height: Math.round(img.height * k) });
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('bad image'))), type, 0.75));
}
export const fileLook = 'w-full text-[15px] file:mr-3 file:h-9 file:cursor-pointer file:rounded-md file:border file:border-solid file:border-line file:bg-white file:px-3 file:font-semibold';
/** Picks, shrinks and holds a photo. `upload` sends it and answers its id, or `was` when nothing was picked. */
export function usePhoto(was: string | null | undefined, most = 1400, type: 'image/jpeg' | 'image/png' = 'image/jpeg') {
  const { base } = useShop();
  const toast = useToast();
  const [photo, setPhoto] = useState<Blob | null>(null);
  /** Keeps a file that came from somewhere else on the page, such as a bill that was just read. */
  const hold = async (f: File | null) => setPhoto(!f ? null : f.type === 'application/pdf' ? f : await shrink(f, most, type));
  const pick = async (e: ChangeEvent<HTMLInputElement>) => { const f = e.target.files?.[0]; if (!f) return setPhoto(null); try { setPhoto(await shrink(f, most, type)); } catch { e.target.value = ''; toast('That file is not a photo this browser can open', true); } };
  const upload = async (): Promise<string | undefined> => { if (!photo) return was ?? undefined; const f = new FormData(); f.append('file', photo, 'photo'); return (await api<{ id: string }>('POST', `${base}/files`, f)).id; };
  return { input: <input type="file" accept="image/*" onChange={pick} className={fileLook} />, picked: !!photo, upload, hold };
}
