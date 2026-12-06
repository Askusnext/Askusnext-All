'use client'

import { Moon, Sun } from 'lucide-react'
import { useEffect, useState } from 'react'

/** Light / dark switch. The initial class is set by an inline script in the layout so the page never flashes. */
export default function ThemeToggle() {
  const [dark, setDark] = useState(false)
  useEffect(() => { setDark(document.documentElement.classList.contains('dark')) }, [])
  const flip = () => {
    const next = !dark
    setDark(next)
    document.documentElement.classList.toggle('dark', next)
    try { localStorage.setItem('nx-theme', next ? 'dark' : 'light') } catch { /* private mode */ }
  }
  return (
    <button type="button" className="icon-button nx-theme" onClick={flip} aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'} aria-pressed={dark}>
      {dark ? <Sun /> : <Moon />}
    </button>
  )
}
