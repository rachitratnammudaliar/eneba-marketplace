<?php
declare(strict_types=1);

/**
 * Front controller: every request comes here. A tiny router maps method + path to a handler.
 */

require dirname(__DIR__) . '/src/bootstrap.php';

use App\{Auth, Catalog, Checkout, Home, Http, HttpError, RateLimit};

Http::securityHeaders();
Http::cors();

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$path = rawurldecode(parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/');
$path = rtrim($path, '/') ?: '/';

// Generous global limit per IP; tighter limits for expensive or sensitive routes
RateLimit::hit('global', 300, 60);

$routes = [
    ['GET',  '#^/api/health$#',                 fn () => Http::json(['ok' => true])],

    // Homepage: layout + one endpoint per block
    ['GET',  '#^/api/home/layout$#',            [Home::class, 'layout']],
    ['GET',  '#^/api/home/banner$#',            [Home::class, 'banner']],
    ['GET',  '#^/api/home/bestsellers$#',       [Home::class, 'bestsellers']],
    ['GET',  '#^/api/home/deals$#',             [Home::class, 'deals']],
    ['GET',  '#^/api/home/new-releases$#',      [Home::class, 'newReleases']],
    ['GET',  '#^/api/home/platform-picks$#',    [Home::class, 'platformPicks']],
    ['GET',  '#^/api/home/search-tips$#',       [Home::class, 'searchTips']],

    // Catalog
    ['GET',  '#^/api/products$#',               [Catalog::class, 'list']],
    ['GET',  '#^/api/facets$#',                 [Catalog::class, 'facets']],
    ['GET',  '#^/api/search$#',                 function () { RateLimit::hit('search', 60, 60); Catalog::search(); }],
    ['GET',  '#^/api/products/([a-z0-9-]+)$#',  [Catalog::class, 'show']],

    // Auth
    ['POST', '#^/api/auth/register$#',          function () { RateLimit::hit('register', 10, 3600); Auth::register(); }],
    ['POST', '#^/api/auth/login$#',             function () { RateLimit::hit('login', 30, 600); Auth::login(); }],
    ['POST', '#^/api/auth/logout$#',            [Auth::class, 'logout']],
    ['GET',  '#^/api/auth/me$#',                [Auth::class, 'me']],

    // Cart, checkout, orders
    ['POST', '#^/api/cart/quote$#',             [Checkout::class, 'quote']],
    ['POST', '#^/api/checkout$#',               function () { RateLimit::hit('checkout', 20, 600); Checkout::checkout(); }],
    ['GET',  '#^/api/orders$#',                 [Checkout::class, 'orders']],
    ['GET',  '#^/api/orders/([0-9a-f-]{36})$#', [Checkout::class, 'order']],
];

foreach ($routes as [$m, $pattern, $handler]) {
    if (preg_match($pattern, $path, $match)) {
        if ($m !== $method) {
            continue;
        }
        array_shift($match);
        $handler(...$match);
        exit;
    }
}

throw new HttpError(404, 'Not found');
