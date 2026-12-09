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
    cover_url     TEXT        NOT NULL,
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
