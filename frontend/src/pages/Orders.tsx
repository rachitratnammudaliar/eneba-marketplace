import { useEffect, useState } from 'react'
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom'
import { ApiError, api, formatPrice } from '../api'
import { Cover, ErrorBox, NotFound, Spinner } from '../components'
import { CheckIcon, CopyIcon, KeyIcon } from '../icons'
import { useAuth } from '../state'

interface OrderSummary { id: string; total: number; currency: string; status: string; createdAt: string; itemCount: number; titles: string }
interface OrderItem { title: string; slug: string; coverUrl: string; imageUrl: string | null; platform: string; seller: string; price: number; key: string }
interface OrderDetail { id: string; total: number; currency: string; status: string; paymentRef: string; createdAt: string; items: OrderItem[] }

const dateFmt = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })

// Where each platform redeems a key. Shown under every key so the buyer knows the next step.
const ACTIVATE: Record<string, string[]> = {
  Steam: ['Open Steam and go to Games', 'Choose “Activate a Product on Steam…”', 'Paste the key and confirm'],
  Xbox: ['Go to the Microsoft Store or xbox.com/redeem', 'Sign in with your Xbox account', 'Paste the key and confirm'],
  PlayStation: ['Open PlayStation Store', 'Choose “Redeem codes” in the menu', 'Paste the code and confirm'],
  Nintendo: ['Open Nintendo eShop', 'Choose “Redeem code”', 'Paste the code and confirm'],
  'EA App': ['Open the EA app and go to your profile', 'Choose “Redeem code”', 'Paste the key and confirm'],
  'Ubisoft Connect': ['Open Ubisoft Connect', 'Choose “Activate a key” in the menu', 'Paste the key and confirm'],
  'Battle.net': ['Open Battle.net and go to your account', 'Choose “Redeem a code”', 'Paste the key and confirm'],
  Rockstar: ['Open the Rockstar Games Launcher', 'Go to Settings, then “Activate a code”', 'Paste the key and confirm'],
  Minecraft: ['Go to minecraft.net/redeem', 'Sign in with your Microsoft account', 'Paste the code and confirm'],
}

export function Orders() {
  const { user, ready } = useAuth()
  const [orders, setOrders] = useState<OrderSummary[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (user) api.get<{ orders: OrderSummary[] }>('/api/orders').then((r) => setOrders(r.orders)).catch((e) => setError(e.message))
  }, [user])

  if (!ready) return <div className="container center"><Spinner /></div>
  if (!user) return <Navigate to="/login?next=/orders" replace />
  if (error) return <div className="container"><ErrorBox message={error} /></div>
  if (!orders) return <div className="container center"><Spinner /></div>

  return (
    <div className="container narrow">
      <h1>My orders</h1>
      {orders.length === 0 ? (
        <div className="empty">
          <p className="muted">No orders yet. Keys you buy show up here, ready to copy.</p>
          <Link className="btn btn-primary" to="/store">Start shopping</Link>
        </div>
      ) : (
        <ul className="order-list">
          {orders.map((o) => (
            <li key={o.id}>
              <Link to={`/orders/${o.id}`} className="order-card">
                <span>
                  <b>{o.titles}</b>
                  <span className="muted small order-meta">{dateFmt.format(new Date(o.createdAt))}, {o.itemCount} {o.itemCount === 1 ? 'key' : 'keys'}</span>
                </span>
                <span className="order-total">
                  <span className="num">{formatPrice(o.total, o.currency)}</span>
                  <span className="status"><CheckIcon size={14} />Paid</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function KeyCard({ item }: { item: OrderItem }) {
  const [copied, setCopied] = useState(false)
  const [revealed, setRevealed] = useState(false)
  const steps = ACTIVATE[item.platform]

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(item.key)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch {
      setRevealed(true) // clipboard blocked: show the key so it can be copied by hand
    }
  }

  return (
    <article className="key-card">
      <Cover coverUrl={item.coverUrl} imageUrl={item.imageUrl} title={item.title} size="sm" />
      <div className="key-info">
        <h2 className="key-title"><Link to={`/p/${item.slug}`}>{item.title}</Link></h2>
        <p className="muted small">{item.platform} key, sold by {item.seller}, {formatPrice(item.price)}</p>
        <div className="key-row">
          <code className={`game-key ${revealed ? '' : 'masked'}`} aria-label={revealed ? `Key ${item.key}` : 'Key hidden'}>
            {revealed ? item.key : '•••••-•••••-•••••'}
          </code>
          <button type="button" className="btn btn-primary small" onClick={copy}>
            {copied ? <><CheckIcon size={16} />Copied</> : <><CopyIcon size={16} />Copy key</>}
          </button>
          <button type="button" className="btn btn-ghost small" onClick={() => setRevealed((r) => !r)}>{revealed ? 'Hide' : 'Show'}</button>
        </div>
        {steps && (
          <details className="activate">
            <summary>How to activate on {item.platform}</summary>
            <ol>{steps.map((s) => <li key={s}>{s}</li>)}</ol>
          </details>
        )}
      </div>
    </article>
  )
}

export function OrderPage() {
  const { id = '' } = useParams()
  const [params] = useSearchParams()
  const { user, ready } = useAuth()
  const [order, setOrder] = useState<OrderDetail | null>(null)
  const [error, setError] = useState<ApiError | null>(null)

  useEffect(() => {
    if (user) api.get<{ order: OrderDetail }>(`/api/orders/${encodeURIComponent(id)}`).then((r) => setOrder(r.order)).catch((e) => setError(e))
  }, [id, user])

  if (!ready) return <div className="container center"><Spinner /></div>
  if (!user) return <Navigate to={`/login?next=/orders/${id}`} replace />
  if (error?.status === 404) return <NotFound title="We can’t find that order" text="It isn’t in your account. Your orders are always listed under My orders." />
  if (error) return <div className="container"><ErrorBox message={error.message} /></div>
  if (!order) return <div className="container center"><Spinner /></div>

  const isNew = params.get('new') === '1'
  const n = order.items.length

  return (
    <div className="container narrow order-page">
      <header className={`order-hero ${isNew ? 'is-new' : ''}`}>
        <span className="order-hero-icon" aria-hidden="true"><KeyIcon size={28} /></span>
        <div>
          <h1>{isNew ? (n === 1 ? 'Your key is ready' : `Your ${n} keys are ready`) : 'Order details'}</h1>
          <p className="muted">
            {isNew ? 'Payment went through. Copy a key, then follow the steps for its platform.' : `Paid ${dateFmt.format(new Date(order.createdAt))}.`}
          </p>
        </div>
      </header>

      <div className="key-list">
        {order.items.map((it, i) => <KeyCard key={i} item={it} />)}
      </div>

      <dl className="order-facts">
        <div><dt>Total paid</dt><dd className="num">{formatPrice(order.total, order.currency)}</dd></div>
        <div><dt>Order</dt><dd>#{order.id.slice(0, 8)}</dd></div>
        <div><dt>Test payment reference</dt><dd>{order.paymentRef}</dd></div>
      </dl>
      <div className="order-actions">
        <Link to="/orders" className="btn btn-ghost">All orders</Link>
        <Link to="/store" className="btn btn-ghost">Keep shopping</Link>
      </div>
    </div>
  )
}
