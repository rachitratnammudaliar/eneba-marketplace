import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api } from '../api'
import { ErrorBox, ProductCard, Spinner, regionLabel, shortTitle } from '../components'
import { CloseIcon, FilterIcon } from '../icons'
import type { Facets, ProductCard as Card, ProductList } from '../types'

// All filter state lives in the URL, so a filtered store page can be shared or bookmarked
// and the browser's back button works as expected.

const SORTS = [
  ['relevance', 'Recommended'],
  ['bestselling', 'Bestselling'],
  ['discount', 'Biggest discount'],
  ['price_asc', 'Price: low to high'],
  ['price_desc', 'Price: high to low'],
  ['newest', 'Newest'],
  ['rating', 'Top rated'],
] as const

const SUGGESTIONS = ['gta', 'cod', 'bg3', 'witchr', 'zelda']
const FACET_LABEL = { platform: 'Platform', region: 'Region', category: 'Type' } as const

export default function Store() {
  const [params, setParams] = useSearchParams()
  const [facets, setFacets] = useState<Facets | null>(null)
  const [list, setList] = useState<ProductList | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [drawer, setDrawer] = useState(false)
  const [fallback, setFallback] = useState<Card[]>([])
  const drawerRef = useRef<HTMLDivElement>(null)
  const toggleRef = useRef<HTMLButtonElement>(null)

  const q = params.get('q') ?? ''
  const queryString = params.toString()
  const facetQuery = (() => { const p = new URLSearchParams(params); p.delete('sort'); p.delete('page'); return p.toString() })()

  // Facet counts follow the current search and filters
  useEffect(() => {
    api.get<Facets>(`/api/facets?${facetQuery}`).then(setFacets).catch(() => {})
  }, [facetQuery])

  useEffect(() => {
    setLoading(true)
    setError(null)
    api.get<ProductList>(`/api/products?${queryString}`)
      .then((r) => {
        setList(r)
        if (r.total === 0) api.get<{ items: Card[] }>('/api/home/bestsellers').then((b) => setFallback(b.items.slice(0, 6))).catch(() => {})
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false))
  }, [queryString])

  // The phone filter drawer is a modal: Tab stays inside it, Escape closes it,
  // and focus goes back to the Filters button afterwards
  useEffect(() => {
    if (!drawer) return
    const focusables = () => [...(drawerRef.current?.querySelectorAll<HTMLElement>('button, input, select, a[href]') ?? [])].filter((el) => !el.hasAttribute('disabled'))
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setDrawer(false); return }
      if (e.key !== 'Tab') return
      const els = focusables()
      if (els.length === 0) return
      const first = els[0], last = els[els.length - 1]
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
      else if (!drawerRef.current?.contains(document.activeElement)) { e.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', onKey)
    focusables()[0]?.focus()
    const toggle = toggleRef.current
    return () => { document.removeEventListener('keydown', onKey); toggle?.focus() }
  }, [drawer])

  const selected = (key: string) => (params.get(key) ?? '').split(',').filter(Boolean)

  const update = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params)
    for (const [k, v] of Object.entries(changes)) {
      if (v === null || v === '') next.delete(k)
      else next.set(k, v)
    }
    if (!('page' in changes)) next.delete('page')
    setParams(next)
  }

  const toggle = (key: string, value: string) => {
    const cur = selected(key)
    const next = cur.includes(value) ? cur.filter((v) => v !== value) : [...cur, value]
    update({ [key]: next.join(',') || null })
  }

  const applyPrice = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    let min = String(data.get('min') ?? '').trim()
    let max = String(data.get('max') ?? '').trim()
    if (min && max && Number(min) > Number(max)) [min, max] = [max, min]
    update({ minPrice: min || null, maxPrice: max || null })
  }

  const chips = [
    ...(['platform', 'region', 'category'] as const).flatMap((k) => selected(k).map((v) => ({ key: k, value: v, label: k === 'region' ? regionLabel(v) : v }))),
    ...(params.get('minPrice') || params.get('maxPrice')
      ? [{ key: 'price', value: '', label: `€${params.get('minPrice') ?? '0'} – €${params.get('maxPrice') ?? '∞'}` }] : []),
  ]
  const removeChip = (c: { key: string; value: string }) =>
    c.key === 'price' ? update({ minPrice: null, maxPrice: null }) : toggle(c.key, c.value)

  const filterPanel = (
    <>
      {facets && (['platform', 'region', 'category'] as const).filter((key) => facets[key].length > 0).map((key) => (
        <fieldset className="filter-group" key={key}>
          <legend>{FACET_LABEL[key]}</legend>
          {facets[key].map((f) => (
            <label key={f.value} className={`check ${f.count === 0 && !selected(key).includes(f.value) ? 'is-empty' : ''}`}>
              <input type="checkbox" checked={selected(key).includes(f.value)} onChange={() => toggle(key, f.value)} />
              <span>{key === 'region' ? regionLabel(f.value) : f.value}</span>
              <span className="count">{f.count}</span>
            </label>
          ))}
        </fieldset>
      ))}
      <fieldset className="filter-group">
        <legend>Price (€)</legend>
        <form className="price-inputs" onSubmit={applyPrice} key={`${params.get('minPrice')}-${params.get('maxPrice')}`}>
          <input name="min" type="number" min={0} inputMode="decimal" placeholder="Min" defaultValue={params.get('minPrice') ?? ''} aria-label="Minimum price" />
          <span aria-hidden="true">to</span>
          <input name="max" type="number" min={0} inputMode="decimal" placeholder="Max" defaultValue={params.get('maxPrice') ?? ''} aria-label="Maximum price" />
          <button className="btn btn-ghost small" type="submit">Apply</button>
        </form>
      </fieldset>
    </>
  )

  return (
    <div className="container store">
      <div className="store-head">
        <div>
          <h1>{q ? <>Results for “{q}”</> : selected('platform').length === 1 ? selected('platform')[0] : selected('category').length === 1 ? `${selected('category')[0]}s` : 'All products'}</h1>
          <p className="muted" aria-live="polite">{list ? `${list.total} ${list.total === 1 ? 'product' : 'products'}` : ' '}</p>
          {list?.didYouMean && (
            <p className="typo-note">No exact match for “{q}”, so these are the closest titles, led by <b>{shortTitle(list.didYouMean)}</b>.</p>
          )}
        </div>
        <div className="store-tools">
          <button type="button" ref={toggleRef} className="btn btn-ghost filters-toggle" onClick={() => setDrawer(true)} aria-expanded={drawer}>
            <FilterIcon size={18} />Filters{chips.length > 0 && ` (${chips.length})`}
          </button>
          <label className="sort">
            <span>Sort by</span>
            <select aria-label="Sort by" value={params.get('sort') ?? 'relevance'} onChange={(e) => update({ sort: e.target.value })}>
              {SORTS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
            </select>
          </label>
        </div>
      </div>

      {chips.length > 0 && (
        <div className="chips" aria-label="Active filters">
          {chips.map((c) => (
            <button type="button" key={`${c.key}-${c.value}`} className="chip" onClick={() => removeChip(c)} aria-label={`Remove filter ${c.label}`}>
              {c.label}<CloseIcon size={14} />
            </button>
          ))}
          <button type="button" className="text-link" onClick={() => setParams(q ? { q } : {})}>Clear all</button>
        </div>
      )}

      <div className="store-grid">
        <aside className="filters" aria-label="Filters">{filterPanel}</aside>

        <section aria-labelledby="results-heading">
          <h2 id="results-heading" className="visually-hidden">Products</h2>
          {error && <ErrorBox message={error} />}
          {loading && !list && <div className="center"><Spinner /></div>}
          {list && list.items.length === 0 && !loading && (
            <div className="empty">
              <h2>{q ? `Nothing matches “${q}”` : 'No products match these filters'}</h2>
              <p className="muted">{q ? 'Short names and small typos work. Try one of these:' : 'Remove a filter or widen the price range.'}</p>
              <div className="empty-actions">
                {q && SUGGESTIONS.map((s) => <Link key={s} className="chip" to={`/store?q=${s}`}>{s}</Link>)}
              </div>
              <button type="button" className="btn btn-primary" onClick={() => setParams({})}>{q ? 'Clear search' : 'Clear filters'}</button>
              {fallback.length > 0 && (
                <div className="empty-fallback">
                  <h3>Bestsellers right now</h3>
                  <div className="grid">{fallback.map((p) => <ProductCard key={p.id} p={p} />)}</div>
                </div>
              )}
            </div>
          )}
          {list && list.items.length > 0 && (
            <div className={`grid ${loading ? 'dim' : ''}`} aria-busy={loading}>
              {list.items.map((p, i) => <ProductCard key={p.id} p={p} priority={i < 2} />)}
            </div>
          )}
          {list && list.totalPages > 1 && (
            <nav className="pager" aria-label="Pages">
              <button type="button" className="btn btn-ghost" disabled={list.page <= 1} onClick={() => update({ page: String(list.page - 1) })}>Previous</button>
              <span>Page {list.page} of {list.totalPages}</span>
              <button type="button" className="btn btn-ghost" disabled={list.page >= list.totalPages} onClick={() => update({ page: String(list.page + 1) })}>Next</button>
            </nav>
          )}
        </section>
      </div>

      {drawer && (
        <div className="drawer-backdrop" onClick={() => setDrawer(false)}>
          <div className="drawer" role="dialog" aria-modal="true" aria-label="Filters" ref={drawerRef} onClick={(e) => e.stopPropagation()}>
            <div className="drawer-head">
              <h2>Filters</h2>
              <button type="button" className="icon-button" onClick={() => setDrawer(false)} aria-label="Close filters"><CloseIcon /></button>
            </div>
            <div className="drawer-body">{filterPanel}</div>
            <div className="drawer-foot">
              <button type="button" className="btn btn-primary full" onClick={() => setDrawer(false)}>
                Show {list?.total ?? 0} {list?.total === 1 ? 'product' : 'products'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
