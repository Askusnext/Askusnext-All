import React from 'react'
import { Link } from 'react-router-dom'
import { PRODUCT_SECTIONS, type ProductTile } from '../../constants/productTiles'
import { finUrl } from '../../constants/navigation'

const Tile: React.FC<{ tile: ProductTile }> = ({ tile }) => (
  <Link to={tile.to} className="tile group block text-center focus-visible:outline-none">
    <div className="relative mx-auto h-[72px] w-[72px] sm:h-[96px] sm:w-[96px]">
      <span className="absolute inset-0 rounded-[24px] bg-white shadow-[0_1px_2px_rgba(11,42,107,0.06)] ring-1 ring-[#dde7f7] transition duration-200 group-hover:-translate-y-0.5 group-hover:shadow-[0_12px_24px_rgba(31,107,255,0.18)] group-hover:ring-[#1f6bff] group-focus-visible:ring-2 group-focus-visible:ring-[#1f6bff] sm:rounded-[28px]" />
      <span className="tile-icon relative z-10 flex h-full w-full items-center justify-center">
        <img src={finUrl(tile.icon)} alt="" width={56} height={56} loading="lazy" className="h-[42px] w-[42px] object-contain sm:h-[58px] sm:w-[58px]" />
      </span>
      {(tile.badge || tile.soon) && (
        <span
          className={`absolute -bottom-1.5 left-1/2 z-20 -translate-x-1/2 whitespace-nowrap rounded-full px-2 py-0.5 text-[9px] font-semibold leading-[14px] ring-2 ring-white sm:text-[10px] ${
            tile.soon ? 'bg-[#fff0d1] text-[#7a4a00]' : 'bg-[#dcf5ee] text-[#0b5e53]'
          }`}
        >
          {tile.soon ? 'Coming soon' : tile.badge}
        </span>
      )}
    </div>
    <p className="mt-3 whitespace-pre-line text-[10px] font-medium leading-snug text-[#14233f] transition-colors group-hover:text-[#1f6bff] sm:mt-4 sm:text-sm">{tile.label}</p>
  </Link>
)

export const ProductSections: React.FC = () => (
  <section className="bg-white py-14 font-[Poppins,sans-serif] sm:py-20" aria-labelledby="products-title">
    <div className="mx-auto flex max-w-7xl flex-col gap-5 px-4 sm:gap-7 sm:px-6">
      <div className="mb-2 max-w-2xl sm:mb-4">
        <span className="text-[11px] font-semibold uppercase tracking-[.18em] text-[#1f6bff]">Explore</span>
        <h2 id="products-title" className="mt-3 text-[34px] font-semibold leading-[1.1] tracking-[-0.02em] text-[#0b1a3a] sm:text-[44px]">Everything for your money, <span className="font-[Roboto_Serif,serif] italic text-[#1f6bff]">in one place</span></h2>
      </div>
      {PRODUCT_SECTIONS.map((section) => (
        <div
          key={section.title}
          className="relative rounded-[28px] bg-[#f4f7fd] px-3 pb-6 pt-5 ring-1 ring-[#e3ebf8] transition-shadow hover:shadow-[0_24px_50px_-30px_rgba(11,26,58,.35)] sm:px-8 sm:pb-9 sm:pt-7"
        >
          <h2 className="mb-5 flex items-center gap-2.5 text-base font-semibold text-[#14233f] sm:mb-7 sm:text-lg">
            <span aria-hidden className="h-5 w-1.5 rounded-full bg-gradient-to-b from-[#ffd36b] to-[#ffb020]" />
            {section.title}
          </h2>
          <div className="grid grid-cols-4 gap-x-1 gap-y-7 sm:gap-x-10 sm:gap-y-10 lg:grid-cols-8">
            {section.tiles.map((t) => (
              <Tile key={t.label} tile={t} />
            ))}
          </div>
        </div>
      ))}
    </div>
  </section>
)
