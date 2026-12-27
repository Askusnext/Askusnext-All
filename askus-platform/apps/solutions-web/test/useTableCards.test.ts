import { afterEach, describe, expect, it } from 'vitest';
import { labelTable } from '../src/hooks/useTableCards';

const make = (html: string) => { document.body.innerHTML = html; return [...document.querySelectorAll('table')]; };
const labels = (t: HTMLTableElement, row = 0) => [...t.tBodies[0].rows[row].cells].map((c) => c.dataset.label);

describe('labelTable', () => {
  afterEach(() => { document.body.innerHTML = ''; });

  it('writes the heading of its column on every cell', () => {
    const [t] = make('<table><thead><tr><th>Name</th><th><div>Mon</div><div>21</div></th><th><span class="ant-table-column-title">Amount</span><i>sort</i></th><th></th></tr></thead><tbody><tr><td>A</td><td>8</td><td>5</td><td><button>Edit</button></td></tr></tbody></table>');
    labelTable(t);
    expect(t.dataset.cards).toBe('1');
    expect(labels(t)).toEqual(['Name', 'Mon 21', 'Amount', '']);
  });

  it('keeps the columns right after a cell that spans several, and skips opened rows', () => {
    const [t] = make('<table><thead><tr><th>A</th><th>B</th><th>C</th><th>D</th></tr></thead><tbody><tr><td colspan="2">x</td><td>c</td><td>d</td></tr><tr class="ant-table-expanded-row"><td colspan="4">more</td></tr></tbody></table>');
    labelTable(t);
    expect(labels(t)).toEqual(['', 'C', 'D']);
    expect(labels(t, 1)).toEqual([undefined]);
  });

  it('leaves a small table that fits as it is', () => {
    const [t] = make('<div><table><thead><tr><th>A</th><th>B</th></tr></thead><tbody><tr><td>1</td><td>2</td></tr></tbody></table></div>');
    labelTable(t);
    expect(t.dataset.cards).toBeUndefined();
  });

  it('finds a heading that antd keeps in a table of its own', () => {
    const [head, body] = make('<div class="ant-table"><div class="ant-table-header"><table><thead><tr><th>A</th><th>B</th><th>C</th><th>D</th></tr></thead></table></div><div class="ant-table-body"><table><tbody><tr><td>1</td><td>2</td><td>3</td><td>4</td></tr></tbody></table></div></div>');
    labelTable(head); labelTable(body);
    expect(head.dataset.cards).toBeUndefined();
    expect(labels(body)).toEqual(['A', 'B', 'C', 'D']);
  });

  it('labels a table inside an opened row by its own headings', () => {
    const [outer, inner] = make('<table><thead><tr><th>A</th><th>B</th><th>C</th><th>D</th></tr></thead><tbody><tr><td><table><thead><tr><th>P</th><th>Q</th><th>R</th><th>S</th></tr></thead><tbody><tr><td>1</td><td>2</td><td>3</td><td>4</td></tr></tbody></table></td><td>b</td><td>c</td><td>d</td></tr></tbody></table>');
    labelTable(outer); labelTable(inner);
    expect(labels(outer)).toEqual(['A', 'B', 'C', 'D']);
    expect(labels(inner)).toEqual(['P', 'Q', 'R', 'S']);
  });
});
