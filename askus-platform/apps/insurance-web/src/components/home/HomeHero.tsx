'use client'

import { motion, useReducedMotion } from 'framer-motion'
import { ArrowRight, Bike, CarFront, CarTaxiFront, FileText, HeartPulse, Search, ShieldCheck, Truck } from 'lucide-react'
import type { SyntheticEvent } from 'react'
import { OFFLINE_CASHBACK } from '../../lib/offline'
import { PRODUCTS, inr } from '../../lib/products'
import { EASE, Reveal, useTilt } from '../nx/motion'

/** Home page product tiles and claims. Clicks on [data-product] / [data-service] are handled by App.
 *  Photos live in /public/img/photos (see docs/insurance-media-prompts.md). Until a photo exists the tile shows a
 *  tinted gradient with a clean icon, so nothing ever looks broken. */

const ART: Record<string, { tint: string; Icon: typeof CarFront }> = {
  car: { tint: 'var(--nx-tint-blue)', Icon: CarFront },
  bike: { tint: 'var(--nx-tint-teal)', Icon: Bike },
  auto: { tint: 'var(--nx-tint-amber)', Icon: CarTaxiFront },
  commercial: { tint: 'var(--nx-tint-violet)', Icon: Truck },
  health: { tint: 'var(--nx-tint-rose)', Icon: HeartPulse },
  term: { tint: 'var(--nx-tint-violet)', Icon: ShieldCheck },
}
const hideIfMissing = (e: SyntheticEvent<HTMLImageElement>) => { e.currentTarget.style.display = 'none' }

const MARQUEE = ['Car insurance', 'Bike insurance', 'Auto insurance', 'Commercial vehicles', 'Health cover', 'Term life cover', 'Claims help', 'Policy renewals']

export function Marquee() {
  const row = [...MARQUEE, ...MARQUEE]
  return (
    <div className="nx-marquee" aria-hidden>
      <div className="nx-marquee-track">
        {[0, 1].map((k) => (
          <ul key={k}>
            {row.map((t, i) => <li key={`${k}-${i}`}><svg viewBox="0 0 20 22" width="16" height="18"><path d="M10 1l8 3v6c0 6-4 9-8 11-4-2-8-5-8-11V4z" fill="currentColor" /></svg>{t}</li>)}
          </ul>
        ))}
      </div>
    </div>
  )
}

function TiltCard({ children, delay, ...rest }: { children: React.ReactNode; delay: number; 'data-product': string }) {
  const reduce = useReducedMotion()
  const tilt = useTilt()
  return (
    <motion.button
      type="button" className="nx-card" {...rest} {...tilt}
      initial={reduce ? false : { opacity: 0, y: 40 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '0px 0px -10% 0px' }}
      transition={{ duration: 0.8, delay, ease: EASE }}
    >{children}</motion.button>
  )
}

export function ProductTiles() {
  const reduce = useReducedMotion()
  const items = PRODUCTS.filter((p) => ART[p.id])
  return (
    <section id="products" className="nx-section" aria-labelledby="tiles-title">
      <div className="nx-wrap">
        <Reveal>
          <span className="nx-eyebrow">Choose your cover</span>
          <h2 id="tiles-title" className="nx-h2">Protection for the things <span className="nx-accent">that matter most</span></h2>
          <p className="nx-sub">Pick a product to compare plans online, or let our team handle it for you.</p>
        </Reveal>
        <div className="nx-grid">
          {items.map((p, i) => {
            const { Icon, tint } = ART[p.id]
            return (
              <TiltCard key={p.id} data-product={p.id} delay={(i % 3) * 0.1}>
                <span className="nx-card-art" style={{ background: tint }}>
                  <span className="nx-card-ico" aria-hidden><Icon size={56} strokeWidth={1.3} /></span>
                  <img src={`/img/photos/${p.id}.webp`} alt="" loading="lazy" decoding="async" onError={hideIfMissing} className="nx-card-photo" />
                </span>
                <span className="nx-card-body">
                  <span className="nx-card-name">{p.name}</span>
                  <span className="nx-card-tag">{p.id === 'car' || p.id === 'bike' ? `Up to ${inr(OFFLINE_CASHBACK[p.id] ?? 0)} cashback` : p.tag}</span>
                  <span className="nx-card-foot">
                    <span>{p.startingAt ? <>From <b>{inr(p.startingAt)}*</b></> : 'Compare sample plans'}</span>
                    <span className="nx-go"><ArrowRight size={16} /></span>
                  </span>
                </span>
              </TiltCard>
            )
          })}
        </div>
        <p className="nx-fine">*Starting third-party premium before 18% GST. Motor tiles show the lowest figure for the category; your actual premium depends on the vehicle, engine size and insurer.</p>
      </div>
    </section>
  )
}

export function ClaimsBand() {
  const cards = [
    { service: 'claim', title: 'File a new claim', text: 'Start a claim and our team will guide you through the documents.', img: '/img/photos/claim-file.webp', Icon: FileText },
    { service: 'track', title: 'Track an existing claim', text: 'Check where your claim stands and what happens next.', img: '/img/photos/claim-track.webp', Icon: Search },
  ]
  return (
    <section className="nx-section nx-claims" aria-labelledby="claims-title">
      <div className="nx-wrap">
        <Reveal><h2 id="claims-title" className="nx-h2 nx-h2-sm">Claims, made <span className="nx-accent">simple</span></h2></Reveal>
        <div className="nx-claims-grid">
          {cards.map((c, i) => (
            <Reveal key={c.service} delay={i * 0.1}>
              <button type="button" data-service={c.service} className="nx-claim">
                <span className="nx-claim-text">
                  <span className="nx-card-name">{c.title}</span>
                  <span className="nx-card-tag">{c.text}</span>
                  <span className="nx-link">Get started <ArrowRight size={15} /></span>
                </span>
                <span className="nx-claim-art" aria-hidden>
                  <c.Icon size={44} strokeWidth={1.3} />
                  <img src={c.img} alt="" loading="lazy" decoding="async" onError={hideIfMissing} />
                </span>
              </button>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  )
}
