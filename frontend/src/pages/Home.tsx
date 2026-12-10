import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, formatPrice } from '../api'
import { Cover, ErrorBox, ProductCard, Spinner } from '../components'
import { ArrowRight, ChevronLeft, ChevronRight, SearchIcon, TagIcon } from '../icons'
import type { BannerSlide, HomeBlock, ProductCard as Card, SearchTip } from '../types'

// The homepage knows nothing about its content. It asks the backend for the layout,
// then each block fetches its own endpoint. Changing home_blocks in the DB changes the page.

export default function Home() {
  const [blocks, setBlocks] = useState<HomeBlock[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    api.get<{ blocks: HomeBlock[] }>('/api/home/layout').then((r) => setBlocks(r.blocks)).catch((e) => setError(e.message))
  }, [])

  if (error) return <div className="container"><ErrorBox message={error} /></div>
  if (!blocks) return <div className="container center"><Spinner /></div>

  return (
    <div className="container home">
      <h1 className="visually-hidden">Keynova: game keys, gift cards and subscriptions at the best price</h1>
      {blocks.map((b) => {
        if (b.type === 'banner') return <BannerBlock key={b.id} block={b} />
        if (b.type === 'search_tips') return <SearchTipsBlock key={b.id} block={b} />
        return <ProductRowBlock key={b.id} block={b} />
      })}
    </div>
  )
}

function useBlockData<T>(endpoint: string) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    api.get<T>(endpoint).then(setData).catch((e) => setError(e.message))
  }, [endpoint])
  return { data, error }
}

const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

function BannerBlock({ block }: { block: HomeBlock }) {
  const { data, error } = useBlockData<{ slides: BannerSlide[] }>(block.endpoint)
  const [i, setI] = useState(0)
  const [paused, setPaused] = useState(false)
  const slides = data?.slides ?? []

  // Rotates every 7 s, pauses while hovered or focused, and never rotates under reduced motion (WCAG 2.2.2)
  useEffect(() => {
    if (slides.length < 2 || paused || reducedMotion()) return
    const t = setInterval(() => setI((x) => (x + 1) % slides.length), 7000)
    return () => clearInterval(t)
  }, [slides.length, paused])

  if (error) return <ErrorBox message={error} />
  if (!data) return <div className="banner skeleton" />
  if (slides.length === 0) return null
  const s = slides[Math.min(i, slides.length - 1)]

  return (
    <section
      className="banner"
      aria-roledescription="carousel"
      aria-label={block.title}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <div className="banner-content" aria-live={paused ? 'polite' : 'off'}>
        <h2>{s.headline}</h2>
        <p>{s.subline}</p>
        <div className="banner-cta">
          <Link className="btn btn-primary btn-lg" to={s.href}>{s.ctaLabel}<ArrowRight size={18} /></Link>
          {s.fromPrice !== null && <span className="banner-price">from <b>{formatPrice(s.fromPrice)}</b></span>}
        </div>
      </div>
      <div className="banner-art" aria-hidden="true">
        <Cover coverUrl={s.imageUrl} imageUrl={s.artUrl} title={s.headline} size="lg" />
      </div>
      {slides.length > 1 && (
        <div className="banner-dots" role="tablist" aria-label="Choose slide">
          {slides.map((sl, n) => (
            <button
              key={sl.id}
              type="button"
              role="tab"
              aria-selected={n === i}
              aria-label={`${n + 1} of ${slides.length}: ${sl.headline}`}
              className={n === i ? 'active' : ''}
              onClick={() => setI(n)}
            />
          ))}
        </div>
      )}
    </section>
  )
}

/** A strip of example searches (short names and typos) from the server, to show off the smart search. */
function SearchTipsBlock({ block }: { block: HomeBlock }) {
  const { data } = useBlockData<{ tips: SearchTip[] }>(block.endpoint)
  if (!data) return <div className="tips skeleton" aria-hidden="true" />
  if (data.tips.length === 0) return null
  return (
    <section className="tips" aria-labelledby={`tips-${block.id}`}>
      <div className="tips-head">
        <SearchIcon size={22} />
        <div>
          <h2 id={`tips-${block.id}`}>{block.title}</h2>
          <p className="muted">Short names and typos work. Try one:</p>
        </div>
      </div>
      <ul className="tips-list">
        {data.tips.map((t) => (
          <li key={t.query}>
            <Link to={`/store?q=${encodeURIComponent(t.query)}`} className="tip">
              <span className="tip-query">{t.query}</span>
              <span className="tip-finds">finds {t.finds}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

function ProductRowBlock({ block }: { block: HomeBlock }) {
  const { data, error } = useBlockData<{ items: Card[] }>(block.endpoint)
  const row = useRef<HTMLDivElement>(null)
  const [edges, setEdges] = useState({ start: true, end: true })

  const measure = useCallback(() => {
    const el = row.current
    if (!el) return
    setEdges({ start: el.scrollLeft <= 4, end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 4 })
  }, [])

  useEffect(() => {
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [measure, data])

  const scroll = (dir: number) => {
    const el = row.current
    if (!el) return
    el.scrollBy({ left: dir * el.clientWidth * 0.85, behavior: reducedMotion() ? 'auto' : 'smooth' })
  }

  const storeLink =
    block.type === 'deals' ? '/store?sort=discount' :
    block.type === 'new_releases' ? '/store?sort=newest' :
    block.type === 'platform_picks' ? `/store?${block.endpoint.split('?')[1] ?? ''}` :
    '/store?sort=bestselling'

  if (error) return <ErrorBox message={error} />
  if (data && data.items.length === 0) return null
  const scrollable = !(edges.start && edges.end)

  return (
    // The deals row gets its own panel, so the home page isn't five identical strips
    <section className={`row-block ${block.type === 'deals' ? 'row-deals' : ''}`} aria-labelledby={`row-${block.id}`}>
      <div className="row-head">
        <h2 id={`row-${block.id}`}>{block.type === 'deals' && <TagIcon size={22} />}{block.title}</h2>
        <div className="row-tools">
          <Link to={storeLink} className="text-link">Show all</Link>
          {scrollable && (
            <>
              <button type="button" className="icon-button small" onClick={() => scroll(-1)} disabled={edges.start} aria-label={`Scroll ${block.title} left`}><ChevronLeft /></button>
              <button type="button" className="icon-button small" onClick={() => scroll(1)} disabled={edges.end} aria-label={`Scroll ${block.title} right`}><ChevronRight /></button>
            </>
          )}
        </div>
      </div>
      <div className="row" ref={row} onScroll={measure}>
        {data ? data.items.map((p, i) => <ProductCard key={p.id} p={p} priority={block.type === 'bestsellers' && i < 2} />) :
          Array.from({ length: 6 }, (_, n) => <div key={n} className="card skeleton" />)}
      </div>
    </section>
  )
}
