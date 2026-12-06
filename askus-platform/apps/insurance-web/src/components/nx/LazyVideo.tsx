'use client'

import { useEffect, useRef, useState } from 'react'

/**
 * Background video with the same smart loading as the Nalam site:
 *  1. The poster paints first, so nothing waits on the network.
 *  2. The file is buffered early (straight away for heroes, ~1200px before it scrolls in otherwise).
 *  3. It plays while visible and pauses when it leaves, saving battery and the decoder.
 * Phones get a sibling `-m.mp4` (lighter encode) when it exists. People who prefer reduced motion, or have
 * data saver on, keep the poster. If the file is missing the video quietly hides and whatever sits behind it shows.
 */
export default function LazyVideo({ src, poster, className = '', eager = false }: { src: string; poster?: string; className?: string; eager?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    const v = ref.current
    if (!v) return
    const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || saveData) return
    const small = window.matchMedia('(max-width: 767px)').matches
    v.muted = true
    let started = false
    let triedFull = !small
    const load = (file: string) => { v.src = file; v.load() }
    const start = () => { if (started) return; started = true; v.preload = 'auto'; load(small ? src.replace(/\.mp4$/, '-m.mp4') : src) }
    // No light phone encode? Fall back to the desktop file. No file at all? Stay hidden.
    const onError = () => { if (!triedFull) { triedFull = true; load(src) } else setReady(false) }
    const onData = () => setReady(true)
    v.addEventListener('error', onError)
    v.addEventListener('loadeddata', onData)
    if (eager) start()
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) { start(); v.play().catch(() => {}) } else if (started) v.pause()
    }, { rootMargin: eager ? '100px 0px' : '1200px 0px' })
    io.observe(v)
    return () => { io.disconnect(); v.removeEventListener('error', onError); v.removeEventListener('loadeddata', onData) }
  }, [src, eager])

  return (
    <video
      ref={ref}
      muted loop playsInline preload="none" poster={poster} aria-hidden tabIndex={-1} disablePictureInPicture
      onContextMenu={(e) => e.preventDefault()}
      className={className}
      style={{ pointerEvents: 'none', opacity: ready ? 1 : 0, transition: 'opacity 1s' }}
    />
  )
}
