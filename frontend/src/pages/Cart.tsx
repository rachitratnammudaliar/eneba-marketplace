import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api, formatPrice } from '../api'
import { Cover, ErrorBox, Spinner, regionLabel } from '../components'
import { CloseIcon, MinusIcon, PlusIcon, ShieldIcon } from '../icons'
import { useAuth, useCart, useToast } from '../state'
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
  const { items, setQuantity, remove, add } = useCart()
  const { user } = useAuth()
  const { show } = useToast()
  const { quote, error } = useQuote()
  const navigate = useNavigate()

  if (error) return <div className="container"><ErrorBox message={error} /></div>
  if (!quote) return <div className="container center"><Spinner /></div>

  if (items.length === 0) {
    return (
      <div className="container narrow empty">
        <h1>Your cart is empty</h1>
        <p className="muted">Pick a game, compare the sellers and it lands here.</p>
        <Link className="btn btn-primary" to="/store">Browse the store</Link>
      </div>
    )
  }

  const removeLine = (offerId: number, title: string, quantity: number) => {
    remove(offerId)
    show({ message: `Removed ${title}`, action: { label: 'Undo', onClick: () => add(offerId, quantity) } })
  }

  const itemCount = quote.lines.reduce((n, l) => n + (l.missing ? 0 : l.quantity), 0)

  return (
    <div className="container cart">
      <h1>Cart</h1>
      <div className="cart-grid">
        <ul className="cart-lines">
          {quote.lines.map((l) =>
            l.missing ? (
              <li key={l.offerId} className="cart-line problem">
                <span>This offer is no longer available.</span>
                <button type="button" className="btn btn-ghost small" onClick={() => remove(l.offerId)}>Remove</button>
              </li>
            ) : (
              <li key={l.offerId} className={`cart-line ${l.inStock ? '' : 'problem'}`}>
                <Link to={`/p/${l.slug}`} className="cart-line-cover" tabIndex={-1} aria-hidden="true">
                  <Cover coverUrl={l.coverUrl} imageUrl={l.imageUrl} title={l.title} size="sm" />
                </Link>
                <div className="cart-line-info">
                  <Link to={`/p/${l.slug}`} className="cart-line-title">{l.title}</Link>
                  <div className="muted small">{l.platform}, {regionLabel(l.region)}. Sold by {l.sellerName}</div>
                  {!l.inStock && <div className="warn">Only {l.stock} left. Lower the quantity to continue.</div>}
                </div>
                <div className="cart-line-controls">
                  <div className="qty" role="group" aria-label={`Quantity of ${l.title}`}>
                    <button type="button" onClick={() => setQuantity(l.offerId, l.quantity - 1)} disabled={l.quantity <= 1} aria-label="One less"><MinusIcon size={16} /></button>
                    <span aria-live="polite">{l.quantity}</span>
                    <button type="button" onClick={() => setQuantity(l.offerId, l.quantity + 1)} disabled={l.quantity >= Math.min(5, l.stock)} aria-label="One more"><PlusIcon size={16} /></button>
                  </div>
                  <div className="cart-line-price">{formatPrice(l.lineTotal)}</div>
                  <button type="button" className="icon-button small remove" onClick={() => removeLine(l.offerId, l.title, l.quantity)} aria-label={`Remove ${l.title}`}><CloseIcon size={18} /><span className="remove-label" aria-hidden="true">Remove</span></button>
                </div>
              </li>
            )
          )}
        </ul>
        <aside className="summary" aria-label="Order summary">
          <div className="summary-row"><span>{itemCount} {itemCount === 1 ? 'key' : 'keys'}</span><span className="num">{formatPrice(quote.total)}</span></div>
          <div className="summary-row"><span>Service fee</span><span className="num">{formatPrice(0)}</span></div>
          <div className="summary-row total"><span>Total</span><span className="num">{formatPrice(quote.total)}</span></div>
          <button
            type="button"
            className="btn btn-primary btn-lg full"
            disabled={!quote.available}
            onClick={() => navigate(user ? '/checkout' : '/login?next=/checkout')}
          >
            {user ? 'Go to checkout' : 'Log in to check out'}
          </button>
          {!quote.available && <p className="warn">Fix the items marked above to continue.</p>}
          <p className="muted small summary-note"><ShieldIcon size={16} />Prices are checked again by the server when you pay.</p>
        </aside>
      </div>
    </div>
  )
}
