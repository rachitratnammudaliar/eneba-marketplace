# Security

Keynova sells things that are worth money the moment they are seen: game keys. Most of the design follows from that. This file lists each measure, where it lives in the code, and what it does not cover.

## Game keys

| Measure | Where |
|---|---|
| Keys are encrypted at rest with libsodium `crypto_secretbox` (XSalsa20-Poly1305), with a fresh random nonce per key. A copy of the database alone reveals nothing. | `backend/src/KeyVault.php` |
| The 32-byte master key comes from the `KEY_ENCRYPTION_KEY` environment variable. Render generates it, and it never touches the database or the repository. | `render.yaml`, `KeyVault.php` |
| A key is decrypted only when its owner opens their own order. Catalog, cart and order-list responses never contain keys. | `Checkout::order()` |
| Each key is reserved with `SELECT … FOR UPDATE SKIP LOCKED` inside the checkout transaction, so two buyers can never get the same key. | `Checkout::checkout()` |

## Money

| Measure | Where |
|---|---|
| The server sets every price. The client sends only offer IDs and quantities; anything else in the cart is ignored. | `Checkout::price()` |
| Checkout needs an `Idempotency-Key` header, and `UNIQUE (user_id, idempotency_key)` backs it up. A double click or a retried request returns the first order instead of charging again. | `Checkout::checkout()`, `schema.sql` |
| Quantities are capped (1–5 per line, at most 10 lines), and stock is checked again inside the transaction. | `Checkout::parseItems()` |
| Payments are simulated in test mode. Only published test card numbers are accepted (after a Luhn check), and card data is never stored or logged. | `Checkout::validateCard()` |

## Accounts and sessions

| Measure | Where |
|---|---|
| Passwords are hashed with Argon2id. Rule: 8–128 characters. | `Auth::register()` |
| The session token is 32 random bytes in an `HttpOnly`, `Secure`, `SameSite=Lax` cookie. The database stores only its SHA-256 hash, so a database leak does not give working sessions. | `Auth::startSession()` |
| Sessions expire after 7 days. The session is rotated on login, and logout deletes it on the server. | `Auth.php` |
| Login is throttled: 5 failed attempts per e-mail and 20 per IP within 15 minutes. A wrong e-mail and a wrong password get the same message, and an unknown e-mail still runs a dummy Argon2 check, so timing doesn't reveal which accounts exist. | `Auth::login()`, `Auth::throttle()` |

## Requests

| Measure | Where |
|---|---|
| CSRF: every state-changing request after sign-in needs a synchronizer token in `X-CSRF-Token` (compared with `hash_equals`), and the `Origin` header must be on the allow-list. | `Auth::requireCsrf()` |
| Access control: orders are looked up by a random UUID and the owner's user ID together. Someone else's order gets the same 404 as one that doesn't exist (no IDOR, no enumeration). | `Checkout::order()` |
| SQL injection: every query uses PDO prepared statements with native prepares (`ATTR_EMULATE_PREPARES = false`). Sort fields come from a fixed allow-list. | `Db.php`, `Catalog.php` |
| Rate limits per IP, stored in PostgreSQL: 300 requests a minute overall, 60 searches a minute, 10 sign-ups an hour, 30 logins and 20 checkouts per 10 minutes. | `public/index.php`, `RateLimit.php` |
| Request bodies are limited to 32 KB and must be JSON objects. | `Http::body()` |
| CORS only allows the origins in `FRONTEND_ORIGIN`, with credentials. In production the browser talks to one origin anyway, because Vercel proxies `/api`. | `Http.php`, `vercel.json` |
| API errors never show stack traces; unexpected errors are logged on the server and return a generic message. | `bootstrap.php` |

## Browser

| Measure | Where |
|---|---|
| Site CSP: `default-src 'self'`, no inline scripts, images only from the site itself (store artwork is fetched and resized by Vercel's image optimizer, which only accepts Steam's artwork path), `frame-ancestors 'none'`. | `frontend/vercel.json` |
| API CSP `default-src 'none'`, plus `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, HSTS, `Referrer-Policy` and `Permissions-Policy`. | `Http::securityHeaders()`, `vercel.json` |
| React escapes all output. There is no `dangerouslySetInnerHTML` anywhere. | `frontend/src` |
| After login, a redirect target must be a local path (`/…`, never `//…` or `/\…`), so it can't be used as an open redirect. | `pages/Auth.tsx` |
| The cart in `localStorage` holds only offer IDs and quantities. Prices are always fetched from the server. | `state.tsx` |

## Tested

`backend/tests/api_test.php` checks the measures above that can be exercised over HTTP: CSRF, foreign origin, missing idempotency key, replayed idempotency key, IDOR, client-sent prices, SQL injection in search, quantity limits, declined card and login lock-out. GitHub Actions runs it on every push.

## Known limits

- **Per-IP rate limits can be dodged by calling Render directly.** The API reads the client IP from the first `X-Forwarded-For` entry, which is right for traffic through Vercel but can be forged by someone calling the Render URL directly. Per-e-mail login throttling, sign-in for checkout, and the CSRF and Origin checks don't depend on the IP. A production version would accept traffic only from the proxy, or put the API behind a WAF.
- **No e-mail verification or password reset.** They need an e-mail provider, which is out of scope for the demo.
- **Payments are simulated.** A real version would use a payment provider's hosted fields, so card data never reaches this server.
- **Free hosting.** Render's free plan sleeps when idle; a scheduled ping keeps it awake.

## Reporting

This is an assignment project. If you notice a problem, please open an issue or e-mail ratnamrachit@gmail.com.
