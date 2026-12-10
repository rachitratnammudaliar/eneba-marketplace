<?php
declare(strict_types=1);

namespace App;

/**
 * Cart pricing, checkout and orders.
 *
 * Security rules:
 * - The browser sends only offer IDs and quantities. Prices are always read from the database,
 *   so a tampered cart can't change what is charged.
 * - Checkout requires sign-in + CSRF token + an Idempotency-Key header: a double-click or a retried
 *   request returns the same order instead of charging twice.
 * - Keys are reserved with SELECT … FOR UPDATE SKIP LOCKED inside one transaction, so two buyers
 *   can never receive the same key, and an order is all-or-nothing.
 * - Orders are looked up by a random UUID *and* the signed-in user's ID (no IDOR).
 * - Payment is simulated: card data is checked (Luhn) but never stored or logged.
 */
final class Checkout
{
    private const MAX_LINES = 10;
    private const MAX_QTY = 5;

    // Simulated payment provider in test mode: only published test card numbers are accepted,
    // so the demo can never receive a real card number.
    private const APPROVED_TEST_CARDS = ['4242424242424242', '5555555555554444'];
    private const DECLINED_TEST_CARDS = ['4000000000000002'];

    /** POST /api/cart/quote — prices and stock for a cart, computed by the server */
    public static function quote(): void
    {
        $items = self::parseItems(Http::body()['items'] ?? null);
        Http::json(self::price($items));
    }

    /** POST /api/checkout */
    public static function checkout(): void
    {
        $user = Auth::requireUser();
        Auth::requireCsrf();

        $idem = $_SERVER['HTTP_IDEMPOTENCY_KEY'] ?? '';
        if (!preg_match('/^[A-Za-z0-9-]{16,64}$/', $idem)) {
            throw new HttpError(400, 'Missing or invalid Idempotency-Key header');
        }

        // Same key already used by this user → return the existing order, don't charge again
        $existing = Db::one('SELECT public_id FROM orders WHERE user_id = ? AND idempotency_key = ?', [$user['id'], $idem]);
        if ($existing) {
            Http::json(['orderId' => $existing['public_id'], 'replayed' => true]);
            return;
        }

        $in = Http::body();
        $items = self::parseItems($in['items'] ?? null);
        self::validateCard($in['payment'] ?? null);

        $pdo = Db::pdo();
        $pdo->beginTransaction();
        try {
            $quote = self::price($items, true);
            if (!$quote['available']) {
                throw new HttpError(409, 'Some items are no longer in stock. Please review your cart.');
            }

            $publicId = self::uuid();
            $order = Db::one(
                "INSERT INTO orders (public_id, user_id, idempotency_key, total_cents, status, payment_ref)
                 VALUES (?, ?, ?, ?, 'paid', ?) RETURNING id",
                [$publicId, $user['id'], $idem, $quote['totalCents'], 'SIM-' . strtoupper(bin2hex(random_bytes(6)))]
            );

            foreach ($quote['lines'] as $line) {
                // Lock exactly qty unsold keys for this offer; other transactions skip them
                $keys = Db::all(
                    'SELECT id FROM game_keys WHERE offer_id = ? AND sold_at IS NULL ORDER BY id LIMIT ? FOR UPDATE SKIP LOCKED',
                    [$line['offerId'], $line['quantity']]
                );
                if (count($keys) < $line['quantity']) {
                    throw new HttpError(409, 'Some items are no longer in stock. Please review your cart.');
                }
                foreach ($keys as $k) {
                    Db::exec('UPDATE game_keys SET sold_at = now() WHERE id = ?', [$k['id']]);
                    Db::exec(
                        'INSERT INTO order_items (order_id, offer_id, product_id, product_title, seller_name, price_cents, game_key_id)
                         VALUES (?, ?, ?, ?, ?, ?, ?)',
                        [$order['id'], $line['offerId'], $line['productId'], $line['title'], $line['sellerName'], $line['unitCents'], $k['id']]
                    );
                }
            }
            $pdo->commit();
        } catch (\Throwable $e) {
            $pdo->rollBack();
            // A parallel request with the same Idempotency-Key won the race: return its order
            if ($e instanceof \PDOException && $e->getCode() === '23505') {
                $existing = Db::one('SELECT public_id FROM orders WHERE user_id = ? AND idempotency_key = ?', [$user['id'], $idem]);
                if ($existing) {
                    Http::json(['orderId' => $existing['public_id'], 'replayed' => true]);
                    return;
                }
            }
            throw $e;
        }

        Http::json(['orderId' => $publicId, 'replayed' => false], 201);
    }

    /** GET /api/orders — the signed-in user's order history */
    public static function orders(): void
    {
        $user = Auth::requireUser();
        $rows = Db::all(
            "SELECT o.public_id, o.total_cents, o.currency, o.status, o.created_at,
                    count(oi.id) AS item_count,
                    string_agg(DISTINCT oi.product_title, ', ') AS titles
               FROM orders o JOIN order_items oi ON oi.order_id = o.id
              WHERE o.user_id = ?
              GROUP BY o.id ORDER BY o.created_at DESC LIMIT 50",
            [$user['id']]
        );
        Http::json(['orders' => array_map(fn ($r) => [
            'id' => $r['public_id'],
            'total' => (int) $r['total_cents'] / 100,
            'currency' => $r['currency'],
            'status' => $r['status'],
            'createdAt' => $r['created_at'],
            'itemCount' => (int) $r['item_count'],
            'titles' => $r['titles'],
        ], $rows)]);
    }

    /** GET /api/orders/{uuid} — one order with its decrypted keys, only for its owner */
    public static function order(string $publicId): void
    {
        $user = Auth::requireUser();
        if (!preg_match('/^[0-9a-f-]{36}$/', $publicId)) {
            throw new HttpError(404, 'Order not found');
        }
        $o = Db::one('SELECT id, public_id, total_cents, currency, status, payment_ref, created_at FROM orders WHERE public_id = ? AND user_id = ?', [$publicId, $user['id']]);
        if ($o === null) {
            throw new HttpError(404, 'Order not found'); // same answer whether it doesn't exist or isn't yours
        }
        $items = Db::all(
            'SELECT oi.product_title, oi.seller_name, oi.price_cents, p.slug, p.cover_url, p.image_url, p.platform,
                    k.key_ciphertext, k.key_nonce
               FROM order_items oi
               JOIN game_keys k ON k.id = oi.game_key_id
               JOIN products p ON p.id = oi.product_id
              WHERE oi.order_id = ? ORDER BY oi.id',
            [$o['id']]
        );
        Http::json([
            'order' => [
                'id' => $o['public_id'],
                'total' => (int) $o['total_cents'] / 100,
                'currency' => $o['currency'],
                'status' => $o['status'],
                'paymentRef' => $o['payment_ref'],
                'createdAt' => $o['created_at'],
                'items' => array_map(fn ($i) => [
                    'title' => $i['product_title'],
                    'slug' => $i['slug'],
                    'coverUrl' => $i['cover_url'],
                    'imageUrl' => $i['image_url'],
                    'platform' => $i['platform'],
                    'seller' => $i['seller_name'],
                    'price' => (int) $i['price_cents'] / 100,
                    'key' => KeyVault::decrypt($i['key_ciphertext'], $i['key_nonce']),
                ], $items),
            ],
        ]);
    }

    // ---------- helpers ----------

    /** @return list<array{offerId:int,quantity:int}> */
    private static function parseItems(mixed $raw): array
    {
        if (!is_array($raw) || $raw === [] || count($raw) > self::MAX_LINES) {
            throw new HttpError(422, 'Cart must have 1–' . self::MAX_LINES . ' items');
        }
        $merged = [];
        foreach ($raw as $it) {
            $offerId = filter_var($it['offerId'] ?? null, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
            $qty = filter_var($it['quantity'] ?? null, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1, 'max_range' => self::MAX_QTY]]);
            if ($offerId === false || $qty === false) {
                throw new HttpError(422, 'Each item needs a valid offerId and a quantity of 1–' . self::MAX_QTY);
            }
            $merged[$offerId] = min(self::MAX_QTY, ($merged[$offerId] ?? 0) + $qty);
        }
        return array_map(fn ($id, $q) => ['offerId' => $id, 'quantity' => $q], array_keys($merged), $merged);
    }

    /** Prices every line from the database. */
    private static function price(array $items, bool $forUpdate = false): array
    {
        $ids = array_column($items, 'offerId');
        $ph = implode(',', array_fill(0, count($ids), '?'));
        $rows = Db::all(
            "SELECT o.id, o.price_cents, o.original_price_cents, p.id AS product_id, p.title, p.slug, p.cover_url, p.image_url, p.platform, p.region,
                    s.name AS seller_name,
                    (SELECT count(*) FROM game_keys k WHERE k.offer_id = o.id AND k.sold_at IS NULL) AS stock
               FROM offers o JOIN products p ON p.id = o.product_id JOIN sellers s ON s.id = o.seller_id
              WHERE o.id IN ($ph)",
            $ids
        );
        $byId = array_column($rows, null, 'id');

        $lines = [];
        $total = 0;
        $available = true;
        foreach ($items as $it) {
            $r = $byId[$it['offerId']] ?? null;
            if ($r === null) {
                $available = false;
                $lines[] = ['offerId' => $it['offerId'], 'quantity' => $it['quantity'], 'missing' => true];
                continue;
            }
            $inStock = (int) $r['stock'] >= $it['quantity'];
            $available = $available && $inStock;
            $lineCents = (int) $r['price_cents'] * $it['quantity'];
            $total += $lineCents;
            $lines[] = [
                'offerId' => (int) $r['id'],
                'productId' => (int) $r['product_id'],
                'title' => $r['title'],
                'slug' => $r['slug'],
                'coverUrl' => $r['cover_url'],
                'imageUrl' => $r['image_url'],
                'platform' => $r['platform'],
                'region' => $r['region'],
                'sellerName' => $r['seller_name'],
                'quantity' => $it['quantity'],
                'unitCents' => (int) $r['price_cents'],
                'unitPrice' => (int) $r['price_cents'] / 100,
                'lineTotal' => $lineCents / 100,
                'stock' => (int) $r['stock'],
                'inStock' => $inStock,
            ];
        }
        return ['lines' => $lines, 'totalCents' => $total, 'total' => $total / 100, 'currency' => 'EUR', 'available' => $available];
    }

    private static function validateCard(mixed $p): void
    {
        if (!is_array($p)) {
            throw new HttpError(422, 'Payment details are required');
        }
        $number = preg_replace('/\D/', '', (string) ($p['cardNumber'] ?? ''));
        $exp = (string) ($p['expiry'] ?? '');
        $cvc = (string) ($p['cvc'] ?? '');
        if (!preg_match('/^\d{13,19}$/', $number) || !self::luhn($number)) {
            throw new HttpError(422, 'Card number is not valid');
        }
        if (!preg_match('/^(0[1-9]|1[0-2])\/(\d{2})$/', $exp, $m) || mktime(0, 0, 0, (int) $m[1] + 1, 1, 2000 + (int) $m[2]) <= time()) {
            throw new HttpError(422, 'Card expiry is not valid');
        }
        if (!preg_match('/^\d{3,4}$/', $cvc)) {
            throw new HttpError(422, 'CVC is not valid');
        }
        if (in_array($number, self::DECLINED_TEST_CARDS, true)) {
            throw new HttpError(402, 'Payment declined by the (simulated) bank. Try card 4242 4242 4242 4242.');
        }
        if (!in_array($number, self::APPROVED_TEST_CARDS, true)) {
            throw new HttpError(422, 'Test mode: use card 4242 4242 4242 4242 (never enter a real card here).');
        }
    }

    private static function luhn(string $n): bool
    {
        $sum = 0;
        $alt = false;
        for ($i = strlen($n) - 1; $i >= 0; $i--) {
            $d = (int) $n[$i];
            if ($alt) {
                $d *= 2;
                if ($d > 9) {
                    $d -= 9;
                }
            }
            $sum += $d;
            $alt = !$alt;
        }
        return $sum % 10 === 0;
    }

    private static function uuid(): string
    {
        $b = random_bytes(16);
        $b[6] = chr((ord($b[6]) & 0x0f) | 0x40);
        $b[8] = chr((ord($b[8]) & 0x3f) | 0x80);
        return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($b), 4));
    }
}
