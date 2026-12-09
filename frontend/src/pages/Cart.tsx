import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api, formatPrice } from '../api'
import { Cover, ErrorBox, Spinner } from '../components'
import { useAuth, useCart } from '../state'
import type { Quote } from '../types'

/** Fetches the server's price for the current cart. The browser never decides a price. */
export function useQuote() {
  const { items } = useCart()
  const [quote, setQuote] = useState<Quote | null>(null)
  const [error, setError] = useState<string | null>(null)
  const key = JSON.stringify(items)

  useEffect(() => {
    if (items.length === 0) {
      setQuote({ lines: [], total: 0, currency: 'EUR', available: true })
      return
    }
    setError(null)
    api.post<Quote>('/api/cart/quote', { items }).then(setQuote).catch((e) => setError(e.message))
  }, [key])

  return { quote, error }
}

export default function Cart() {
  const { items, setQuantity, remove } = useCart()
  const { user } = useAuth()
  const { quote, error } = useQuote()
  const navigate = useNavigate()

  if (error) return <div className="container"><ErrorBox message={error} /></div>
  if (!quote) return <div className="container center"><Spinner /></div>

  if (items.length === 0) {
    return (
      <div className="container narrow empty">
        <h1>Your cart is empty</h1>
        <p>Find a game you like and add it here.</p>
        <Link className="btn btn-primary" to="/store">Browse the store</Link>
      </div>
    )
  }

  return (
    <div className="container cart">
      <h1>Cart</h1>
      <div className="cart-grid">
        <div className="cart-lines">
          {quote.lines.map((l) =>
            l.missing ? (
              <div key={l.offerId} className="cart-line sold-out">
                <span>This offer is no longer available.</span>
                <button className="link" onClick={() => remove(l.offerId)}>Remove</button>
              </div>
            ) : (
              <div key={l.offerId} className={`cart-line ${l.inStock ? '' : 'sold-out'}`}>
                <Link to={`/p/${l.slug}`}><Cover coverUrl={l.coverUrl} title={l.title} size="sm" /></Link>
                <div className="cart-line-info">
                  <Link to={`/p/${l.slug}`} className="cart-line-title">{l.title}</Link>
                  <div className="muted">{l.platform} · {l.region} · sold by {l.sellerName}</div>
                  {!l.inStock && <div className="warn">Only {l.stock} left — lower the quantity</div>}
                </div>
                <div className="qty">
                  <button onClick={() => setQuantity(l.offerId, l.quantity - 1)} disabled={l.quantity <= 1} aria-label="Less">−</button>
                  <span>{l.quantity}</span>
                  <button onClick={() => setQuantity(l.offerId, l.quantity + 1)} disabled={l.quantity >= Math.min(5, l.stock)} aria-label="More">+</button>
                </div>
                <div className="cart-line-price">{formatPrice(l.lineTotal)}</div>
                <button className="link" onClick={() => remove(l.offerId)} aria-label={`Remove ${l.title}`}>✕</button>
              </div>
            )
          )}
        </div>
        <aside className="summary">
          <div className="summary-row"><span>Subtotal</span><span>{formatPrice(quote.total)}</span></div>
          <div className="summary-row"><span>Service fee</span><span>{formatPrice(0)}</span></div>
          <div className="summary-row total"><span>Total</span><span>{formatPrice(quote.total)}</span></div>
          <button
            className="btn btn-primary full"
            disabled={!quote.available}
            onClick={() => navigate(user ? '/checkout' : '/login?next=/checkout')}
          >
            {user ? 'Proceed to checkout' : 'Log in to check out'}
          </button>
          {!quote.available && <p className="warn">Fix the items marked above to continue.</p>}
        </aside>
      </div>
    </div>
  )
}
