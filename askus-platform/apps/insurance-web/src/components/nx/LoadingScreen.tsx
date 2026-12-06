'use client'

import { AnimatePresence, motion } from 'framer-motion'
import { useEffect, useState } from 'react'

/** Short branded intro, shown once per browser session. Present in the server HTML so there is no flash of the page behind it. */
export default function LoadingScreen() {
  const [show, setShow] = useState(true)
  useEffect(() => {
    const seen = sessionStorage.getItem('nx-intro')
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (seen || reduce) { setShow(false); return }
    sessionStorage.setItem('nx-intro', '1')
    const t = window.setTimeout(() => setShow(false), 1700)
    return () => window.clearTimeout(t)
  }, [])
  return (
    <AnimatePresence>
      {show && (
        <motion.div
          key="intro"
          className="nx-intro"
          role="status"
          aria-label="Loading Askus Insurance"
          exit={{ clipPath: 'inset(0 0 100% 0)' }}
          transition={{ duration: 0.8, ease: [0.76, 0, 0.24, 1] }}
        >
          <svg viewBox="0 0 120 140" width="92" height="108" aria-hidden>
            <path className="nx-intro-shield" d="M60 8l46 16v36c0 36-20 60-46 72-26-12-46-36-46-72V24z" fill="none" stroke="#ffd36b" strokeWidth="6" strokeLinejoin="round" />
            <path className="nx-intro-tick" d="M38 70l16 16 30-34" fill="none" stroke="#fff" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <div className="nx-intro-word"><b>Askus</b> Insurance</div>
          <div className="nx-intro-bar"><span /></div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
