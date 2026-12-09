import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { api, formatPrice } from '../api'
import { ErrorBox, Spinner } from '../components'
import { ShieldIcon } from '../icons'
import { useAuth, useCart } from '../state'
import { useQuote } from './Cart'

// Card fields are formatted as you type and checked before sending. The server checks them
// again and, in this demo, only accepts published test card numbers.

const digits = (s: string) => s.replace(/\D/g, '')
const formatCard = (s: string) => digits(s).slice(0, 19).replace(/(\d{4})(?=\d)/g, '$1 ')
const formatExpiry = (s: string) => {
  const d = digits(s).slice(0, 4)
  return d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d
}

function validate(card: { name: string; cardNumber: string; expiry: string; cvc: string }) {
  const errors: Partial<Record<keyof typeof card, string>> = {}
  if (card.name.trim().length < 2) errors.name = 'Enter the name on the card.'
  if (!/^\d{13,19}$/.test(digits(card.cardNumber))) errors.cardNumber = 'Card numbers have 13 to 19 digits.'
  const m = card.expiry.match(/^(\d{2})\/(\d{2})$/)
  if (!m || Number(m[1]) < 1 || Number(m[1]) > 12) errors.expiry = 'Use MM/YY, for example 12/30.'
  else if (new Date(2000 + Number(m[2]), Number(m[1])) <= new Date()) errors.expiry = 'This card has expired.'
  if (!/^\d{3,4}$/.test(card.cvc)) errors.cvc = 'The CVC is the 3 or 4 digits on the back.'
  return errors
}

export default function Checkout() {
  const { user, ready } = useAuth()
  const { items, clear } = useCart()
  const { quote, error } = useQuote()
  const navigate = useNavigate()
  const [card, setCard] = useState({ cardNumber: '4242 4242 4242 4242', expiry: '12/30', cvc: '123', name: user?.displayName ?? '' })
  type Field = 'name' | 'cardNumber' | 'expiry' | 'cvc'
  // A field shows its error once you leave it, or once you try to pay
  const [touched, setTouched] = useState<Partial<Record<Field, boolean>>>({})
  const [paying, setPaying] = useState(false)
  const [payError, setPayError] = useState<string | null>(null)
  // One idempotency key per checkout attempt: double clicks or retries can't create two orders
  const idempotencyKey = useRef(crypto.randomUUID())
  // Set once payment succeeds, so emptying the cart doesn't bounce us to /cart before the order page
  const paid = useRef(false)
  const errorRef = useRef<HTMLDivElement>(null)
  const formRef = useRef<HTMLFormElement>(null)

  // On a fresh load the user arrives after the first render, so the name is filled in then
  useEffect(() => {
    if (user) setCard((c) => (c.name ? c : { ...c, name: user.displayName }))
  }, [user])

  // After a failed payment, focus goes to the message so keyboard and screen reader users hear it
  useEffect(() => { if (payError) errorRef.current?.focus() }, [payError])

  if (!ready) return <div className="container center"><Spinner /></div>
  if (!user) return <Navigate to="/login?next=/checkout" replace />
  if (items.length === 0 && !paid.current) return <Navigate to="/cart" replace />
  if (error) return <div className="container"><ErrorBox message={error} /></div>
  if (!quote) return <div className="container center"><Spinner /></div>

  const errors = validate(card)
  const showError = (k: Field) => (touched[k] ? errors[k] : undefined)

  const pay = async (e: FormEvent) => {
    e.preventDefault()
    setTouched({ name: true, cardNumber: true, expiry: true, cvc: true })
    const firstInvalid = (['name', 'cardNumber', 'expiry', 'cvc'] as const).find((k) => errors[k])
    if (firstInvalid) {
      formRef.current?.querySelector<HTMLInputElement>(`#co-${firstInvalid}`)?.focus()
      return
    }
    if (paying) return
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

  const field = (k: Field, label: string, props: Record<string, unknown>, format: (v: string) => string = (v) => v) => (
    <label className={showError(k) ? 'has-error' : ''}>
      {label}
      <input
        id={`co-${k}`}
        value={card[k]}
        onBlur={() => setTouched((t) => ({ ...t, [k]: true }))}
        onChange={(e) => setCard({ ...card, [k]: format(e.target.value) })}
        aria-invalid={!!showError(k)}
        aria-describedby={showError(k) ? `${k}-err` : undefined}
        autoComplete="off"
        required
        {...props}
      />
      {showError(k) && <span className="field-error" id={`${k}-err`}>{showError(k)}</span>}
    </label>
  )

  return (
    <div className="container checkout">
      <h1>Checkout</h1>
      <div className="cart-grid">
        <form className="pay-form" onSubmit={pay} noValidate ref={formRef}>
          <div className="test-mode">
            <b>Test mode, no real money.</b> Pay with <code>4242 4242 4242 4242</code>, or use <code>4000 0000 0000 0002</code> to see a declined payment. Never enter a real card here.
          </div>
          {field('name', 'Name on card', { maxLength: 60 })}
          {field('cardNumber', 'Card number', { inputMode: 'numeric', maxLength: 23 }, formatCard)}
          <div className="two">
            {field('expiry', 'Expiry (MM/YY)', { inputMode: 'numeric', maxLength: 5, placeholder: 'MM/YY' }, formatExpiry)}
            {field('cvc', 'CVC', { inputMode: 'numeric', maxLength: 4 }, (v) => digits(v).slice(0, 4))}
          </div>
          {payError && <div ref={errorRef} tabIndex={-1} className="focus-target"><ErrorBox message={payError} /></div>}
          {/* Stays focusable while paying (aria-disabled), so focus isn't dropped to the top of the page */}
          <button className="btn btn-primary btn-lg full" disabled={!quote.available} aria-disabled={paying}>
            {paying ? 'Processing payment…' : `Pay ${formatPrice(quote.total)}`}
          </button>
          <p className="muted small summary-note"><ShieldIcon size={16} />Card details are checked, then discarded. They are never stored or logged.</p>
        </form>
        <aside className="summary" aria-label="Order summary">
          <div className="summary-head">
            <h2>Order summary</h2>
            <Link to="/cart" className="text-link small">Edit cart</Link>
          </div>
          {quote.lines.filter((l) => !l.missing).map((l) => (
            <div className="summary-row" key={l.offerId}><span>{l.quantity} × {l.title}</span><span className="num">{formatPrice(l.lineTotal)}</span></div>
          ))}
          <div className="summary-row total"><span>Total</span><span className="num">{formatPrice(quote.total)}</span></div>
          <p className="muted small">Your keys appear on the next screen the moment the payment goes through.</p>
        </aside>
      </div>
    </div>
  )
}
