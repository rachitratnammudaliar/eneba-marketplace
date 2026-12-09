import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { api, formatPrice } from '../api'
import { ErrorBox, Spinner } from '../components'
import { useAuth, useCart } from '../state'
import { useQuote } from './Cart'

export default function Checkout() {
  const { user, ready } = useAuth()
  const { items, clear } = useCart()
  const { quote, error } = useQuote()
  const navigate = useNavigate()
  const [card, setCard] = useState({ cardNumber: '4242 4242 4242 4242', expiry: '12/30', cvc: '123', name: user?.displayName ?? '' })
  const [paying, setPaying] = useState(false)
  const [payError, setPayError] = useState<string | null>(null)
  // One idempotency key per checkout attempt: double clicks or retries can't create two orders
  const idempotencyKey = useRef(crypto.randomUUID())
  // Set once payment succeeds, so emptying the cart doesn't bounce us to /cart before the order page
  const paid = useRef(false)

  if (!ready) return <div className="container center"><Spinner /></div>
  if (!user) return <Navigate to="/login?next=/checkout" replace />
  if (items.length === 0 && !paid.current) return <Navigate to="/cart" replace />
  if (error) return <div className="container"><ErrorBox message={error} /></div>
  if (!quote) return <div className="container center"><Spinner /></div>

  const pay = async (e: FormEvent) => {
    e.preventDefault()
    setPaying(true)
    setPayError(null)
    try {
      const r = await api.post<{ orderId: string }>(
        '/api/checkout',
        { items, payment: { cardNumber: card.cardNumber, expiry: card.expiry, cvc: card.cvc } },
        { 'Idempotency-Key': idempotencyKey.current }
      )
      paid.current = true
      navigate(`/orders/${r.orderId}?new=1`, { replace: true })
      clear()
    } catch (err) {
      setPayError((err as Error).message)
      idempotencyKey.current = crypto.randomUUID() // a failed attempt can be retried as a new one
    } finally {
      setPaying(false)
    }
  }

  return (
    <div className="container checkout">
      <h1>Checkout</h1>
      <div className="cart-grid">
        <form className="pay-form" onSubmit={pay}>
          <div className="test-mode">
            <b>Test mode.</b> No real money. Use <code>4242 4242 4242 4242</code> to pay, or <code>4000 0000 0000 0002</code> to see a declined payment.
            Never enter a real card.
          </div>
          <label>Name on card<input value={card.name} onChange={(e) => setCard({ ...card, name: e.target.value })} autoComplete="off" maxLength={60} /></label>
          <label>Card number<input value={card.cardNumber} onChange={(e) => setCard({ ...card, cardNumber: e.target.value })} inputMode="numeric" autoComplete="off" maxLength={23} /></label>
          <div className="two">
            <label>Expiry (MM/YY)<input value={card.expiry} onChange={(e) => setCard({ ...card, expiry: e.target.value })} autoComplete="off" maxLength={5} /></label>
            <label>CVC<input value={card.cvc} onChange={(e) => setCard({ ...card, cvc: e.target.value })} inputMode="numeric" autoComplete="off" maxLength={4} /></label>
          </div>
          {payError && <ErrorBox message={payError} />}
          <button className="btn btn-primary full" disabled={paying || !quote.available}>
            {paying ? 'Processing…' : `Pay ${formatPrice(quote.total)}`}
          </button>
        </form>
        <aside className="summary">
          <h2>Order summary</h2>
          {quote.lines.filter((l) => !l.missing).map((l) => (
            <div className="summary-row" key={l.offerId}><span>{l.quantity} × {l.title}</span><span>{formatPrice(l.lineTotal)}</span></div>
          ))}
          <div className="summary-row total"><span>Total</span><span>{formatPrice(quote.total)}</span></div>
          <p className="muted small">Keys are delivered instantly to your account after payment.</p>
        </aside>
      </div>
    </div>
  )
}
