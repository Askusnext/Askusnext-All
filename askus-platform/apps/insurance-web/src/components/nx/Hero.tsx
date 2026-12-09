'use client'

import { motion, useReducedMotion, useScroll, useTransform } from 'framer-motion'
import { ArrowRight, Phone } from 'lucide-react'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { OFFLINE_CASHBACK } from '../../lib/offline'
import { HELPLINE, PRODUCTS } from '../../lib/products'
import LazyVideo from './LazyVideo'

// The 3D scene (three.js) is a separate download that only desktop-class screens ever fetch.
const Shield3D = lazy(() => import('./Shield3D'))
import { Counter, EASE } from './motion'

const word = { hidden: { opacity: 0, y: '105%' }, visible: (i: number) => ({ opacity: 1, y: '0%', transition: { delay: 0.5 + i * 0.12, duration: 1, ease: EASE } }) }
const letter = { hidden: { opacity: 0, y: '60%', rotateX: -85 }, visible: (i: number) => ({ opacity: 1, y: '0%', rotateX: 0, transition: { delay: 0.55 + i * 0.04, duration: 1.1, ease: EASE } }) }

/** Phones animate per word (cheap); wider screens flip each letter up in 3D. Letters stay grouped by word so a word never splits. */
function Line({ text, start, perLetter, accent }: { text: string; start: number; perLetter: boolean; accent?: boolean }) {
  const cls = accent ? 'nx-accent' : ''
  let n = 0
  return (
    <span className="block overflow-hidden pb-[0.08em]" style={perLetter ? { perspective: '1100px' } : undefined}>
      {text.split(' ').map((w, wi, all) =>
        perLetter ? (
          <span key={wi} className="inline-block whitespace-nowrap">
            {w.split('').map((ch) => (
              <motion.span key={n} custom={start + n++} variants={letter} initial="hidden" animate="visible" className={`inline-block origin-bottom ${cls}`}>{ch}</motion.span>
            ))}
            {wi < all.length - 1 && <span className="inline-block w-[0.28em]" />}
          </span>
        ) : (
          <motion.span key={wi} custom={start / 6 + wi} variants={word} initial="hidden" animate="visible" className={`mr-[0.25em] inline-block ${cls}`}>{w}</motion.span>
        ),
      )}
    </span>
  )
}

export default function Hero() {
  const ref = useRef<HTMLElement>(null)
  const reduce = useReducedMotion()
  const [wide, setWide] = useState(false)
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 768px)')
    const on = () => setWide(mq.matches)
    on(); mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start start', 'end start'] })
  const yBg = useTransform(scrollYProgress, [0, 1], ['0%', reduce ? '0%' : '16%'])
  const yText = useTransform(scrollYProgress, [0, 1], [0, reduce ? 0 : 80])
  const fade = useTransform(scrollYProgress, [0, 0.7], [1, 0])
  const perLetter = wide && !reduce
  const [show3d, setShow3d] = useState(false)
  useEffect(() => {
    const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData
    const ok = (() => { try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')) } catch { return false } })()
    setShow3d(wide && !reduce && !saveData && ok)
  }, [wide, reduce])

  return (
    <section ref={ref} className="nx-hero" aria-labelledby="hero-title">
      {/* Layer 1: the poster / gradient that shows until (or instead of) the video */}
      <div className="nx-aurora" aria-hidden><i /><i /><i /></div>
      {/* Layer 2: hero film. Drop /public/videos/hero.mp4 in and it fades in over the poster. */}
      <motion.div style={{ y: yBg }} className="nx-video" aria-hidden>
        <LazyVideo eager src="/videos/hero.mp4" poster="/videos/hero-poster.webp" className="nx-video-el" />
      </motion.div>
      {/* Layer 3: cinematic grade, darkest behind the text */}
      <div className="nx-grade" aria-hidden />

      {show3d && <Suspense fallback={null}><Shield3D /></Suspense>}

      <div className="nx-hero-inner">
        <motion.div style={{ y: yText, opacity: fade }} className="nx-hero-copy">
          <motion.span initial={reduce ? false : { opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2, duration: 0.7 }} className="nx-pill">
            <i aria-hidden /> Askus Insurance · Plan before you buy
          </motion.span>
          <h1 id="hero-title" className="nx-title">
            <Line text="Insurance that" start={0} perLetter={perLetter} />
            <Line text="moves with you." start={14} perLetter={perLetter} accent />
          </h1>
          <motion.p initial={reduce ? false : { opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 1.3, duration: 0.8 }} className="nx-lede">
            Cover for your car, bike, health and family. Compare plans online, or let our team handle the paperwork for you.
          </motion.p>
          <motion.div initial={reduce ? false : { opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 1.5, duration: 0.8 }} className="nx-cta">
            <a href="#products" className="nx-btn nx-btn-gold">Explore covers <ArrowRight size={17} /></a>
            <a href={`tel:+91${HELPLINE}`} className="nx-btn nx-btn-ghost"><Phone size={16} /> Talk to an expert</a>
          </motion.div>
          <motion.ul initial={reduce ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 1.8, duration: 0.9 }} className="nx-stats">
            <li><b><Counter to={PRODUCTS.length} /></b><span>Cover types</span></li>
            <li><b><Counter to={OFFLINE_CASHBACK.car ?? 0} prefix="₹" /></b><span>Car cashback</span></li>
            <li><b><Counter to={OFFLINE_CASHBACK.bike ?? 0} prefix="₹" /></b><span>Bike cashback</span></li>
          </motion.ul>
        </motion.div>

      </div>
      <a href="#products" className="nx-scroll" aria-label="Scroll to products"><span /></a>
    </section>
  )
}
