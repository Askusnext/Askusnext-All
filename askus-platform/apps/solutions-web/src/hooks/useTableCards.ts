import { useEffect } from 'react';

/** Phones: the width under which src/styles/mobile.css shows wide tables as cards. */
export const PHONE = '(max-width: 640px)';

const own = (table: HTMLTableElement, rows: string) => [...table.querySelectorAll<HTMLTableRowElement>(rows)].filter((r) => r.closest('table') === table);

/** The words of a heading, with a space between its lines ("Mon" over "21" reads "Mon 21"). */
function words(el: Element) {
  const out: string[] = [];
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) out.push(walk.currentNode.textContent ?? '');
  return out.join(' ').replace(/\s+/g, ' ').trim();
}

/**
 * Tells the stylesheet what each cell of a table is: `data-label` on the cell is its column's heading, `data-cards` on the
 * table makes it one card per row. React does not know these attributes, so it leaves them alone.
 */
export function labelTable(table: HTMLTableElement) {
  if (table.closest('.ant-table-header')) return;
  // A table whose heading stays in view keeps that heading in a table of its own.
  const box = table.closest('.ant-table');
  const headTable = own(table, 'thead tr').length ? table : box?.querySelector<HTMLTableElement>('.ant-table-header table') ?? table;
  const headRows = own(headTable, 'thead tr');
  const head = headRows[headRows.length - 1];
  if (!head) return;
  const labels: string[] = [];
  for (const th of head.cells) for (let i = 0; i < (th.colSpan || 1); i++) labels.push(words(th.querySelector('.ant-table-column-title') ?? th));
  const scroller = table.parentElement;
  const tooWide = !!scroller && scroller.clientWidth > 0 && scroller.scrollWidth > scroller.clientWidth + 1;
  if (!table.dataset.cards) {
    if (labels.length < 4 && !tooWide) return;
    table.dataset.cards = '1';
  }
  for (const row of own(table, 'tbody > tr, tfoot > tr')) {
    if (row.matches('.ant-table-expanded-row, .ant-table-placeholder, .ant-table-measure-row')) continue;
    let at = 0;
    for (const cell of row.cells) {
      // A cell across several columns speaks for itself.
      const label = cell.colSpan > 1 ? '' : labels[at] ?? '';
      if (cell.dataset.label !== label) cell.dataset.label = label;
      at += cell.colSpan || 1;
    }
  }
}

/** Keeps every wide table of the app readable on a phone, also the ones in dialogs. Plain tables join with the class `m-cards`. */
export function useTableCards() {
  useEffect(() => {
    if (typeof window.matchMedia !== 'function' || typeof MutationObserver !== 'function') return undefined;
    const phone = window.matchMedia(PHONE);
    let frame = 0;
    const run = () => {
      frame = 0;
      if (phone.matches) document.querySelectorAll<HTMLTableElement>('.ant-table table, table.m-cards').forEach(labelTable);
    };
    const soon = () => { if (!frame && phone.matches) frame = requestAnimationFrame(run); };
    const seen = new MutationObserver(soon);
    seen.observe(document.body, { childList: true, subtree: true, characterData: true });
    phone.addEventListener('change', soon);
    // A tab that opens shows a table that had no width before.
    document.addEventListener('click', soon);
    soon();
    return () => { seen.disconnect(); phone.removeEventListener('change', soon); document.removeEventListener('click', soon); cancelAnimationFrame(frame); };
  }, []);
}
