# Keynova

A marketplace for digital game keys, built in Eneba's style for the Eneba Software Engineer Intern assignment.

**Live site:** https://keynova-one.vercel.app
**API:** https://keynova-api-e0pp.onrender.com/api/health

Keynova is a demo. Sellers, ratings and prices are made-up data, payments use test card numbers only, and the game keys are fake. It is not affiliated with Eneba.

## What you can do

- Browse a homepage built from blocks. Each block (banner, bestsellers, search tips, deals, new releases, platform picks) loads from its own API endpoint, and the order of the blocks comes from the database.
- Search with typos and short names: `witchr` finds The Witcher 3, `gta` finds Grand Theft Auto V, `bg3` finds Baldur's Gate 3.
- Filter the store by platform, region, type and price, and sort it. Filters live in the URL, so a filtered page can be shared.
- Compare several sellers on one product page: best in-stock price first, stock per seller, sold-out sellers collapsed.
- Sign up, add keys to the cart, pay with a test card and get the key straight away on the order page, with activation steps for its platform.

Test cards: `4242 4242 4242 4242` pays, `4000 0000 0000 0002` is declined. Any future expiry and any CVC.

## How it is built

```mermaid
flowchart LR
  B[Browser] -->|HTTPS| V[Vercel<br>React + TypeScript SPA]
  V -->|"/api/* rewrite<br>(same origin)"| R[Render, Frankfurt<br>PHP 8.3 + Apache in Docker]
  R -->|TLS| N[(Neon PostgreSQL<br>Frankfurt)]
  R -. "master key from env,<br>never in the database" .-> K[[libsodium<br>key encryption]]
```

| Part | Stack | Where |
|---|---|---|
| Frontend | React 19, TypeScript, Vite, React Router | `frontend/`, hosted on Vercel |
| Backend | PHP 8.3, plain front controller and PDO, no framework | `backend/`, Docker image on Render |
| Database | PostgreSQL with `pg_trgm` (fuzzy search) and `citext` | Neon |

Vercel forwards `/api/*` to Render, so the browser only ever talks to one origin. That keeps the session cookie first-party and lets the CORS list stay strict.

### Backend layout

```
backend/
  public/index.php   front controller: security headers, rate limits, a small regex router
  src/Http.php       JSON in/out, body size limit, CORS, client IP
  src/Auth.php       sign-up, sign-in, sessions, CSRF, login throttling
  src/Catalog.php    store list, facets, product page, typo-tolerant search
  src/Home.php       homepage layout and one endpoint per block
  src/Checkout.php   cart quote, checkout, orders, simulated payment
  src/KeyVault.php   encrypts and decrypts game keys (libsodium secretbox)
  src/RateLimit.php  fixed-window limits per IP, stored in PostgreSQL
  db/schema.sql      tables, indexes and the two read-model views
  db/seed.php        demo data: 40 products, 8 sellers, ~137 offers, ~870 encrypted keys
  tests/api_test.php end-to-end API tests
```

Prices shown anywhere come from two SQL views, `offer_stock` and `product_cards`. A seller with no keys left can never set the "from" price, the discount or the seller count.

### Search

Search runs in PostgreSQL. A product matches if its title or alias keywords (`gta`, `cod`, `bg3`…) contain the query, or if `pg_trgm` similarity is high enough to catch a typo. Ranking, highest first: the title starts with the query, a word in the title starts with it, an alias matches, the title contains it, then the fuzzy score. When nothing contains the query and the best result came from fuzzy matching, the API returns `didYouMean`, and the site says which title it matched.

### API

| Method | Path | What it does |
|---|---|---|
| GET | `/api/health` | Health check |
| GET | `/api/home/layout` | Homepage block order, each with its endpoint |
| GET | `/api/home/banner`, `/bestsellers`, `/deals`, `/new-releases`, `/platform-picks`, `/search-tips` | One endpoint per homepage block |
| GET | `/api/products` | Store list: `q`, `platform`, `region`, `category`, `minPrice`, `maxPrice`, `sort`, `page` |
| GET | `/api/facets` | Filter counts for the current search and filters |
| GET | `/api/search?q=` | Quick results for the search box, typo tolerant |
| GET | `/api/products/{slug}` | Product, all seller offers with stock, similar products |
| POST | `/api/auth/register`, `/login`, `/logout` | Accounts |
| GET | `/api/auth/me` | Current user and CSRF token |
| POST | `/api/cart/quote` | Server-side prices for a cart |
| POST | `/api/checkout` | Pay and receive keys (needs sign-in, CSRF token, `Idempotency-Key`) |
| GET | `/api/orders`, `/api/orders/{id}` | Order history and one order with its keys |

## Security

The short version: keys are encrypted at rest, the server sets every price, checkout cannot charge twice, nobody can open another person's order, and every state-changing request is checked for CSRF. [SECURITY.md](SECURITY.md) lists each measure with the file where it lives.

## Run it locally

You need PHP 8.3 with `pdo_pgsql` and `sodium`, PostgreSQL 15 or newer, and Node 22.

```bash
# 1. Database
createdb keynova

# 2. Backend
cd backend
cp .env.example .env    # set DATABASE_URL and KEY_ENCRYPTION_KEY
php -r 'echo base64_encode(random_bytes(32)), PHP_EOL;'   # a value for KEY_ENCRYPTION_KEY
php db/seed.php --fresh
php -S 127.0.0.1:8080 -t public

# 3. Frontend (new terminal)
cd frontend
npm install
npm run dev             # http://localhost:5173, /api is proxied to :8080
```

## Tests

`backend/tests/api_test.php` runs 24 end-to-end checks against a running API with a freshly seeded database. Among them: typo search, SQL injection treated as text, client-sent prices ignored, checkout without sign-in, without CSRF token or from a foreign origin rejected, a declined card, a repeated `Idempotency-Key` returning the same order, another user getting 404 on someone else's order, stock dropping by exactly one key, and login lock-out after repeated wrong passwords.

```bash
cd backend && php db/seed.php --fresh && php tests/api_test.php
```

GitHub Actions runs these tests against a PostgreSQL service on every push, then type-checks and builds the frontend and runs `npm audit`. A second workflow pings the API every 10 minutes so Render's free plan doesn't put it to sleep.

## Lighthouse

Measured on the live site, 10 December 2026:

| Page | Mobile (perf / a11y / best practices / SEO) | Desktop |
|---|---|---|
| Home | 99 / 100 / 100 / 100 | 100 / 100 / 100 / 100 |
| Store | 99 / 100 / 100 / 100 | 100 / 100 / 100 / 100 |
| Product | 99 / 100 / 100 / 100 | 100 / 100 / 100 / 100 |

## Deployment

- **Render** builds `backend/Dockerfile` from `render.yaml`. On every start the container applies `schema.sql` and runs `seed.php`. The seed fills an empty database once, and after that only syncs artwork and homepage blocks. Render generates `KEY_ENCRYPTION_KEY` itself, so the master key exists only in Render's environment.
- **Vercel** builds `frontend/` and rewrites `/api/*` to Render. `frontend/vercel.json` also sets the security headers, including a strict Content Security Policy.
- **Neon** holds the database in Frankfurt, next to the Render service.

## Credits

- Game artwork belongs to its publishers. It comes from the Steam store's CDN to identify each game, is resized to AVIF/WebP by Vercel's image optimizer, and is not stored in this repository. Games without Steam artwork, gift cards and subscriptions use typographic covers.
- Fonts: Figtree and Bricolage Grotesque (SIL Open Font License), self-hosted.
- Visual style follows eneba.com for the assignment. No Eneba logo or assets are used.

## How AI was used

I built this with Claude (Anthropic) as a coding assistant. I set the scope, the Eneba look, the security requirements and the design direction, and I reviewed and tested what was produced. The full conversation is shared with the submission.

Rachit Ratnam Mudaliar
