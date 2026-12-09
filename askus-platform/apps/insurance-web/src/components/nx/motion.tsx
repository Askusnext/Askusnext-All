'use client'

import { animate, motion, useInView, useMotionValue, useReducedMotion, useSpring } from 'framer-motion'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import Lenis from 'lenis'

export const EASE = [0.22, 1, 0.36, 1] as const

/** Fades and lifts its children into view once, as they scroll in. */
export function Reveal({ children, delay = 0, y = 28, className = '' }: { children: ReactNode; delay?: number; y?: number; className?: string }) {
  const reduce = useReducedMotion()
  return (
    <motion.div
      className={className}
      initial={reduce ? false : { opacity: 0, y }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '0px 0px -12% 0px' }}
      transition={{ duration: 0.8, delay, ease: EASE }}
    >
      {children}
    </motion.div>
  )
}

/** Pointer-driven 3D tilt and a moving glare for a card. Mouse only: touch and reduced-motion get a still card. */
export function useTilt(max = 7) {
  const reduce = useReducedMotion()
  const rx = useMotionValue(0)
  const ry = useMotionValue(0)
  const rotateX = useSpring(rx, { stiffness: 180, damping: 18 })
  const rotateY = useSpring(ry, { stiffness: 180, damping: 18 })
  return {
    style: { rotateX, rotateY, transformPerspective: 900 },
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
      if (reduce || e.pointerType !== 'mouse') return
      const r = e.currentTarget.getBoundingClientRect()
      const px = (e.clientX - r.left) / r.width, py = (e.clientY - r.top) / r.height
      ry.set((px - 0.5) * max * 2); rx.set(-(py - 0.5) * max * 2)
      e.currentTarget.style.setProperty('--gx', `${px * 100}%`); e.currentTarget.style.setProperty('--gy', `${py * 100}%`)
    },
    onPointerLeave: () => { rx.set(0); ry.set(0) },
  }
}

/** Counts up to `to` when scrolled into view. */
export function Counter({ to, prefix = '', suffix = '' }: { to: number; prefix?: string; suffix?: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  const inView = useInView(ref, { once: true })
  const reduce = useReducedMotion()
  const [n, setN] = useState(reduce ? to : 0)
  useEffect(() => {
    if (!inView || reduce) return
    const c = animate(0, to, { duration: 1.6, ease: EASE, onUpdate: (v) => setN(Math.round(v)) })
    return () => c.stop()
  }, [inView, reduce, to])
  return <span ref={ref}>{prefix}{n.toLocaleString('en-IN')}{suffix}</span>
}

/** Adds a scroll-in reveal to the older sections of the page without rewriting each one. Classes are added by script, so no JS means nothing is hidden. */
export function AutoReveal() {
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const els = Array.from(document.querySelectorAll<HTMLElement>('.nx-root main > section:not(.nx-hero):not(.nx-section), .nx-root footer'))
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('nx-in'); io.unobserve(e.target) } })
    }, { rootMargin: '0px 0px -10% 0px', threshold: 0.05 })
    els.forEach((el) => { el.classList.add('nx-rv'); io.observe(el) })
    return () => { io.disconnect(); els.forEach((el) => el.classList.remove('nx-rv', 'nx-in')) }
  }, [])
  return null
}

/** Lenis smooth scrolling. Off for people who prefer reduced motion, and never touches the modals' own scrolling. */
export function SmoothScroll() {
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    // Anything inside a modal (the offline form is a native <dialog>), a menu or a scrollable control keeps its own native scrolling.
    const lenis = new Lenis({ duration: 1.1, anchors: { offset: -80 }, prevent: (node) => !!(node as HTMLElement).closest?.('dialog, [role="dialog"], [data-lenis-prevent], .modal, .journey-viewport, .dropdown, textarea, select') })
    let raf = 0
    const loop = (t: number) => { lenis.raf(t); raf = requestAnimationFrame(loop) }
    raf = requestAnimationFrame(loop)
    return () => { cancelAnimationFrame(raf); lenis.destroy() }
  }, [])
  return null
}
