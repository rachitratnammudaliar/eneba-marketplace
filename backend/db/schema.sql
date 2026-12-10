-- Eneba-style marketplace schema (PostgreSQL)
-- Run order: schema.sql, then seed.php (generates products, sellers, offers and encrypted keys)

CREATE EXTENSION IF NOT EXISTS pg_trgm;   -- typo-tolerant search (trigram similarity)
CREATE EXTENSION IF NOT EXISTS citext;    -- case-insensitive e-mail

-- ---------- Accounts ----------
CREATE TABLE IF NOT EXISTS users (
    id            BIGSERIAL PRIMARY KEY,
    email         CITEXT      NOT NULL UNIQUE,
    display_name  TEXT        NOT NULL,
    password_hash TEXT        NOT NULL,              -- Argon2id
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Server-side sessions: the cookie holds a random token, the DB stores only its SHA-256 hash
CREATE TABLE IF NOT EXISTS sessions (
    token_hash  TEXT        PRIMARY KEY,
    user_id     BIGINT      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    csrf_token  TEXT        NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at  TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions(user_id);

-- Login throttling (brute-force protection), per IP and per e-mail
CREATE TABLE IF NOT EXISTS login_attempts (
    id          BIGSERIAL PRIMARY KEY,
    ip          INET        NOT NULL,
    email       CITEXT      NOT NULL,
    succeeded   BOOLEAN     NOT NULL,
    attempted_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS login_attempts_ip_idx    ON login_attempts(ip, attempted_at);
CREATE INDEX IF NOT EXISTS login_attempts_email_idx ON login_attempts(email, attempted_at);

-- ---------- Catalog ----------
CREATE TABLE IF NOT EXISTS products (
    id            BIGSERIAL PRIMARY KEY,
    slug          TEXT        NOT NULL UNIQUE,
    title         TEXT        NOT NULL,
    keywords      TEXT        NOT NULL DEFAULT '',   -- abbreviations and alt names: "gta", "rdr2", "cod"
    platform      TEXT        NOT NULL,   -- Steam, Xbox, PlayStation, Nintendo, EA App, Ubisoft Connect
    region        TEXT        NOT NULL,   -- GLOBAL, EUROPE, NORTH AMERICA ...
    category      TEXT        NOT NULL,   -- Game, Gift card, Subscription, DLC
    genre         TEXT,
    description   TEXT        NOT NULL,
    cover_url     TEXT        NOT NULL,   -- "gradient:<hue>": typographic cover, always available
    image_url     TEXT,                   -- official store artwork when the publisher's store has it
    release_year  INT,
    rating        NUMERIC(2,1),
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS products_title_trgm ON products USING gin (title gin_trgm_ops);
CREATE INDEX IF NOT EXISTS products_keywords_trgm ON products USING gin (keywords gin_trgm_ops);
CREATE INDEX IF NOT EXISTS products_platform_idx ON products(platform);
CREATE INDEX IF NOT EXISTS products_region_idx ON products(region);

CREATE TABLE IF NOT EXISTS sellers (
    id           BIGSERIAL PRIMARY KEY,
    name         TEXT        NOT NULL UNIQUE,
    rating       NUMERIC(3,1) NOT NULL,      -- % positive feedback, e.g. 99.2
    sales_count  INT         NOT NULL DEFAULT 0,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- One seller's listing of one product
CREATE TABLE IF NOT EXISTS offers (
    id                   BIGSERIAL PRIMARY KEY,
    product_id           BIGINT  NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    seller_id            BIGINT  NOT NULL REFERENCES sellers(id)  ON DELETE CASCADE,
    price_cents          INT     NOT NULL CHECK (price_cents > 0),
    original_price_cents INT     CHECK (original_price_cents IS NULL OR original_price_cents >= price_cents),
    currency             CHAR(3) NOT NULL DEFAULT 'EUR',
    UNIQUE (product_id, seller_id)
);
CREATE INDEX IF NOT EXISTS offers_product_idx ON offers(product_id, price_cents);

-- Digital keys, encrypted at rest (libsodium secretbox). Sold exactly once.
CREATE TABLE IF NOT EXISTS game_keys (
    id             BIGSERIAL PRIMARY KEY,
    offer_id       BIGINT      NOT NULL REFERENCES offers(id) ON DELETE CASCADE,
    key_ciphertext TEXT        NOT NULL,   -- base64
    key_nonce      TEXT        NOT NULL,   -- base64
    sold_at        TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS game_keys_available_idx ON game_keys(offer_id) WHERE sold_at IS NULL;

-- ---------- Homepage blocks (each block is served by its own endpoint) ----------
CREATE TABLE IF NOT EXISTS home_blocks (
    id         SERIAL PRIMARY KEY,
    block_type TEXT    NOT NULL,   -- banner | bestsellers | deals | new_releases | platform_picks
    title      TEXT    NOT NULL,
    position   INT     NOT NULL,
    enabled    BOOLEAN NOT NULL DEFAULT true,
    config     JSONB   NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS banners (
    id          SERIAL PRIMARY KEY,
    headline    TEXT    NOT NULL,
    subline     TEXT    NOT NULL,
    cta_label   TEXT    NOT NULL,
    product_id  BIGINT  REFERENCES products(id) ON DELETE SET NULL,
    link_url    TEXT,                                  -- store view to open when the banner is not about one product
    image_url   TEXT    NOT NULL,
    position    INT     NOT NULL,
    active      BOOLEAN NOT NULL DEFAULT true
);

-- ---------- Orders ----------
CREATE TABLE IF NOT EXISTS orders (
    id               BIGSERIAL PRIMARY KEY,
    public_id        UUID        NOT NULL UNIQUE,         -- never expose sequential IDs
    user_id          BIGINT      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    idempotency_key  TEXT        NOT NULL,
    total_cents      INT         NOT NULL,
    currency         CHAR(3)     NOT NULL DEFAULT 'EUR',
    status           TEXT        NOT NULL CHECK (status IN ('paid','failed')),
    payment_ref      TEXT,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (user_id, idempotency_key)                      -- a retried checkout can't charge twice
);
CREATE INDEX IF NOT EXISTS orders_user_idx ON orders(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS order_items (
    id            BIGSERIAL PRIMARY KEY,
    order_id      BIGINT  NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    offer_id      BIGINT  NOT NULL REFERENCES offers(id),
    product_id    BIGINT  NOT NULL REFERENCES products(id),
    product_title TEXT    NOT NULL,                        -- snapshot at purchase time
    seller_name   TEXT    NOT NULL,
    price_cents   INT     NOT NULL,                        -- price charged, computed by the server
    game_key_id   BIGINT  NOT NULL UNIQUE REFERENCES game_keys(id)
);
CREATE INDEX IF NOT EXISTS order_items_product_idx ON order_items(product_id);

-- ---------- Rate limiting (per IP, fixed window) ----------
CREATE TABLE IF NOT EXISTS rate_limits (
    key        TEXT        PRIMARY KEY,
    hits       INT         NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL
);

-- ---------- Migrations for databases created before a column existed ----------
ALTER TABLE products ADD COLUMN IF NOT EXISTS image_url TEXT;

-- ---------- Read models ----------
-- Dropped and recreated on every start, because "SELECT p.*" picks up new product columns.
DROP VIEW IF EXISTS product_cards;
DROP VIEW IF EXISTS offer_stock;
-- Stock per offer = unsold keys. Everything that shows a price reads from these views,
-- so a sold-out seller can never set the "From" price, the discount or the offer count.
CREATE VIEW offer_stock AS
SELECT o.*,
       (SELECT count(*) FROM game_keys k WHERE k.offer_id = o.id AND k.sold_at IS NULL)::int AS stock
  FROM offers o;

CREATE VIEW product_cards AS
SELECT p.*,
       best.price_cents          AS min_price,        -- cheapest offer that is in stock
       best.original_price_cents AS original_price,   -- list price of that same offer
       coalesce(agg.in_stock_offers, 0) AS offer_count,
       agg.any_min_price,                             -- shown only when everything is sold out
       best.price_cents IS NULL  AS sold_out,
       coalesce(agg.seller_sales, 0)  AS seller_sales,
       coalesce(sales.orders_sold, 0) AS orders_sold
  FROM products p
  LEFT JOIN LATERAL (
        SELECT os.price_cents, os.original_price_cents
          FROM offer_stock os
         WHERE os.product_id = p.id AND os.stock > 0
         ORDER BY os.price_cents
         LIMIT 1) best ON true
  LEFT JOIN LATERAL (
        SELECT count(*) FILTER (WHERE os.stock > 0) AS in_stock_offers,
               min(os.price_cents)                  AS any_min_price,
               sum(se.sales_count)                  AS seller_sales
          FROM offer_stock os JOIN sellers se ON se.id = os.seller_id
         WHERE os.product_id = p.id) agg ON true
  LEFT JOIN LATERAL (
        SELECT count(*) AS orders_sold FROM order_items oi WHERE oi.product_id = p.id) sales ON true;
