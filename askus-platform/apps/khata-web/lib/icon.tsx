import { cx } from './btn';
/** One outline set, drawn on a 24px grid. */
const D = {
  home: 'M4 11.5 12 4l8 7.5V20h-5.5v-5.5h-5V20H4z', khata: 'M12 4v16M9 7H5M9 12H3.5M9 17H6M15 7h5M15 12h3M15 17h4.5',
  bill: 'M6 3.5h12v17l-3-2-3 2-3-2-3 2zM9 8.5h6M9 12.5h6', box: 'm4 8 8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8',
  cash: 'M3 6.5h18v11H3zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5M6 12h.01M18 12h.01', expense: 'M12 3.5v11M7.5 10.5l4.5 4.5 4.5-4.5M5 20h14',
  staff: 'M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8M4.5 20.5c0-3.6 3.2-5.5 7.5-5.5s7.5 1.9 7.5 5.5', report: 'M5 20v-9M12 20V4M19 20v-6',
  settings: 'M4 7h9M19 7h1M4 17h1M11 17h9M16 4.5v5M8 14.5v5', search: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13M15.5 15.5 20 20', menu: 'M4 7h16M4 12h16M4 17h16',
  close: 'M6 6l12 12M18 6 6 18', plus: 'M12 5v14M5 12h14', down: 'm6 9 6 6 6-6', left: 'm14 6-6 6 6 6', right: 'm10 6 6 6-6 6', bell: 'M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.5h-15zM10 20.5h4',
  qr: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 18h2v2h-2zM18 14h2M14 18v2', shop: 'M4 9.5 5.5 4h13L20 9.5M4 9.5a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0 2.7 2.7 0 0 0 5.3 0M5.5 12v8h13v-8M10 20v-4.5h4V20',
  help: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16M9.7 9.8a2.4 2.4 0 1 1 3.4 2.2c-.8.4-1.1.9-1.1 1.6M12 16.4h.01',
  clock: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16M12 8v4.5l3 1.5', file: 'M6 3.5h8l4 4v13H6zM14 3.5v4h4M9 13h6M9 16.5h4', edit: 'M4.5 19.5l1-4L16 5l3 3L8.5 18.5z', camera: 'M4 7.5h4l1.5-2.5h5L16 7.5h4V19H4zM12 10a3 3 0 1 0 0 6 3 3 0 0 0 0-6', check: 'm5 12.5 4.5 4.5L19 7.5',
  cart: 'M3.5 4.5H6l2 10.5h9.5L20 8H7M9.5 19.5h.01M16.5 19.5h.01', truck: 'M3 6.5h11V17H3zM14 10h4l3 3.5V17h-7M7 19.5h.01M17.5 19.5h.01', trend: 'M4 17l5-5.5 3.5 3L20 7M15 7h5v5', scan: 'M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M8 9v6M11 9v6M13.5 9v6M16 9v6', tag: 'M4 4h8l8 8-8 8-8-8zM8.5 8.5h.01', phone: 'M7 3h10v18H7zM11 18h2',
  calendar: 'M4 6h16v14H4zM4 10.5h16M8.5 3.5V8M15.5 3.5V8', link: 'M10 14a4 4 0 0 0 5.7 0l3-3A4 4 0 0 0 13 5.3l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1', star: 'm12 4 2.5 5.2 5.7.8-4.1 4 1 5.7-5.1-2.7-5.1 2.7 1-5.7-4.1-4 5.7-.8z', up: 'm6 15 6-6 6 6', bin: 'M5 7h14M9.5 7V4.5h5V7M7 7l.8 12.5h8.4L17 7M10.5 10.5v5.5M13.5 10.5v5.5', till: 'M4 11h16v9H4zM7 11V6.5h10V11M10 4h4v2.5h-4zM9 15.5h6', card: 'M3.5 6h17v12h-17zM7 10h5M7 13.5h8', repeat: 'M5 11V9.5A3.5 3.5 0 0 1 8.5 6H18M15.5 3.5 18 6l-2.5 2.5M19 13v1.5a3.5 3.5 0 0 1-3.5 3.5H6M8.5 15.5 6 18l2.5 2.5', send: 'M4.5 5 20 12 4.5 19l2-7zM6.5 12H12', print: 'M7 9V4h10v5M7 16H4V9h16v7h-3M7 13.5h10V20H7z',
} as const;
export type IconName = keyof typeof D;
export const Icon = ({ name, className }: { name: IconName; className?: string }) => <svg viewBox="0 0 24 24" aria-hidden className={cx('size-5 shrink-0 fill-none stroke-current', className)} strokeWidth={1.7} strokeLinejoin="round" strokeLinecap="round"><path d={D[name]} /></svg>;
