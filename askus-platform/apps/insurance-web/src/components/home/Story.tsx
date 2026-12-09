'use client'

import { motion, useMotionValueEvent, useReducedMotion, useScroll, useTransform, type MotionValue } from 'framer-motion'
import { ArrowRight, Bike, Check, CarFront, CarTaxiFront, FileUp, Gift, HeartPulse, PhoneCall, ShieldCheck, Truck } from 'lucide-react'
import { useRef, useState, type ReactNode } from 'react'
import { Reveal } from '../nx/motion'

const STEPS = [
  { title: 'Pick your cover', text: 'Car, bike, auto, commercial, health or term. Choose what you want to protect.' },
  { title: 'Share a few details', text: 'Upload your RC or enter the basics. We read your documents so there is less to type.' },
  { title: 'We call with quotes', text: 'Our team compares insurers and calls you within 24 hours. You choose, we arrange it.' },
]

const CHIPS = [
  { Icon: CarFront, name: 'Car' }, { Icon: Bike, name: 'Bike' }, { Icon: CarTaxiFront, name: 'Auto' },
  { Icon: Truck, name: 'Commercial' }, { Icon: HeartPulse, name: 'Health' }, { Icon: ShieldCheck, name: 'Term' },
]

/** One card in the 3D stack: it turns in from the side, sits flat while its step is active, then turns away. */
function Layer({ i, p, children }: { i: number; p: MotionValue<number>; children: ReactNode }) {
  // keyframes stay inside 0..1 and strictly increase (scroll-linked animations require it)
  const c = (i + 0.5) / STEPS.length
  const in0 = Math.max(0, c - 0.2), in1 = Math.max(in0 + 0.001, c - 0.1), out0 = Math.min(0.998, c + 0.1), out1 = Math.min(1, Math.max(out0 + 0.001, c + 0.2))
  const range = [in0, in1, out0, out1]
  const opacity = useTransform(p, range, [i === 0 ? 1 : 0, 1, 1, i === STEPS.length - 1 ? 1 : 0])
  const rotateY = useTransform(p, range, [i === 0 ? 0 : 38, 0, 0, i === STEPS.length - 1 ? 0 : -38])
  const y = useTransform(p, range, [i === 0 ? 0 : 60, 0, 0, i === STEPS.length - 1 ? 0 : -60])
  const scale = useTransform(p, range, [i === 0 ? 1 : 0.88, 1, 1, i === STEPS.length - 1 ? 1 : 0.88])
  return <motion.div className="nx-story-card" style={{ opacity, rotateY, y, scale, transformPerspective: 1100 }}>{children}</motion.div>
}

export function Story() {
  const ref = useRef<HTMLElement>(null)
  const reduce = useReducedMotion()
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start start', 'end end'] })
  const [active, setActive] = useState(0)
  useMotionValueEvent(scrollYProgress, 'change', (v) => setActive(Math.min(STEPS.length - 1, Math.max(0, Math.floor(v * STEPS.length)))))
  const bar = useTransform(scrollYProgress, [0, 1], ['0%', '100%'])

  return (
    <section ref={ref} className="nx-story" aria-labelledby="story-title">
      <div className="nx-story-pin">
        <div className="nx-wrap nx-story-grid">
          <div className="nx-story-copy">
            <Reveal>
              <span className="nx-eyebrow">How it works</span>
              <h2 id="story-title" className="nx-h2">From quote to covered in <span className="nx-accent">three steps</span></h2>
            </Reveal>
            <ol className="nx-story-steps">
              {STEPS.map((s, i) => (
                <li key={s.title} className={i === active ? 'on' : i < active ? 'done' : ''}>
                  <span className="nx-story-dot">{i < active ? <Check size={15} strokeWidth={3} /> : i + 1}</span>
                  <div><b>{s.title}</b><p>{s.text}</p></div>
                </li>
              ))}
            </ol>
            <div className="nx-story-bar" aria-hidden><motion.i style={{ width: reduce ? '100%' : bar }} /></div>
            <a href="#products" className="nx-btn nx-btn-gold nx-story-cta">Start with your cover <ArrowRight size={17} /></a>
          </div>

          <div className="nx-story-stage" aria-hidden>
            <div className="nx-story-glow" />
            <Layer i={0} p={scrollYProgress}>
              <p className="nx-sc-label">1 · Choose</p>
              <div className="nx-sc-chips">
                {CHIPS.map(({ Icon, name }, k) => <span key={name} className={k === 0 ? 'on' : ''}><Icon size={22} strokeWidth={1.6} />{name}</span>)}
              </div>
            </Layer>
            <Layer i={1} p={scrollYProgress}>
              <p className="nx-sc-label">2 · Details</p>
              <div className="nx-sc-form">
                <span><em>Vehicle number</em><b>KA 01 AB 1234</b></span>
                <span><em>Make and model</em><b>Read from your RC <Check size={14} strokeWidth={3} /></b></span>
                <span className="up"><FileUp size={18} />RC uploaded <Check size={14} strokeWidth={3} /></span>
              </div>
            </Layer>
            <Layer i={2} p={scrollYProgress}>
              <p className="nx-sc-label">3 · Quotes</p>
              <div className="nx-sc-call">
                <span className="ring"><PhoneCall size={26} strokeWidth={1.6} /></span>
                <b>We will call you within 24 hours</b>
                <small>With your best quotes, no obligation</small>
                <span className="gift"><Gift size={16} />Up to ₹500 cashback on car insurance</span>
              </div>
            </Layer>
          </div>
        </div>
      </div>
    </section>
  )
}
