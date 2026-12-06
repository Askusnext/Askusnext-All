import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import { finUrl } from '../../constants/navigation'
import { PROMO_SLIDES, type PromoSlide } from '../../constants/promos'

/** Auto-rotating promo carousel; pauses on hover/focus and respects reduced motion. */
export const PromoCarousel: React.FC<{ slides?: PromoSlide[]; className?: string }> = ({ slides = PROMO_SLIDES, className = '' }) => {
  const [i, setI] = useState(0)
  const [paused, setPaused] = useState(false)

  useEffect(() => {
    if (paused || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const t = window.setInterval(() => setI((v) => (v + 1) % slides.length), 5500)
    return () => window.clearInterval(t)
  }, [paused, slides.length])

  return (
    <div className={`min-w-0 ${className}`} onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)} onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}>
      <div className="overflow-hidden rounded-3xl shadow-[0_18px_40px_rgba(11,42,107,0.22)]">
        <div className="flex transition-transform duration-500 ease-out" style={{ transform: `translateX(-${i * 100}%)` }}>
          {slides.map((s, idx) => (
            <div key={s.title} aria-hidden={idx !== i} className={`relative flex min-h-[260px] w-full shrink-0 items-center overflow-hidden bg-gradient-to-br ${s.gradient} p-6 text-white sm:min-h-[310px] sm:p-8`}>
              <div className="relative z-10 max-w-[56%]">
                <h3 className="font-[Roboto_Serif,serif] text-xl font-semibold italic leading-snug sm:text-2xl">{s.title}</h3>
                {s.highlight && <p className="mt-2 text-xl font-bold text-amber-300 sm:text-2xl">{s.highlight}</p>}
                <ul className="mt-3 space-y-1 text-xs sm:text-sm">
                  {s.bullets.map((b) => <li key={b}>• {b}</li>)}
                </ul>
                <Link to={s.to} tabIndex={idx === i ? 0 : -1} className="mt-5 inline-flex items-center gap-1 rounded-full bg-white px-5 py-2 text-sm font-semibold text-[#14233f] shadow transition hover:bg-amber-50">
                  {s.cta} <ChevronRight size={16} />
                </Link>
              </div>
              <div className="pointer-events-none absolute inset-y-0 right-0 flex w-[48%] items-center justify-center pr-1 sm:pr-3">
                <img src={finUrl(s.art)} alt="" className="h-auto w-full max-w-[270px] drop-shadow-[0_14px_22px_rgba(0,0,0,0.28)]" />
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className="mt-3 flex justify-center gap-2">
        {slides.map((s, idx) => (
          <button key={s.title} type="button" aria-label={`Slide ${idx + 1}`} aria-current={idx === i} onClick={() => setI(idx)} className={`h-2.5 rounded-full transition-all ${idx === i ? 'w-6 bg-[#1f6bff]' : 'w-2.5 bg-slate-300'}`} />
        ))}
      </div>
    </div>
  )
}
