import { useEffect, useId, useRef, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { api, formatPrice } from './api'
import { CartIcon, CloseIcon, SearchIcon, UserIcon } from './icons'
import { useAuth, useCart, useToast } from './state'
import type { ProductCard as Card } from './types'

// ---------------- Cover art ----------------
// No licensed box art exists, so covers are typographic and say what the product is:
// a game gets a monogram, a gift card its value, a subscription its length.

const REGION_LABEL: Record<string, string> = { GLOBAL: 'Global', EUROPE: 'Europe', 'NORTH AMERICA': 'North America' }
export const regionLabel = (r: string) => REGION_LABEL[r] ?? r

function monogram(title: string) {
  const words = title.replace(/['’]/g, '').replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter((w) => w && !/^(the|of|and)$/i.test(w))
  return (words[0]?.[0] ?? '') + (words[1]?.[0] ?? '')
}

function coverFace(title: string, category: string) {
  if (category === 'Gift card') {
    const m = title.match(/(\d+)\s*EUR/i)
    return { big: m ? `€${m[1]}` : '€', small: 'Gift card' }
  }
  if (category === 'Subscription') {
    const m = title.match(/(\d+)\s*Months?/i)
    return { big: m ? m[1] : '', small: m ? (m[1] === '1' ? 'month' : 'months') : 'Subscription' }
  }
  return { big: monogram(title), small: category === 'DLC' ? 'Add-on' : '' }
}

export function Cover({ coverUrl, title, platform, category = 'Game', size = 'md', showTitle = false }: {
  coverUrl: string; title: string; platform?: string; category?: string; size?: 'sm' | 'md' | 'lg'; showTitle?: boolean
}) {
  const hue = coverUrl.startsWith('gradient:') ? Number(coverUrl.slice(9)) : 260
  const face = coverFace(title, category)
  const kind = category === 'Gift card' ? 'gift' : category === 'Subscription' ? 'sub' : 'game'
  return (
    <div className={`cover cover-${size} cover-${kind}`} style={{ '--h': hue } as CSSProperties} aria-hidden="true">
      {platform && size !== 'sm' && <span className="cover-platform">{platform}</span>}
      <span className="cover-big">{face.big}</span>
      {face.small && size !== 'sm' && <span className="cover-small">{face.small}</span>}
      {showTitle && <span className="cover-title">{title}</span>}
    </div>
  )
}

export function PlatformBadge({ platform, region }: { platform: string; region: string }) {
  return (
    <div className="badges">
      <span className="badge">{platform}</span>
      <span className={`badge region ${region === 'GLOBAL' ? 'global' : ''}`}>{regionLabel(region)}</span>
    </div>
  )
}

export function ProductCard({ p }: { p: Card }) {
  return (
    <Link to={`/p/${p.slug}`} className={`card ${p.soldOut ? 'is-sold-out' : ''}`}>
      <Cover coverUrl={p.coverUrl} title={p.title} platform={p.platform} category={p.category} />
      <div className="card-body">
        <h3 className="card-title">{p.title}</h3>
        <PlatformBadge platform={p.platform} region={p.region} />
        {p.soldOut ? (
          <div className="card-price-block">
            <span className="sold-out-label">Sold out</span>
            {p.price !== null && <span className="card-meta">Last seen at {formatPrice(p.price)}</span>}
          </div>
        ) : (
          <div className="card-price-block">
            <span className="card-meta">From</span>
            <div className="price-row">
              <span className="price">{p.price !== null && formatPrice(p.price)}</span>
              {p.discountPercent !== null && <span className="discount">−{p.discountPercent}%</span>}
            </div>
            <span className="card-meta">
              {p.originalPrice !== null && <s className="old-price">{formatPrice(p.originalPrice)}</s>}
              {p.originalPrice !== null && ' '}
              {p.offerCount} {p.offerCount === 1 ? 'seller' : 'sellers'}
            </span>
          </div>
        )}
      </div>
    </Link>
  )
}

export function Spinner({ label = 'Loading' }: { label?: string }) {
  return <div className="spinner" role="status" aria-label={label} />
}

export function ErrorBox({ message }: { message: string }) {
  return <div className="error-box" role="alert">{message}</div>
}

/** Shared "nothing here" screen for unknown routes and unknown products. */
export function NotFound({ title = 'This key doesn’t unlock anything', text = 'The page you were looking for isn’t here. It may have sold out, moved, or never existed.' }: { title?: string; text?: string }) {
  return (
    <div className="container not-found">
      <div className="not-found-mark" aria-hidden="true">404</div>
      <h1>{title}</h1>
      <p className="muted">{text}</p>
      <div className="not-found-actions">
        <Link className="btn btn-primary" to="/store">Browse the store</Link>
        <Link className="btn btn-ghost" to="/">Go home</Link>
      </div>
    </div>
  )
}

// ---------------- Global search (ARIA combobox) ----------------

function useDebounced<T>(value: T, ms: number) {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return v
}

export function GlobalSearch() {
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const [results, setResults] = useState<Card[]>([])
  const [didYouMean, setDidYouMean] = useState<string | null>(null)
  const [active, setActive] = useState(-1)
  const [loaded, setLoaded] = useState('')
  const debounced = useDebounced(q.trim(), 180)
  const navigate = useNavigate()
  const location = useLocation()
  const box = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const listId = useId()

  useEffect(() => setOpen(false), [location.pathname, location.search])

  // "/" focuses search from anywhere, like most stores and docs sites
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (e.key === '/' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName)) {
        e.preventDefault()
        input.current?.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    if (debounced.length < 2) {
      setResults([])
      setDidYouMean(null)
      setLoaded('')
      return
    }
    let cancelled = false
    api.get<{ items: Card[]; didYouMean: string | null }>(`/api/search?q=${encodeURIComponent(debounced)}`)
      .then((r) => {
        if (!cancelled) {
          setResults(r.items)
          setDidYouMean(r.didYouMean)
          setActive(-1)
          setLoaded(debounced)
        }
      })
      .catch(() => {})
    return () => { cancelled = true }
  }, [debounced])

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onClick)
    return () => document.removeEventListener('mousedown', onClick)
  }, [])

  const submit = () => {
    if (active >= 0 && results[active]) {
      navigate(`/p/${results[active].slug}`)
    } else if (q.trim()) {
      navigate(`/store?q=${encodeURIComponent(q.trim())}`)
    }
    setOpen(false)
  }

  const expanded = open && loaded !== '' && loaded === debounced
  const optionId = (i: number) => `${listId}-opt-${i}`

  return (
    <div className="search" ref={box}>
      <form role="search" onSubmit={(e) => { e.preventDefault(); submit() }}>
        <SearchIcon className="search-icon" size={18} />
        <input
          ref={input}
          value={q}
          onChange={(e) => { setQ(e.target.value); setOpen(true) }}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setActive((a) => Math.min(results.length - 1, a + 1)) }
            if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(-1, a - 1)) }
            if (e.key === 'Escape') { setOpen(false); setActive(-1) }
          }}
          placeholder="Search games, gift cards, subscriptions"
          aria-label="Search products"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={expanded}
          aria-controls={listId}
          aria-activedescendant={expanded && active >= 0 ? optionId(active) : undefined}
          maxLength={80}
          enterKeyHint="search"
        />
        <kbd className="search-kbd" aria-hidden="true">/</kbd>
      </form>
      <div className="visually-hidden" aria-live="polite">
        {expanded ? (results.length ? `${results.length} results${didYouMean ? `, showing results for ${didYouMean}` : ''}` : `No results for ${loaded}`) : ''}
      </div>
      {expanded && (
        <div className="search-dropdown">
          {didYouMean && <div className="did-you-mean">Showing results for <b>{didYouMean}</b></div>}
          <ul role="listbox" id={listId} aria-label="Search results">
            {results.map((r, i) => (
              <li key={r.id} role="option" id={optionId(i)} aria-selected={i === active}>
                <Link to={`/p/${r.slug}`} className={`search-item ${i === active ? 'active' : ''}`} tabIndex={-1} onMouseEnter={() => setActive(i)}>
                  <Cover coverUrl={r.coverUrl} title={r.title} category={r.category} size="sm" />
                  <span className="search-item-text">
                    <span className="search-item-title">{r.title}</span>
                    <span className="search-item-meta">{r.platform}, {regionLabel(r.region)}</span>
                  </span>
                  <span className="search-item-price">{r.soldOut ? 'Sold out' : r.price !== null && formatPrice(r.price)}</span>
                </Link>
              </li>
            ))}
          </ul>
          {results.length === 0 ? (
            <div className="search-empty">
              <p>Nothing matches “{loaded}”.</p>
              <Link to="/store" className="text-link">Browse all products</Link>
            </div>
          ) : (
            <button type="button" className="search-all" onClick={submit}>See all results for “{loaded}”</button>
          )}
        </div>
      )}
    </div>
  )
}

// ---------------- Account menu ----------------

function AccountMenu() {
  const { user, logout } = useAuth()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const navigate = useNavigate()
  const location = useLocation()
  const menuId = useId()

  useEffect(() => setOpen(false), [location.pathname])
  useEffect(() => {
    if (!open) return
    const onDoc = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey) }
  }, [open])

  return (
    <div className="account" ref={ref}>
      <button
        type="button"
        className="icon-button"
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={user ? `Account: ${user.displayName}` : 'Account'}
        onClick={() => setOpen((o) => !o)}
      >
        <UserIcon />
      </button>
      {open && (
        <div className="account-menu" id={menuId}>
          {user ? (
            <>
              <div className="account-name">Signed in as <b>{user.displayName}</b></div>
              <Link to="/orders" className="account-item">My orders and keys</Link>
              <button type="button" className="account-item" onClick={async () => { await logout(); navigate('/') }}>Log out</button>
            </>
          ) : (
            <>
              <Link to="/login" className="account-item">Log in</Link>
              <Link to="/register" className="account-item">Create account</Link>
            </>
          )}
        </div>
      )}
    </div>
  )
}

function Toasts() {
  const { toasts, dismiss } = useToast()
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div className="toast" key={t.id}>
          <span>{t.message}</span>
          {t.link && <Link className="toast-action" to={t.link.to} onClick={() => dismiss(t.id)}>{t.link.label}</Link>}
          {t.action && <button type="button" className="toast-action" onClick={() => { t.action!.onClick(); dismiss(t.id) }}>{t.action.label}</button>}
          <button type="button" className="toast-close" aria-label="Dismiss" onClick={() => dismiss(t.id)}><CloseIcon size={16} /></button>
        </div>
      ))}
    </div>
  )
}

// ---------------- Layout ----------------

const PLATFORMS = ['Steam', 'Xbox', 'PlayStation', 'Nintendo', 'EA App', 'Ubisoft Connect']

export function Layout({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const { count } = useCart()

  return (
    <>
      <a href="#main" className="skip-link">Skip to content</a>
      <header className="header">
        <div className="header-inner">
          <Link to="/" className="logo" aria-label="Keynova home">
            <span className="logo-mark" aria-hidden="true">k</span>
            <span className="logo-text">keynova</span>
          </Link>
          <GlobalSearch />
          <nav className="header-actions" aria-label="Account and cart">
            {user ? (
              <NavLink to="/orders" className="header-link">My orders</NavLink>
            ) : (
              <NavLink to="/login" className="header-link">Log in</NavLink>
            )}
            <AccountMenu />
            <NavLink to="/cart" className="icon-button cart-button" aria-label={`Cart, ${count} ${count === 1 ? 'item' : 'items'}`}>
              <CartIcon />
              {count > 0 && <span className="cart-count" aria-hidden="true">{count}</span>}
            </NavLink>
          </nav>
        </div>
        <nav className="subnav" aria-label="Categories">
          <div className="subnav-inner">
            <NavLink to="/store" end className="subnav-link">All products</NavLink>
            {PLATFORMS.map((p) => (
              <Link key={p} className="subnav-link" to={`/store?platform=${encodeURIComponent(p)}`}>{p}</Link>
            ))}
            <Link className="subnav-link" to="/store?category=Gift%20card">Gift cards</Link>
            <Link className="subnav-link" to="/store?category=Subscription">Subscriptions</Link>
            <Link className="subnav-link hot" to="/store?sort=discount">Top deals</Link>
          </div>
        </nav>
      </header>
      <main className="main" id="main" tabIndex={-1}>{children}</main>
      <Toasts />
      <footer className="footer">
        <div className="footer-inner">
          <div>
            <div className="logo footer-logo"><span className="logo-mark" aria-hidden="true">k</span><span className="logo-text">keynova</span></div>
            <p>A demo marketplace in Eneba’s style, built by Rachit Ratnam Mudaliar for the Eneba internship assignment. Not affiliated with Eneba. Sellers, ratings and prices are demo data, payments are simulated with test cards and keys are fake.</p>
          </div>
          <nav className="footer-cols" aria-label="Footer">
            <div><b>Shop</b><Link to="/store">All products</Link><Link to="/store?sort=discount">Top deals</Link><Link to="/store?category=Gift%20card">Gift cards</Link></div>
            <div><b>Account</b><Link to="/orders">My orders</Link><Link to="/cart">Cart</Link><Link to="/login">Log in</Link></div>
            <div><b>How it’s built</b><span>Keys encrypted at rest</span><span>Prices set by the server</span><span>No double charges</span></div>
          </nav>
        </div>
      </footer>
    </>
  )
}
