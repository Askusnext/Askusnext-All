import '@fontsource-variable/anek-latin/standard.css';
import '@fontsource-variable/anek-devanagari/wght.css';
import '@fontsource-variable/anek-tamil/wght.css';
import '@fontsource-variable/anek-gujarati/wght.css';
import '@fontsource-variable/anek-bangla/wght.css';
import '@fontsource-variable/anek-telugu/wght.css';
import '@fontsource-variable/anek-kannada/wght.css';
import '@fontsource-variable/anek-malayalam/wght.css';
import '@fontsource-variable/anek-gurmukhi/wght.css';
import '@fontsource-variable/anek-odia/wght.css';
import './globals.css';
import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { APP_NAME } from '@/lib/format';
import { at } from '@/lib/site';
import { Providers } from './providers';

export const metadata: Metadata = {
  title: { default: `${APP_NAME}: credit, bills and stock for your shop`, template: `%s | ${APP_NAME}` },
  appleWebApp: { capable: true, title: APP_NAME, statusBarStyle: 'default' }, icons: { apple: at('/icon-180.png') },
  description: 'Write down who owes you, send reminders on WhatsApp, make GST bills and track stock, cash and staff. On your phone and computer.',
};
export const viewport: Viewport = { themeColor: '#f4f2ed' };
export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="en-IN"><body><Providers>{children}</Providers></body></html>;
}
