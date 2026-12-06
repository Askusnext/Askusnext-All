import type { Metadata, Viewport } from 'next'
import type { ReactNode } from 'react'
import './globals.css'
import { Providers } from './providers'

export const metadata: Metadata = {
  publisher: 'Askus Insurance',
  title: 'Askus Insurance | Compare Insurance Plans',
  description: 'Askus Insurance: explore insurance, compare plans and plan your financial future.',
}
export const viewport: Viewport = { themeColor: '#0065ff' }

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Sets the saved (or system) theme before first paint so the page never flashes the wrong colours. */}
        <script dangerouslySetInnerHTML={{ __html: "try{var t=localStorage.getItem('nx-theme');if(t==='dark'||(!t&&matchMedia('(prefers-color-scheme: dark)').matches))document.documentElement.classList.add('dark')}catch(e){}" }} />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link href="https://fonts.googleapis.com/css2?family=Roboto:wght@400;500;700;800&family=Inter:wght@400;500;600;700&family=Poppins:wght@400;500;600;700&display=swap" rel="stylesheet" />
      </head>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  )
}
