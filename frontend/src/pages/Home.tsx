import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api'
import { Cover, ErrorBox, ProductCard, Spinner } from '../components'
import type { BannerSlide, HomeBlock, ProductCard as Card } from '../types'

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
      {blocks.map((b) =>
        b.type === 'banner' ? <BannerBlock key={b.id} block={b} /> : <ProductRowBlock key={b.id} block={b} />
      )}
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

function BannerBlock({ block }: { block: HomeBlock }) {
  const { data, error } = useBlockData<{ slides: BannerSlide[] }>(block.endpoint)
  const [i, setI] = useState(0)
  const slides = data?.slides ?? []

  useEffect(() => {
    if (slides.length < 2) return
    const t = setInterval(() => setI((x) => (x + 1) % slides.length), 6000)
    return () => clearInterval(t)
  }, [slides.length])

  if (error) return <ErrorBox message={error} />
  if (!data) return <div className="banner skeleton" />
  if (slides.length === 0) return null
  const s = slides[i]
  return (
    <section className="banner" aria-label={block.title}>
      <Cover coverUrl={s.imageUrl} title="" size="lg" />
      <div className="banner-content">
        <span className="banner-kicker">{block.title}</span>
        <h1>{s.headline}</h1>
        <p>{s.subline}</p>
        <Link className="btn btn-primary" to={s.productSlug ? `/p/${s.productSlug}` : '/store'}>{s.ctaLabel}</Link>
      </div>
      <div className="banner-dots">
        {slides.map((sl, n) => (
          <button key={sl.id} className={n === i ? 'active' : ''} onClick={() => setI(n)} aria-label={`Slide ${n + 1}`} />
        ))}
      </div>
    </section>
  )
}

function ProductRowBlock({ block }: { block: HomeBlock }) {
  const { data, error } = useBlockData<{ items: Card[] }>(block.endpoint)
  const row = useRef<HTMLDivElement>(null)
  const scroll = (dir: number) => row.current?.scrollBy({ left: dir * row.current.clientWidth * 0.8, behavior: 'smooth' })

  const storeLink =
    block.type === 'deals' ? '/store?sort=price_asc' :
    block.type === 'new_releases' ? '/store?sort=newest' :
    block.type === 'platform_picks' ? `/store?${block.endpoint.split('?')[1] ?? ''}` :
    '/store?sort=bestselling'

  if (error) return <ErrorBox message={error} />
  if (data && data.items.length === 0) return null

  return (
    <section className="row-block">
      <div className="row-head">
        <h2>{block.title}</h2>
        <div className="row-tools">
          <Link to={storeLink} className="show-all">Show all</Link>
          <button className="row-arrow" onClick={() => scroll(-1)} aria-label="Scroll left">‹</button>
          <button className="row-arrow" onClick={() => scroll(1)} aria-label="Scroll right">›</button>
        </div>
      </div>
      <div className="row" ref={row}>
        {data ? data.items.map((p) => <ProductCard key={p.id} p={p} />) :
          Array.from({ length: 6 }, (_, n) => <div key={n} className="card skeleton" />)}
      </div>
    </section>
  )
}
