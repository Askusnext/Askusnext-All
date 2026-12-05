import { describe, expect, it } from 'vitest';
import { createEvent, fireEvent, render, screen } from '@testing-library/react';
import { ProtectedDocView } from '../src/components/ProtectedDocView';

const prevented = (el: HTMLElement, type: 'copy' | 'cut' | 'contextMenu' | 'dragStart') => {
  const ev = createEvent[type](el);
  fireEvent(el, ev);
  return ev.defaultPrevented;
};

describe('document viewer copy protection', () => {
  it('view-only readers (Employees) cannot copy, cut, right-click or drag, and see a name watermark', () => {
    const { container } = render(<ProtectedDocView locked viewer="Eve Employee"><p>Secret process</p></ProtectedDocView>);
    const text = screen.getByText('Secret process');
    for (const t of ['copy', 'cut', 'contextMenu', 'dragStart'] as const) expect({ t, blocked: prevented(text, t) }).toEqual({ t, blocked: true });
    expect(container.querySelector('.docs-protected')).not.toBeNull();
    expect(container.querySelector('.docs-watermark')?.textContent).toContain('Eve Employee');
    const key = new KeyboardEvent('keydown', { key: 'c', ctrlKey: true, cancelable: true });
    window.dispatchEvent(key);
    expect(key.defaultPrevented).toBe(true);
  });

  it('Admins can copy normally', () => {
    const { container } = render(<ProtectedDocView locked={false} viewer="Alice Admin"><p>Process</p></ProtectedDocView>);
    expect(prevented(screen.getByText('Process'), 'copy')).toBe(false);
    expect(container.querySelector('.docs-watermark')).toBeNull();
  });
});
