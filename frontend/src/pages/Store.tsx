import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { api } from '../api'
import { ErrorBox, ProductCard, Spinner } from '../components'
import type { Facets, ProductList } from '../types'

// All filter state lives in the URL, so a filtered store page can be shared or bookmarked
// and the browser's back button works as expected.

const SORTS = [
  ['relevance', 'Recommended'],
  ['bestselling', 'Bestselling'],
  ['price_asc', 'Price: low to high'],
  ['price_desc', 'Price: high to low'],
  ['newest', 'Newest'],
  ['rating', 'Top rated'],
] as const

export default function Store() {
  const [params, setParams] = useSearchParams()
  const [facets, setFacets] = useState<Facets | null>(null)
  const [list, setList] = useState<ProductList | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [showFilters, setShowFilters] = useState(false)

  const q = params.get('q') ?? ''
  const queryString = params.toString()

  useEffect(() => {
    api.get<Facets>('/api/facets').then(setFacets).catch(() => {})
  }, [])

  useEffect(() => {
    setLoading(true)
    setError(null)
    api.get<ProductList>(`/api/products?${queryString}`)
      .then(setList)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false))
  }, [queryString])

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

  const activeCount = ['platform', 'region', 'category', 'minPrice', 'maxPrice'].filter((k) => params.get(k)).length

  return (
    <div className="container store">
      <div className="store-head">
        <h1>{q ? <>Results for “{q}”</> : 'All products'}</h1>
        {list && <span className="muted">{list.total} {list.total === 1 ? 'product' : 'products'}</span>}
      </div>

      <div className="store-toolbar">
        <button className="btn btn-ghost filters-toggle" onClick={() => setShowFilters((s) => !s)}>
          Filters{activeCount > 0 && ` (${activeCount})`}
        </button>
        <label className="sort">
          Sort by
          <select value={params.get('sort') ?? 'relevance'} onChange={(e) => update({ sort: e.target.value })}>
            {SORTS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
          </select>
        </label>
      </div>

      <div className="store-grid">
        <aside className={`filters ${showFilters ? 'open' : ''}`} aria-label="Filters">
          <div className="filter-group">
            <label className="filter-search">
              <span>Search in store</span>
              <input
                defaultValue={q}
                key={q}
                placeholder="Name of the game…"
                onKeyDown={(e) => { if (e.key === 'Enter') update({ q: (e.target as HTMLInputElement).value.trim() || null }) }}
                maxLength={80}
              />
            </label>
          </div>
          {facets && (['platform', 'region', 'category'] as const).map((key) => (
            <fieldset className="filter-group" key={key}>
              <legend>{key[0].toUpperCase() + key.slice(1)}</legend>
              {facets[key].map((f) => (
                <label key={f.value} className="check">
                  <input type="checkbox" checked={selected(key).includes(f.value)} onChange={() => toggle(key, f.value)} />
                  <span>{f.value}</span>
                  <span className="count">{f.count}</span>
                </label>
              ))}
            </fieldset>
          ))}
          <fieldset className="filter-group">
            <legend>Price (€)</legend>
            <div className="price-inputs">
              <input type="number" min={0} placeholder="Min" defaultValue={params.get('minPrice') ?? ''} key={`min${params.get('minPrice')}`}
                onBlur={(e) => update({ minPrice: e.target.value || null })} aria-label="Minimum price" />
              <span>–</span>
              <input type="number" min={0} placeholder="Max" defaultValue={params.get('maxPrice') ?? ''} key={`max${params.get('maxPrice')}`}
                onBlur={(e) => update({ maxPrice: e.target.value || null })} aria-label="Maximum price" />
            </div>
          </fieldset>
          {activeCount > 0 && (
            <button className="btn btn-ghost full" onClick={() => setParams(q ? { q } : {})}>Clear filters</button>
          )}
        </aside>

        <section>
          {error && <ErrorBox message={error} />}
          {loading && !list && <div className="center"><Spinner /></div>}
          {list && list.items.length === 0 && !loading && (
            <div className="empty">
              <h2>Nothing found</h2>
              <p>Try another spelling, fewer filters or a shorter name.</p>
            </div>
          )}
          {list && (
            <div className={`grid ${loading ? 'dim' : ''}`}>
              {list.items.map((p) => <ProductCard key={p.id} p={p} />)}
            </div>
          )}
          {list && list.totalPages > 1 && (
            <nav className="pager" aria-label="Pages">
              <button className="btn btn-ghost" disabled={list.page <= 1} onClick={() => update({ page: String(list.page - 1) })}>Previous</button>
              <span>Page {list.page} of {list.totalPages}</span>
              <button className="btn btn-ghost" disabled={list.page >= list.totalPages} onClick={() => update({ page: String(list.page + 1) })}>Next</button>
            </nav>
          )}
        </section>
      </div>
    </div>
  )
}
