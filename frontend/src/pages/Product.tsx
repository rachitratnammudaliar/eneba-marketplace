import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ApiError, api, formatPrice } from '../api'
import { Cover, ErrorBox, NotFound, PlatformBadge, ProductCard, Spinner, regionLabel } from '../components'
import { BoltIcon, CheckIcon, GlobeIcon, ShieldIcon, StarIcon } from '../icons'
import { useCart, useToast } from '../state'
import type { ProductPage } from '../types'

export default function Product() {
  const { slug = '' } = useParams()
  const [showSoldOut, setShowSoldOut] = useState(false)
  const [data, setData] = useState<ProductPage | null>(null)
  const [error, setError] = useState<ApiError | null>(null)
  const { add, items } = useCart()
  const { show } = useToast()
  const navigate = useNavigate()

  useEffect(() => {
    setData(null)
    setError(null)
    setShowSoldOut(false)
    api.get<ProductPage>(`/api/products/${encodeURIComponent(slug)}`).then(setData).catch((e) => setError(e))
    window.scrollTo(0, 0)
  }, [slug])

  if (error?.status === 404) return <NotFound title="This game isn’t in the store" text="It may have been removed, or the link has a typo. Search for it or browse everything we have." />
  if (error) return <div className="container"><ErrorBox message={error.message} /></div>
  if (!data) return <div className="container center"><Spinner /></div>

  const { product: p, offers, similar } = data
  const inStock = offers.filter((o) => o.stock > 0)
  const best = inStock[0]
  const soldOutOffers = offers.filter((o) => o.stock === 0)
  // Sold-out sellers sit behind a toggle when someone still has stock, so the table leads with what you can buy
  const visibleOffers = inStock.length > 0 && !showSoldOut ? inStock : offers
  const inCart = (offerId: number) => items.find((i) => i.offerId === offerId)?.quantity ?? 0

  const addToCart = (offerId: number, sellerName: string, then: 'stay' | 'cart') => {
    add(offerId)
    if (then === 'cart') {
      navigate('/cart')
      return
    }
    show({ message: `${p.title} from ${sellerName} added to your cart`, link: { label: 'View cart', to: '/cart' } })
  }

  const buyBox = best && (
    <>
      <div className="buy-label">Best price, from <b>{best.seller.name}</b></div>
      <div className="buy-price">{formatPrice(best.price)}</div>
      {best.originalPrice && (
        <div className="buy-was">
          <s className="old-price">{formatPrice(best.originalPrice)}</s>
          <span className="discount">−{Math.round((1 - best.price / best.originalPrice) * 100)}%</span>
        </div>
      )}
    </>
  )

  return (
    <div className="container product">
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link to="/">Home</Link><span aria-hidden="true">/</span>
        <Link to={`/store?platform=${encodeURIComponent(p.platform)}`}>{p.platform}</Link><span aria-hidden="true">/</span>
        <span aria-current="page">{p.title}</span>
      </nav>

      <div className="product-top">
        <Cover coverUrl={p.coverUrl} imageUrl={p.imageUrl} title={p.title} platform={p.platform} category={p.category} size="lg" showTitle />
        <div className="product-info">
          <h1>{p.title}</h1>
          <PlatformBadge platform={p.platform} region={p.region} />
          <dl className="facts">
            <div><dt>Type</dt><dd>{p.category}</dd></div>
            {p.genre && <div><dt>Genre</dt><dd>{p.genre}</dd></div>}
            {p.releaseYear && <div><dt>Released</dt><dd>{p.releaseYear}</dd></div>}
            {p.rating && <div><dt>Rating <span className="demo-tag">demo</span></dt><dd className="rating-value"><StarIcon size={15} />{p.rating.toFixed(1)} of 5</dd></div>}
          </dl>
          <p className="desc">{p.description}</p>
          <div className="region-note">
            <GlobeIcon size={18} />
            <p>{p.region === 'GLOBAL'
              ? 'Global key: activates on a ' + p.platform + ' account in any country.'
              : `${regionLabel(p.region)} key: activates only on ${p.platform} accounts registered in ${regionLabel(p.region)}.`}</p>
          </div>
        </div>

        <div className="buy-box">
          {best ? (
            <>
              {buyBox}
              <button type="button" className="btn btn-primary btn-lg full" onClick={() => addToCart(best.id, best.seller.name, 'cart')}>Buy now</button>
              <button type="button" className="btn btn-ghost full" onClick={() => addToCart(best.id, best.seller.name, 'stay')}>
                {inCart(best.id) ? `In cart (${inCart(best.id)}), add one more` : 'Add to cart'}
              </button>
              <ul className="assurances">
                <li><BoltIcon size={16} />Key delivered the moment you pay</li>
                <li><ShieldIcon size={16} />Stored encrypted until it’s yours</li>
                <li><CheckIcon size={16} />{inStock.length} {inStock.length === 1 ? 'seller has' : 'sellers have'} it in stock</li>
              </ul>
            </>
          ) : (
            <div className="sold-out-box">
              <b>Sold out at every seller</b>
              <p className="muted">Keys run out when sellers sell their stock.</p>
              <div className="sold-out-actions">
                {similar.length > 0 && <a className="btn btn-primary full" href="#similar-heading">See similar games</a>}
                <Link className="btn btn-ghost full" to={`/store?platform=${encodeURIComponent(p.platform)}`}>Browse {p.platform}</Link>
              </div>
            </div>
          )}
        </div>
      </div>

      <section className="offers" aria-labelledby="offers-heading">
        <div className="offers-head">
          <h2 id="offers-heading">{inStock.length > 0
            ? <>Compare {inStock.length} {inStock.length === 1 ? 'seller' : 'sellers'}</>
            : <>{offers.length} {offers.length === 1 ? 'seller' : 'sellers'}, all sold out</>}</h2>
          <p className="muted small">Sellers, ratings and sales counts are demo data.</p>
        </div>
        <table className="offer-table">
          <thead>
            <tr><th scope="col">Seller</th><th scope="col">Feedback</th><th scope="col">In stock</th><th scope="col">Price</th><th scope="col"><span className="visually-hidden">Action</span></th></tr>
          </thead>
          <tbody>
            {visibleOffers.map((o) => {
              const isBest = best?.id === o.id
              const soldOut = o.stock === 0
              return (
                <tr key={o.id} className={soldOut ? 'sold-out' : isBest ? 'best' : ''}>
                  <th scope="row" className="seller">
                    <span className="seller-avatar" aria-hidden="true">{o.seller.name[0]}</span>
                    <span>
                      <span className="seller-name">{o.seller.name}{isBest && <span className="tag">Best price</span>}</span>
                      <small>{o.seller.sales.toLocaleString('en')} sales</small>
                    </span>
                  </th>
                  <td className="rating">{o.seller.rating.toFixed(1)}% positive</td>
                  <td className="stock">{soldOut ? 'Sold out' : `${o.stock} ${o.stock === 1 ? 'key' : 'keys'}`}</td>
                  <td className="offer-price">
                    <span className="num">{formatPrice(o.price)}</span>
                    {!soldOut && o.originalPrice && <s className="old-price">{formatPrice(o.originalPrice)}</s>}
                  </td>
                  <td className="offer-action">
                    {soldOut ? <span className="sold-out-text">Sold out</span> : (
                      <button
                        type="button"
                        className={`btn small ${isBest ? 'btn-primary' : 'btn-ghost'}`}
                        onClick={() => addToCart(o.id, o.seller.name, 'stay')}
                        aria-label={`Add ${p.title} from ${o.seller.name} to cart`}
                      >
                        {inCart(o.id) ? `In cart (${inCart(o.id)})` : 'Add to cart'}
                      </button>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {inStock.length > 0 && soldOutOffers.length > 0 && (
          <button type="button" className="text-link offers-more" aria-expanded={showSoldOut} onClick={() => setShowSoldOut((v) => !v)}>
            {showSoldOut ? 'Hide sold-out sellers' : `Show ${soldOutOffers.length} sold-out ${soldOutOffers.length === 1 ? 'seller' : 'sellers'}`}
          </button>
        )}
      </section>

      {similar.length > 0 && (
        <section className="row-block" aria-labelledby="similar-heading">
          <div className="row-head"><h2 id="similar-heading">You may also like</h2></div>
          <div className="row">{similar.map((s) => <ProductCard key={s.id} p={s} />)}</div>
        </section>
      )}

      {best && (
        <div className="mobile-buy-bar">
          <div>
            <div className="mobile-buy-price">{formatPrice(best.price)}</div>
            <div className="muted small">from {best.seller.name}</div>
          </div>
          <button type="button" className="btn btn-primary" onClick={() => addToCart(best.id, best.seller.name, 'cart')}>Buy now</button>
        </div>
      )}
    </div>
  )
}
