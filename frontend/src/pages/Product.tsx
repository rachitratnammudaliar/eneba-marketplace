import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api, formatPrice } from '../api'
import { Cover, ErrorBox, PlatformBadge, ProductCard, Spinner } from '../components'
import { useCart } from '../state'
import type { ProductPage } from '../types'

export default function Product() {
  const { slug = '' } = useParams()
  const [data, setData] = useState<ProductPage | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [added, setAdded] = useState<number | null>(null)
  const { add } = useCart()
  const navigate = useNavigate()

  useEffect(() => {
    setData(null)
    setError(null)
    api.get<ProductPage>(`/api/products/${encodeURIComponent(slug)}`).then(setData).catch((e) => setError(e.message))
    window.scrollTo(0, 0)
  }, [slug])

  if (error) return <div className="container"><ErrorBox message={error} /></div>
  if (!data) return <div className="container center"><Spinner /></div>

  const { product: p, offers, similar } = data
  const best = offers.find((o) => o.stock > 0)

  const buy = (offerId: number, goToCart: boolean) => {
    add(offerId)
    setAdded(offerId)
    if (goToCart) navigate('/cart')
  }

  return (
    <div className="container product">
      <nav className="crumbs"><Link to="/">Home</Link> / <Link to={`/store?platform=${encodeURIComponent(p.platform)}`}>{p.platform}</Link> / <span>{p.title}</span></nav>

      <div className="product-top">
        <Cover coverUrl={p.coverUrl} title={p.title} platform={p.platform} size="lg" />
        <div className="product-info">
          <h1>{p.title}</h1>
          <PlatformBadge platform={p.platform} region={p.region} />
          <ul className="facts">
            <li><span>Type</span>{p.category}</li>
            {p.genre && <li><span>Genre</span>{p.genre}</li>}
            {p.releaseYear && <li><span>Released</span>{p.releaseYear}</li>}
            {p.rating && <li><span>Rating</span>★ {p.rating.toFixed(1)} / 5</li>}
            <li><span>Works in</span>{p.region === 'GLOBAL' ? 'All countries' : p.region}</li>
          </ul>
          <p className="desc">{p.description}</p>
        </div>

        <div className="buy-box">
          {best ? (
            <>
              <div className="muted">Best price from <b>{best.seller.name}</b></div>
              <div className="buy-price">{formatPrice(best.price)}</div>
              {best.originalPrice && <div className="old-price">{formatPrice(best.originalPrice)} <span className="discount">-{Math.round((1 - best.price / best.originalPrice) * 100)}%</span></div>}
              <button className="btn btn-primary full" onClick={() => buy(best.id, true)}>Buy now</button>
              <button className="btn btn-ghost full" onClick={() => buy(best.id, false)}>{added === best.id ? 'Added ✓' : 'Add to cart'}</button>
              <ul className="assurances">
                <li>Instant digital delivery</li>
                <li>Key encrypted until you buy it</li>
                <li>{offers.length} sellers compete on price</li>
              </ul>
            </>
          ) : (
            <div className="muted">Out of stock at every seller right now.</div>
          )}
        </div>
      </div>

      <section className="offers">
        <h2>Offers from {offers.length} sellers</h2>
        <div className="offer-table" role="table">
          <div className="offer-row head" role="row">
            <span role="columnheader">Seller</span>
            <span role="columnheader">Rating</span>
            <span role="columnheader">Stock</span>
            <span role="columnheader">Price</span>
            <span />
          </div>
          {offers.map((o, n) => (
            <div className={`offer-row ${o.stock === 0 ? 'sold-out' : ''}`} role="row" key={o.id}>
              <span role="cell" className="seller">
                <span className="seller-avatar">{o.seller.name[0]}</span>
                <span><b>{o.seller.name}</b><small>{o.seller.sales.toLocaleString('en')} sales</small></span>
                {n === 0 && o.stock > 0 && <span className="tag">Best price</span>}
              </span>
              <span role="cell" className="rating">{o.seller.rating.toFixed(1)}% positive</span>
              <span role="cell">{o.stock > 0 ? `${o.stock} keys` : 'Sold out'}</span>
              <span role="cell" className="offer-price">
                {formatPrice(o.price)}
                {o.originalPrice && <small className="old-price">{formatPrice(o.originalPrice)}</small>}
              </span>
              <span role="cell">
                <button className="btn btn-primary small" disabled={o.stock === 0} onClick={() => buy(o.id, false)}>
                  {added === o.id ? 'Added ✓' : 'Add to cart'}
                </button>
              </span>
            </div>
          ))}
        </div>
      </section>

      {similar.length > 0 && (
        <section className="row-block">
          <div className="row-head"><h2>You may also like</h2></div>
          <div className="row">{similar.map((s) => <ProductCard key={s.id} p={s} />)}</div>
        </section>
      )}
    </div>
  )
}
