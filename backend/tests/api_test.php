<?php
declare(strict_types=1);

/**
 * End-to-end API tests: run against a live server with a freshly seeded database.
 *
 *   php db/seed.php --fresh && php -S 127.0.0.1:8080 -t public &
 *   php tests/api_test.php                      (BASE_URL defaults to http://127.0.0.1:8080)
 *
 * Plain PHP + curl, no framework: each check prints PASS/FAIL and the script exits 1 on any failure.
 * The ORIGIN used must be in the server's FRONTEND_ORIGIN list (default http://localhost:5173).
 */

const BASE = 'BASE_URL';
$base = rtrim(getenv(BASE) ?: 'http://127.0.0.1:8080', '/');
$origin = getenv('ORIGIN') ?: 'http://localhost:5173';
$failures = 0;

final class Client
{
    private string $jar;
    public ?string $csrf = null;

    public function __construct(private string $base, private string $origin)
    {
        $this->jar = tempnam(sys_get_temp_dir(), 'jar');
    }

    /** @return array{0:int,1:array<string,mixed>,2:array<string,string>} status, JSON body, headers */
    public function req(string $method, string $path, ?array $body = null, array $headers = []): array
    {
        $h = ['Content-Type: application/json'];
        if (!isset($headers['Origin'])) {
            $h[] = 'Origin: ' . $this->origin;
        }
        if ($this->csrf !== null) {
            $h[] = 'X-CSRF-Token: ' . $this->csrf;
        }
        foreach ($headers as $k => $v) {
            $h[] = "$k: $v";
        }
        $respHeaders = [];
        $ch = curl_init($this->base . $path);
        curl_setopt_array($ch, [
            CURLOPT_CUSTOMREQUEST => $method,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_HTTPHEADER => $h,
            CURLOPT_COOKIEJAR => $this->jar,
            CURLOPT_COOKIEFILE => $this->jar,
            CURLOPT_TIMEOUT => 20,
            CURLOPT_HEADERFUNCTION => function ($ch, $line) use (&$respHeaders) {
                if (str_contains($line, ':')) {
                    [$k, $v] = explode(':', $line, 2);
                    $respHeaders[strtolower(trim($k))] = trim($v);
                }
                return strlen($line);
            },
        ]);
        if ($body !== null) {
            curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($body));
        }
        $raw = curl_exec($ch);
        $status = curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        curl_close($ch);
        return [$status, json_decode((string) $raw, true) ?? [], $respHeaders];
    }
}

function check(string $name, bool $ok, string $detail = ''): void
{
    global $failures;
    echo ($ok ? "PASS  " : "FAIL  ") . $name . ($ok || $detail === '' ? '' : "  ($detail)") . "\n";
    if (!$ok) {
        $failures++;
    }
}

function uuid(): string
{
    $b = random_bytes(16);
    $b[6] = chr(ord($b[6]) & 0x0f | 0x40);
    $b[8] = chr(ord($b[8]) & 0x3f | 0x80);
    return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($b), 4));
}

$card = ['cardNumber' => '4242 4242 4242 4242', 'expiry' => '12/30', 'cvc' => '123'];
$anon = new Client($base, $origin);

// ---------- Catalog and search ----------
[$s, $b, $h] = $anon->req('GET', '/api/health');
check('health responds', $s === 200 && ($b['ok'] ?? false) === true, "status $s");
check('security headers are set', isset($h['x-content-type-options'], $h['content-security-policy']), implode(',', array_keys($h)));

[$s, $b] = $anon->req('GET', '/api/products?perPage=48');
check('catalog lists the 40 seeded products', $s === 200 && $b['total'] === 40, 'total ' . ($b['total'] ?? '?'));

[$s, $b] = $anon->req('GET', '/api/search?q=witchr');
check('typo "witchr" finds The Witcher 3 with a did-you-mean', str_contains($b['items'][0]['title'] ?? '', 'Witcher') && $b['didYouMean'] !== null);

[$s, $b] = $anon->req('GET', '/api/search?q=gta');
check('alias "gta" finds Grand Theft Auto V', str_contains($b['items'][0]['title'] ?? '', 'Grand Theft Auto'));

[$s, $b] = $anon->req('GET', '/api/products?q=' . rawurlencode("' OR 1=1; DROP TABLE users; --"));
check('SQL injection in search is treated as text', $s === 200 && $b['total'] === 0, "status $s");

[$s, $b] = $anon->req('GET', '/api/products/football-manager-2026');
check('a product sold out everywhere has no buyable offer', $s === 200 && array_sum(array_column($b['offers'], 'stock')) === 0);

[$s] = $anon->req('GET', '/api/products/does-not-exist');
check('unknown product returns 404', $s === 404);

// ---------- Accounts ----------
$email = 'test' . bin2hex(random_bytes(4)) . '@example.com';
[$s] = $anon->req('POST', '/api/auth/register', ['email' => $email, 'displayName' => 'Tester', 'password' => 'short']);
check('weak password is rejected', $s === 422, "status $s");

$alice = new Client($base, $origin);
[$s, $b] = $alice->req('POST', '/api/auth/register', ['email' => $email, 'displayName' => 'Alice', 'password' => 'Secret123x']);
check('register returns a session and a CSRF token', $s === 201 && strlen($b['csrfToken'] ?? '') >= 32, "status $s");
$alice->csrf = $b['csrfToken'] ?? null;

[$s] = (new Client($base, $origin))->req('POST', '/api/auth/register', ['email' => $email, 'displayName' => 'Copy', 'password' => 'Secret123x']);
check('duplicate e-mail is rejected', $s === 409, "status $s");

// ---------- Pricing is set by the server ----------
[, $p] = $anon->req('GET', '/api/products/elden-ring');
$offer = null;
foreach ($p['offers'] as $o) {
    if ($o['stock'] > 0) {
        $offer = $o;
        break;
    }
}
[$s, $q] = $alice->req('POST', '/api/cart/quote', ['items' => [['offerId' => $offer['id'], 'quantity' => 1, 'price' => 0.01]]]);
check('a price sent by the client is ignored', $s === 200 && abs($q['total'] - $offer['price']) < 0.001, 'total ' . ($q['total'] ?? '?'));

// ---------- Checkout protections ----------
$items = ['items' => [['offerId' => $offer['id'], 'quantity' => 1]], 'payment' => $card];

[$s] = $anon->req('POST', '/api/checkout', $items, ['Idempotency-Key' => uuid()]);
check('checkout requires sign-in', $s === 401, "status $s");

$noCsrf = clone $alice;
$noCsrf->csrf = null;
[$s] = $noCsrf->req('POST', '/api/checkout', $items, ['Idempotency-Key' => uuid()]);
check('checkout without CSRF token is rejected', $s === 403, "status $s");

[$s] = $alice->req('POST', '/api/checkout', $items, ['Idempotency-Key' => uuid(), 'Origin' => 'https://evil.example']);
check('checkout from a foreign origin is rejected', $s === 403, "status $s");

[$s] = $alice->req('POST', '/api/checkout', $items);
check('checkout without Idempotency-Key is rejected', $s === 400, "status $s");

[$s] = $alice->req('POST', '/api/checkout', ['items' => $items['items'], 'payment' => ['cardNumber' => '4000 0000 0000 0002', 'expiry' => '12/30', 'cvc' => '123']], ['Idempotency-Key' => uuid()]);
check('declined test card returns 402', $s === 402, "status $s");

[$s] = $alice->req('POST', '/api/checkout', ['items' => [['offerId' => $offer['id'], 'quantity' => 99]], 'payment' => $card], ['Idempotency-Key' => uuid()]);
check('quantity above the limit is rejected', $s === 422, "status $s");

// ---------- Successful order, idempotency, key delivery, ownership ----------
$key = uuid();
[$s1, $first] = $alice->req('POST', '/api/checkout', $items, ['Idempotency-Key' => $key]);
[$s2, $again] = $alice->req('POST', '/api/checkout', $items, ['Idempotency-Key' => $key]);
check('checkout succeeds', $s1 === 201 && isset($first['orderId']), "status $s1");
check('same Idempotency-Key returns the same order (no double charge)', ($again['orderId'] ?? null) === ($first['orderId'] ?? 'x') && ($again['replayed'] ?? false) === true);

[$s, $order] = $alice->req('GET', '/api/orders/' . ($first['orderId'] ?? uuid()));
$deliveredKey = $order['order']['items'][0]['key'] ?? '';
check('buyer sees the decrypted key', $s === 200 && preg_match('/^[A-Z0-9]{5}(-[A-Z0-9]{5})+$/', $deliveredKey) === 1, $deliveredKey);

$bob = new Client($base, $origin);
[, $b] = $bob->req('POST', '/api/auth/register', ['email' => 'b' . $email, 'displayName' => 'Bob', 'password' => 'Secret123x']);
$bob->csrf = $b['csrfToken'] ?? null;
[$s] = $bob->req('GET', '/api/orders/' . ($first['orderId'] ?? uuid()));
check("another user cannot open someone else's order (no IDOR)", $s === 404, "status $s");

[, $p2] = $anon->req('GET', '/api/products/elden-ring');
$stockAfter = 0;
foreach ($p2['offers'] as $o) {
    if ($o['id'] === $offer['id']) {
        $stockAfter = $o['stock'];
    }
}
check('stock drops by exactly one key', $stockAfter === $offer['stock'] - 1, "before {$offer['stock']}, after $stockAfter");

// ---------- Login throttling ----------
$mallory = new Client($base, $origin);
$codes = [];
for ($i = 0; $i < 6; $i++) {
    [$codes[]] = $mallory->req('POST', '/api/auth/login', ['email' => $email, 'password' => 'wrong-password-' . $i]);
}
check('repeated wrong passwords get locked out (429)', end($codes) === 429, implode(',', $codes));

echo $failures === 0 ? "\nAll checks passed.\n" : "\n$failures check(s) failed.\n";
exit($failures === 0 ? 0 : 1);
