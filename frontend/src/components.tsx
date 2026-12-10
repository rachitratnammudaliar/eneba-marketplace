import { useEffect, useId, useRef, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { api, formatPrice } from './api'
import { CartIcon, CheckIcon, CloseIcon, SearchIcon, UserIcon } from './icons'
import { useAuth, useCart, useToast } from './state'
import type { ProductCard as Card } from './types'

// ---------------- Cover art ----------------
// No licensed box art exists, so covers are typographic and say what the product is:
// a game gets a monogram, a gift card its value, a subscription its length.

const REGION_LABEL: Record<string, string> = { GLOBAL: 'Global', EUROPE: 'Europe', 'NORTH AMERICA': 'North America' }
export const regionLabel = (r: string) => REGION_LABEL[r] ?? r

const ROMAN: Record<string, string> = { ii: '2', iii: '3', iv: '4', v: '5', vi: '6', vii: '7', viii: '8', ix: '9' }

// "Hades II" → Ha2, "Baldur's Gate 3" → BG3, "Halo Infinite" → HI, "Assassin's Creed Mirage" → ACM.
// Release years are skipped ("Cyberpunk 2077" → Cy).
// A sequel number is kept, so series and sequels don't share a monogram.
export function monogram(full: string) {
  // A subtitle after ":" is dropped when the main title alone is two words or more ("Black Myth: Wukong" → BM)
  const main = full.split(':')[0]
  const title = main.trim().split(/\s+/).filter((w) => !/^(the|of|and)$/i.test(w)).length >= 2 ? main : full
  const words = title.replace(/['’]/g, '').replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter((w) => w && !/^(the|of|and|dlc|\d{4})$/i.test(w))
  const numAt = words.findIndex((w, i) => i > 0 && (/^\d{1,2}$/.test(w) || w.toLowerCase() in ROMAN))
  const cap = (w: string) => w.slice(0, 2).charAt(0).toUpperCase() + w.slice(1, 2).toLowerCase()
  if (numAt > 0) {
    const num = ROMAN[words[numAt].toLowerCase()] ?? words[numAt]
    const before = words.slice(0, numAt)
    const letters = before.length === 1 ? cap(before[0]) : before.map((w) => w[0].toUpperCase()).join('').slice(0, num.length === 1 ? 3 : 2)
    return letters + num
  }
  if (words.length === 1) return cap(words[0])
  return words.slice(0, words.length >= 3 ? 3 : 2).map((w) => w[0].toUpperCase()).join('')
}

/**
 * Store artwork is resized and converted to AVIF/WebP by Vercel's image optimizer in production
 * (a 600x900 JPEG becomes a ~15 KB file at card size). In local development the original is used.
 */
function artSrc(url: string, width: 256 | 640) {
  return import.meta.env.DEV ? url : `/_vercel/image?url=${encodeURIComponent(url)}&w=${width}&q=75`
}

// Cover hues come from a curated set that stays clear of the purple page and the purple banner,
// and avoids the muddy olive and brown a random hue can produce.
// Each pair is [top plane, bottom plane]; the dark bottom plane stays in blue to violet, never brown.
const HUES: [number, number][] = [[350, 318], [332, 290], [314, 262], [214, 244], [198, 232], [184, 222], [168, 212], [6, 330], [226, 254], [340, 300]]
const curatedHue = (seed: number) => HUES[Math.abs(Math.round(seed)) % HUES.length]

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

export function Cover({ coverUrl, imageUrl, title, platform, category = 'Game', size = 'md', showTitle = false, priority = false }: {
  coverUrl: string; imageUrl?: string | null; title: string; platform?: string; category?: string; size?: 'sm' | 'md' | 'lg'; showTitle?: boolean
  /** Above-the-fold art (first cards, product page): loaded right away, as it is likely the largest paint */
  priority?: boolean
}) {
  // Official artwork when the store has it; if it fails to load, the typographic cover is still underneath
  const [artFailed, setArtFailed] = useState(false)
  const showArt = !!imageUrl && !artFailed
  const [hue, hue2] = curatedHue(coverUrl.startsWith('gradient:') ? Number(coverUrl.slice(9)) : 0)
  const face = coverFace(title, category)
  const kind = category === 'Gift card' ? 'gift' : category === 'Subscription' ? 'sub' : 'game'
  return (
    <div className={`cover cover-${size} cover-${kind} ${showArt ? 'has-art' : ''}`} style={{ '--h': hue, '--h2': hue2 } as CSSProperties} aria-hidden="true">
      {showArt && (
        <img
          className="cover-art"
          src={artSrc(imageUrl!, size === 'lg' ? 640 : 256)}
          alt=""
          loading={priority || size === 'lg' ? 'eager' : 'lazy'}
          fetchPriority={priority || size === 'lg' ? 'high' : 'auto'}
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setArtFailed(true)}
        />
      )}
      {platform && size !== 'sm' && <span className="cover-platform">{platform}</span>}
      {!showArt && <span className="cover-big">{face.big}</span>}
      {!showArt && face.small && size !== 'sm' && <span className="cover-small">{face.small}</span>}
      {showTitle && !showArt && <span className="cover-title">{title}</span>}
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

export function ProductCard({ p, priority = false }: { p: Card; priority?: boolean }) {
  return (
    <Link to={`/p/${p.slug}`} className={`card ${p.soldOut ? 'is-sold-out' : ''}`}>
      <Cover coverUrl={p.coverUrl} imageUrl={p.imageUrl} title={p.title} category={p.category} priority={priority} />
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

/** "The Witcher 3: Wild Hunt GOTY" → "The Witcher 3": enough to recognise, short enough to scan */
export const shortTitle = (t: string) => t.split(':')[0].replace(/\s+(GOTY|Premium Edition|Deluxe|Prime Status)$/i, '')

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
  // Opening a product is the end of a search, so the box is cleared for the next one
  useEffect(() => { if (location.pathname.startsWith('/p/')) { setQ(''); setActive(-1) } }, [location.pathname])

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
          title="Press / to search from anywhere"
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
        {expanded ? (results.length ? `${results.length} results${didYouMean ? `, no exact match, closest is ${shortTitle(didYouMean)}` : ''}` : `No results for ${loaded}`) : ''}
      </div>
      {expanded && (
        <div className="search-dropdown">
          {didYouMean && <div className="did-you-mean">No exact match for “{loaded}”. Closest: <b>{shortTitle(didYouMean)}</b></div>}
          <ul role="listbox" id={listId} aria-label="Search results">
            {results.map((r, i) => (
              <li key={r.id} role="option" id={optionId(i)} aria-selected={i === active}>
                <Link to={`/p/${r.slug}`} className={`search-item ${i === active ? 'active' : ''}`} tabIndex={-1} onMouseEnter={() => setActive(i)}>
                  <Cover coverUrl={r.coverUrl} imageUrl={r.imageUrl} title={r.title} category={r.category} size="sm" />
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
          <div className="search-hint" aria-hidden="true"><kbd>↑</kbd><kbd>↓</kbd> to choose, <kbd>Enter</kbd> to open, <kbd>Esc</kbd> to close</div>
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
        {user ? <span className="avatar-initial" aria-hidden="true">{user.displayName.trim()[0]?.toUpperCase() ?? '?'}</span> : <UserIcon />}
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
  const { user, logout } = useAuth()
  const { count } = useCart()
  const location = useLocation()
  const navigate = useNavigate()

  // The category bar links differ only by query string, so the active one is worked out here
  const sp = new URLSearchParams(location.search)
  const onStore = location.pathname === '/store'
  const only = (key: string, value: string) => onStore && sp.get(key) === value && [...sp.keys()].every((k) => [key, 'page', 'sort'].includes(k))
  const activeKey = !onStore ? null
    : sp.get('sort') === 'discount' && !sp.get('platform') && !sp.get('category') && !sp.get('q') ? 'deals'
    : PLATFORMS.find((p) => only('platform', p)) ?? (only('category', 'Gift card') ? 'gift' : only('category', 'Subscription') ? 'sub'
    : ['platform', 'category', 'region', 'q', 'minPrice', 'maxPrice'].some((k) => sp.get(k)) ? null : 'all')
  const sub = (key: string, to: string, label: string, extra = '') => (
    <Link key={key} className={`subnav-link ${extra} ${activeKey === key ? 'active' : ''}`} to={to} aria-current={activeKey === key ? 'page' : undefined}>{label}</Link>
  )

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
            {sub('all', '/store', 'All products')}
            {PLATFORMS.map((p) => sub(p, `/store?platform=${encodeURIComponent(p)}`, p))}
            {sub('gift', '/store?category=Gift%20card', 'Gift cards')}
            {sub('sub', '/store?category=Subscription', 'Subscriptions')}
            {sub('deals', '/store?sort=discount', 'Top deals', 'hot')}
          </div>
        </nav>
      </header>
      <main className="main" id="main" tabIndex={-1}>{children}</main>
      <Toasts />
      <footer className="footer">
        <div className="footer-inner">
          <div>
            <div className="logo footer-logo"><span className="logo-mark" aria-hidden="true">k</span><span className="logo-text">keynova</span></div>
            <p>A demo marketplace in Eneba’s style, built by Rachit Ratnam Mudaliar for the Eneba internship assignment. Not affiliated with Eneba. Sellers, ratings and prices are demo data, payments are simulated with test cards and keys are fake. Game artwork belongs to its publishers and is shown from the Steam store to identify each game.</p>
          </div>
          <nav className="footer-cols" aria-label="Footer">
            <div><b>Shop</b><Link to="/store">All products</Link><Link to="/store?sort=discount">Top deals</Link><Link to="/store?category=Gift%20card">Gift cards</Link></div>
            <div><b>Account</b><Link to="/orders">My orders</Link><Link to="/cart">Cart</Link>
              {user
                ? <button type="button" className="footer-button" onClick={async () => { await logout(); navigate('/') }}>Log out</button>
                : <Link to="/login">Log in</Link>}
            </div>
            <div><b>How it’s built</b>
              <ul className="built-list">
                <li><CheckIcon size={15} />Keys encrypted at rest</li>
                <li><CheckIcon size={15} />Prices set by the server</li>
                <li><CheckIcon size={15} />No double charges</li>
              </ul>
            </div>
          </nav>
        </div>
      </footer>
    </>
  )
}
