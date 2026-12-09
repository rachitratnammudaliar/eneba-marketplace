import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { api, formatPrice } from './api'
import { useAuth, useCart } from './state'
import type { ProductCard as Card } from './types'

// ---------------- Cover art ----------------
// We don't use copyrighted box art; covers are generated from the product's hue and title.

export function Cover({ coverUrl, title, platform, size = 'md' }: { coverUrl: string; title: string; platform?: string; size?: 'sm' | 'md' | 'lg' }) {
  const hue = coverUrl.startsWith('gradient:') ? Number(coverUrl.slice(9)) : 260
  const style = {
    background: `radial-gradient(120% 90% at 20% 10%, hsl(${hue} 90% 62%) 0%, transparent 55%),
                 radial-gradient(90% 80% at 90% 100%, hsl(${(hue + 60) % 360} 85% 45%) 0%, transparent 60%),
                 linear-gradient(160deg, hsl(${hue} 60% 22%), hsl(${(hue + 40) % 360} 55% 12%))`,
  }
  return (
    <div className={`cover cover-${size}`} style={style} aria-hidden="true">
      <span className="cover-title">{title}</span>
      {platform && <span className="cover-platform">{platform}</span>}
    </div>
  )
}

export function PlatformBadge({ platform, region }: { platform: string; region: string }) {
  return (
    <div className="badges">
      <span className="badge">{platform}</span>
      <span className={`badge region ${region === 'GLOBAL' ? 'global' : ''}`}>{region}</span>
    </div>
  )
}

export function ProductCard({ p }: { p: Card }) {
  return (
    <Link to={`/p/${p.slug}`} className="card">
      <Cover coverUrl={p.coverUrl} title={p.title} platform={p.platform} />
      <div className="card-body">
        <PlatformBadge platform={p.platform} region={p.region} />
        <h3 className="card-title">{p.title}</h3>
        <div className="card-from">From</div>
        <div className="price-row">
          <span className="price">{formatPrice(p.price)}</span>
          {p.discountPercent !== null && <span className="discount">-{p.discountPercent}%</span>}
        </div>
        {p.originalPrice !== null && <div className="old-price">{formatPrice(p.originalPrice)}</div>}
        <div className="offers-count">{p.offerCount} {p.offerCount === 1 ? 'offer' : 'offers'}</div>
      </div>
    </Link>
  )
}

export function Spinner() {
  return <div className="spinner" role="status" aria-label="Loading" />
}

export function ErrorBox({ message }: { message: string }) {
  return <div className="error-box" role="alert">{message}</div>
}

// ---------------- Global search (header) ----------------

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
  const debounced = useDebounced(q.trim(), 200)
  const navigate = useNavigate()
  const location = useLocation()
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => setOpen(false), [location.pathname])

  useEffect(() => {
    if (debounced.length < 2) {
      setResults([])
      setDidYouMean(null)
      return
    }
    const ctrl = { cancelled: false }
    api.get<{ items: Card[]; didYouMean: string | null }>(`/api/search?q=${encodeURIComponent(debounced)}`)
      .then((r) => {
        if (!ctrl.cancelled) {
          setResults(r.items)
          setDidYouMean(r.didYouMean)
          setActive(-1)
        }
      })
      .catch(() => {})
    return () => { ctrl.cancelled = true }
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

  return (
    <div className="search" ref={box}>
      <form role="search" onSubmit={(e) => { e.preventDefault(); submit() }}>
        <svg className="search-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M10 2a8 8 0 0 1 6.3 12.9l5.4 5.4-1.4 1.4-5.4-5.4A8 8 0 1 1 10 2Zm0 2a6 6 0 1 0 0 12 6 6 0 0 0 0-12Z" /></svg>
        <input
          value={q}
          onChange={(e) => { setQ(e.target.value); setOpen(true) }}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(results.length - 1, a + 1)) }
            if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(-1, a - 1)) }
            if (e.key === 'Escape') setOpen(false)
          }}
          placeholder="Search games, gift cards, top-ups…"
          aria-label="Search products"
          maxLength={80}
        />
      </form>
      {open && debounced.length >= 2 && (
        <div className="search-dropdown">
          {didYouMean && <div className="did-you-mean">Showing results for <b>{didYouMean}</b></div>}
          {results.length === 0 && <div className="search-empty">No results for “{debounced}”</div>}
          {results.map((r, i) => (
            <Link key={r.id} to={`/p/${r.slug}`} className={`search-item ${i === active ? 'active' : ''}`}>
              <Cover coverUrl={r.coverUrl} title={r.title} size="sm" />
              <div className="search-item-text">
                <div className="search-item-title">{r.title}</div>
                <div className="search-item-meta">{r.platform} · {r.region}</div>
              </div>
              <div className="search-item-price">{formatPrice(r.price)}</div>
            </Link>
          ))}
          {results.length > 0 && (
            <button className="search-all" onClick={submit}>See all results for “{debounced}”</button>
          )}
        </div>
      )}
    </div>
  )
}

// ---------------- Layout ----------------

export function Layout({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth()
  const { count } = useCart()
  const navigate = useNavigate()

  return (
    <>
      <header className="header">
        <div className="header-inner">
          <Link to="/" className="logo" aria-label="Home">
            <span className="logo-mark">k</span>
            <span className="logo-text">keynova</span>
          </Link>
          <GlobalSearch />
          <nav className="header-actions">
            <NavLink to="/store" className="header-link">Store</NavLink>
            {user ? (
              <>
                <NavLink to="/orders" className="header-link">My orders</NavLink>
                <button className="header-link as-button" onClick={async () => { await logout(); navigate('/') }}>
                  Log out ({user.displayName})
                </button>
              </>
            ) : (
              <>
                <NavLink to="/login" className="header-link">Log in</NavLink>
                <NavLink to="/register" className="header-link">Register</NavLink>
              </>
            )}
            <NavLink to="/cart" className="cart-button" aria-label={`Cart, ${count} items`}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 18a2 2 0 1 1 0 4 2 2 0 0 1 0-4Zm10 0a2 2 0 1 1 0 4 2 2 0 0 1 0-4ZM1 2h3.3l.9 2H21l-3.6 8.4a2 2 0 0 1-1.8 1.2H8.1l-.9 1.6H19v2H5.6a1.5 1.5 0 0 1-1.3-2.2l1.5-2.7L2.7 4H1V2Z" /></svg>
              {count > 0 && <span className="cart-count">{count}</span>}
            </NavLink>
          </nav>
        </div>
        <div className="subnav">
          <div className="subnav-inner">
            {['Steam', 'Xbox', 'PlayStation', 'Nintendo', 'EA App', 'Ubisoft Connect'].map((p) => (
              <Link key={p} to={`/store?platform=${encodeURIComponent(p)}`}>{p}</Link>
            ))}
            <Link to="/store?category=Gift%20card">Gift cards</Link>
            <Link to="/store?category=Subscription">Subscriptions</Link>
            <Link to="/store?sort=price_asc&maxPrice=15" className="subnav-hot">Under €15</Link>
          </div>
        </div>
      </header>
      <main className="main">{children}</main>
      <footer className="footer">
        <div className="footer-inner">
          <div>
            <div className="logo footer-logo"><span className="logo-mark">k</span><span className="logo-text">keynova</span></div>
            <p>Keynova is a demo marketplace in Eneba’s style, built by Rachit Ratnam Mudaliar for the Eneba internship assignment. Not affiliated with Eneba. Payments are simulated (test cards only) and keys are fake.</p>
          </div>
          <div className="footer-cols">
            <div><b>Buy</b><Link to="/store">All products</Link><Link to="/store?sort=price_asc">Cheapest first</Link></div>
            <div><b>Account</b><Link to="/orders">My orders</Link><Link to="/cart">Cart</Link></div>
            <div><b>Secure</b><span>Encrypted keys</span><span>Server-side pricing</span></div>
          </div>
        </div>
      </footer>
    </>
  )
}
