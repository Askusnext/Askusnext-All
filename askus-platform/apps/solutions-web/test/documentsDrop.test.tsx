import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import DocumentsPage from '../src/views/DocumentsPage';
import { documentsApi } from '../src/api/documents';

const files = (...names: string[]) => ({ dataTransfer: { types: ['Files'], files: names.map((n) => new File(['x'], n)) } });

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }));
  vi.spyOn(documentsApi, 'browse').mockResolvedValue({ folder: { id: 'f1', name: 'Insurance' }, breadcrumbs: [], folders: [], items: [], rights: { canManage: true } } as never);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const open = async () => {
  const upload = vi.spyOn(documentsApi, 'upload').mockResolvedValue({ id: 'i1' } as never);
  const view = render(<MemoryRouter initialEntries={['/documents?folder=f1']}><DocumentsPage /></MemoryRouter>);
  await waitFor(() => expect(documentsApi.browse).toHaveBeenCalledTimes(1));
  return { upload, view };
};

describe('adding files to a folder', () => {
  it('uploads what is dropped straight into the open folder and lists it, with no dialog', async () => {
    const { upload } = await open();
    fireEvent.dragOver(window, files('a.xlsx'));
    expect(await screen.findByText(/Drop to upload to “Insurance”/)).toBeTruthy();
    fireEvent.drop(window, files('a.xlsx', 'virus.exe', 'b.pdf'));
    await waitFor(() => expect(documentsApi.browse).toHaveBeenCalledTimes(2));
    expect(upload.mock.calls.map(([f, to]) => [f.name, to.folderId])).toEqual([['a.xlsx', 'f1'], ['b.pdf', 'f1']]);
    expect(screen.queryByText(/Drop to upload/)).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(await screen.findByText(/virus.exe: Only PDF/)).toBeTruthy();
  });

  it('uploads as soon as files are chosen', async () => {
    const { upload } = await open();
    fireEvent.change(screen.getByLabelText('Choose files to upload'), { target: { files: [new File(['x'], 'a.pdf')] } });
    await waitFor(() => expect(upload).toHaveBeenCalledTimes(1));
  });

  it('leaves dragged text alone', async () => {
    const { upload } = await open();
    fireEvent.dragOver(window, { dataTransfer: { types: ['text/plain'], files: [] } });
    fireEvent.drop(window, { dataTransfer: { types: ['text/plain'], files: [] } });
    expect(screen.queryByText(/Drop to upload/)).toBeNull();
    expect(upload).not.toHaveBeenCalled();
  });
});
