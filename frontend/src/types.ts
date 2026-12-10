export interface ProductCard {
  id: number
  slug: string
  title: string
  platform: string
  region: string
  category: string
  coverUrl: string
  /** Official store artwork, or null when only the typographic cover exists */
  imageUrl: string | null
  rating: number | null
  price: number | null
  originalPrice: number | null
  discountPercent: number | null
  offerCount: number
  soldOut: boolean
}

export interface ProductPage {
  product: {
    id: number
    slug: string
    title: string
    platform: string
    region: string
    category: string
    genre: string | null
    description: string
    coverUrl: string
    imageUrl: string | null
    releaseYear: number | null
    rating: number | null
  }
  offers: Offer[]
  similar: ProductCard[]
}

export interface Offer {
  id: number
  price: number
  originalPrice: number | null
  currency: string
  stock: number
  seller: { id: number; name: string; rating: number; sales: number }
}

export interface HomeBlock {
  id: number
  type: 'banner' | 'bestsellers' | 'deals' | 'new_releases' | 'platform_picks' | 'search_tips'
  title: string
  endpoint: string
}

export interface BannerSlide {
  id: number
  headline: string
  subline: string
  ctaLabel: string
  imageUrl: string
  artUrl: string | null
  href: string
  fromPrice: number | null
}

export interface SearchTip {
  query: string
  finds: string
  slug: string
}

export interface User {
  id: number
  email: string
  displayName: string
}

export interface QuoteLine {
  offerId: number
  productId: number
  title: string
  slug: string
  coverUrl: string
  /** Official store artwork, or null when only the typographic cover exists */
  imageUrl: string | null
  platform: string
  region: string
  sellerName: string
  quantity: number
  unitPrice: number
  lineTotal: number
  stock: number
  inStock: boolean
  missing?: boolean
}

export interface Quote {
  lines: QuoteLine[]
  total: number
  currency: string
  available: boolean
}

export interface Facets {
  platform: { value: string; count: number }[]
  region: { value: string; count: number }[]
  category: { value: string; count: number }[]
  price: { min: number; max: number }
}

export interface ProductList {
  items: ProductCard[]
  page: number
  perPage: number
  total: number
  totalPages: number
  query: string
  /** Set when the query had no exact match and the results are the closest titles */
  didYouMean: string | null
}
