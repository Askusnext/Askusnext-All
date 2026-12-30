import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Button, Form } from 'antd';
import FileField from '../src/components/FileField';
import { attachmentMime, checkAttachment } from '../src/api/chat';
import { checkReceipt } from '../src/api/pettyCash';
import { fileMime, isExcelName, openLocalFile } from '../src/lib/fileTypes';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const file = (name: string, type = '') => new File(['x'], name, { type });
afterEach(cleanup);
// The picture list makes a small preview, which jsdom cannot.
Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => undefined });

describe('Excel uploads', () => {
  it('goes by the name, as a computer without Office gives no type', () => {
    expect(fileMime(file('Rates.XLSX'))).toBe(XLSX);
    expect(fileMime(file('old.xls'))).toBe('application/vnd.ms-excel');
    expect(fileMime(file('a.png', 'image/png'))).toBe('image/png');
    expect(fileMime(file('list.csv', 'application/vnd.ms-excel'))).toBe(''); // a .csv is not an Excel file
    expect(isExcelName('photo.jpg')).toBe(false);
  });

  it('is taken by chat and petty cash', () => {
    expect(checkAttachment(file('rates.xlsx'))).toBeNull();
    expect(attachmentMime(file('rates.xlsx'))).toBe(XLSX);
    expect(checkAttachment(file('list.csv', 'application/vnd.ms-excel'))).toMatch(/Excel/);
    expect(checkReceipt(file('bill.xls'))).toBeNull();
    expect(checkReceipt(file('bill.exe'))).toMatch(/Excel/);
  });

  const form = (min: number, photos: boolean) => {
    const done = vi.fn();
    const { container } = render(<Form onFinish={done}><FileField name="f" label="Files" min={min} max={5} photos={photos} /><Button htmlType="submit">Save</Button></Form>);
    const input = container.querySelector('input[type=file]') as HTMLInputElement;
    return { done, input };
  };

  it('is taken by a work item file field', async () => {
    const { done, input } = form(1, false);
    expect(input.accept).toContain('.xlsx');
    fireEvent.change(input, { target: { files: [file('rates.xlsx')] } });
    await screen.findByText('rates.xlsx');
    fireEvent.click(screen.getByText('Save'));
    await waitFor(() => expect(done).toHaveBeenCalled());
  });

  it('can be added to vehicle photos, but does not count as one', async () => {
    const { done, input } = form(2, true);
    fireEvent.change(input, { target: { files: [file('a.png', 'image/png'), file('list.xlsx')] } });
    await screen.findByText('list.xlsx');
    fireEvent.click(screen.getByText('Save'));
    expect(await screen.findByText(/at least 2 photos \(1 added\)/)).toBeTruthy();
    expect(done).not.toHaveBeenCalled();
  });

  it('is downloaded under its own name; a picture opens in a tab', () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    let name = '';
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { name = this.download; });
    openLocalFile('blob:1', 'rates.xlsx');
    expect(name).toBe('rates.xlsx');
    expect(open).not.toHaveBeenCalled();
    openLocalFile('blob:2', 'a.png');
    expect(open).toHaveBeenCalledTimes(1);
    click.mockRestore(); open.mockRestore();
  });
});
