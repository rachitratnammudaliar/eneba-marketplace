import { useEffect, useState } from 'react'
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom'
import { api, formatPrice } from '../api'
import { Cover, ErrorBox, Spinner } from '../components'
import { useAuth } from '../state'

interface OrderSummary { id: string; total: number; currency: string; status: string; createdAt: string; itemCount: number; titles: string }
interface OrderDetail {
  id: string; total: number; currency: string; status: string; paymentRef: string; createdAt: string
  items: { title: string; slug: string; coverUrl: string; platform: string; seller: string; price: number; key: string }[]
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
      {orders.length === 0 && <div className="empty"><p>No orders yet.</p><Link className="btn btn-primary" to="/store">Start shopping</Link></div>}
      <div className="order-list">
        {orders.map((o) => (
          <Link key={o.id} to={`/orders/${o.id}`} className="order-card">
            <div>
              <b>{o.titles}</b>
              <div className="muted">{new Date(o.createdAt).toLocaleString('en-GB')} · {o.itemCount} {o.itemCount === 1 ? 'key' : 'keys'}</div>
            </div>
            <div className="order-total">{formatPrice(o.total, o.currency)}<span className="status">{o.status}</span></div>
          </Link>
        ))}
      </div>
    </div>
  )
}

export function OrderPage() {
  const { id = '' } = useParams()
  const [params] = useSearchParams()
  const { user, ready } = useAuth()
  const [order, setOrder] = useState<OrderDetail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [revealed, setRevealed] = useState<Record<number, boolean>>({})
  const [copied, setCopied] = useState<number | null>(null)

  useEffect(() => {
    if (user) api.get<{ order: OrderDetail }>(`/api/orders/${encodeURIComponent(id)}`).then((r) => setOrder(r.order)).catch((e) => setError(e.message))
  }, [id, user])

  if (!ready) return <div className="container center"><Spinner /></div>
  if (!user) return <Navigate to={`/login?next=/orders/${id}`} replace />
  if (error) return <div className="container"><ErrorBox message={error} /></div>
  if (!order) return <div className="container center"><Spinner /></div>

  const copy = async (i: number, key: string) => {
    await navigator.clipboard.writeText(key)
    setCopied(i)
    setTimeout(() => setCopied(null), 1500)
  }

  return (
    <div className="container narrow">
      {params.get('new') && <div className="success">Payment successful — your keys are ready.</div>}
      <h1>Order</h1>
      <div className="muted">#{order.id.slice(0, 8)} · {new Date(order.createdAt).toLocaleString('en-GB')} · payment {order.paymentRef}</div>
      <div className="key-list">
        {order.items.map((it, i) => (
          <div className="key-card" key={i}>
            <Cover coverUrl={it.coverUrl} title={it.title} size="sm" />
            <div className="key-info">
              <Link to={`/p/${it.slug}`}><b>{it.title}</b></Link>
              <div className="muted">{it.platform} · sold by {it.seller} · {formatPrice(it.price)}</div>
              <div className="key-row">
                <code className={`game-key ${revealed[i] ? '' : 'hidden'}`}>{revealed[i] ? it.key : '•••••-•••••-•••••'}</code>
                <button className="btn btn-ghost small" onClick={() => setRevealed({ ...revealed, [i]: !revealed[i] })}>{revealed[i] ? 'Hide' : 'Reveal key'}</button>
                {revealed[i] && <button className="btn btn-ghost small" onClick={() => copy(i, it.key)}>{copied === i ? 'Copied ✓' : 'Copy'}</button>}
              </div>
            </div>
          </div>
        ))}
      </div>
      <div className="summary-row total"><span>Total paid</span><span>{formatPrice(order.total, order.currency)}</span></div>
      <Link to="/orders" className="link">← All orders</Link>
    </div>
  )
}
