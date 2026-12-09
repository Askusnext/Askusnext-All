import React, { useEffect, useRef, useState } from 'react'

/**
 * Holds the 3D coin scene. It sticks to the screen only while the home page's dark area is on screen,
 * so the header and footer are never covered. three.js is a separate download that starts after first paint.
 * No WebGL (or it fails) → a soft gold glow is shown instead, and the page still reads perfectly.
 */
export const CoinCanvas: React.FC = () => {
  const ref = useRef<HTMLCanvasElement>(null)
  const [failed, setFailed] = useState(false)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const ok = (() => { try { return !!(document.createElement('canvas').getContext('webgl2') || document.createElement('canvas').getContext('webgl')) } catch { return false } })()
    if (!ok) { setFailed(true); return }
    let stop: (() => void) | undefined
    let cancelled = false
    import('./coinScene')
      .then(({ startCoinScene }) => {
        if (cancelled) return
        stop = startCoinScene(canvas, {
          reduceMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
          small: window.matchMedia('(max-width: 767px)').matches,
        })
        requestAnimationFrame(() => setReady(true))
      })
      .catch(() => setFailed(true))
    return () => { cancelled = true; stop?.() }
  }, [])

  return (
    <div aria-hidden className="pointer-events-none sticky top-0 z-0 -mb-[100svh] h-[100svh] w-full overflow-hidden">
      <div className="absolute inset-0 bg-[radial-gradient(60%_50%_at_70%_40%,rgba(232,184,74,.22),transparent_70%),#05070d]" />
      {!failed && <canvas ref={ref} className="absolute inset-0 h-full w-full transition-opacity duration-1000" style={{ opacity: ready ? 1 : 0 }} />}
    </div>
  )
}
