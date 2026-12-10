<?php
declare(strict_types=1);

namespace App;

/**
 * Store, search and product page.
 *
 * Prices come from the product_cards view: the cheapest offer that is IN STOCK, its own list price
 * for the discount, and the number of sellers you can actually buy from. Sold-out sellers never
 * set a price.
 *
 * Search is typo-tolerant using PostgreSQL trigrams (pg_trgm):
 *   word_similarity('witchr', 'The Witcher 3') ≈ 0.6  → match despite the typo
 * combined with a plain partial match (ILIKE) so short prefixes like "cyb" still work,
 * and a keywords column for short names (gta, cod, bg3).
 */
final class Catalog
{
    /** Binds the search text once; PostgreSQL native prepares don't allow a named placeholder twice. */
    private const QUERY_JOIN = 'CROSS JOIN (SELECT CAST(:q AS text) AS q, CAST(:qlike AS text) AS ql) qi';

    /** Card columns, read from the product_cards view (alias p). */
    public const CARD_COLUMNS = 'p.id, p.slug, p.title, p.platform, p.region, p.category, p.cover_url, p.image_url, p.rating, p.release_year,
                                 p.min_price, p.original_price, p.any_min_price, p.offer_count, p.sold_out';

    /** Price used for filters and sorting: the in-stock price, or the last known price when sold out. */
    private const PRICE = 'coalesce(p.min_price, p.any_min_price)';
    private const DISCOUNT = 'CASE WHEN p.original_price > p.min_price THEN 1 - p.min_price::numeric / p.original_price ELSE 0 END';
    private const POPULARITY = '(p.orders_sold * 1000 + p.seller_sales)';

    private const SORTS = [
        'relevance'   => null, // by match score when searching, else by popularity
        'bestselling' => 'p.sold_out, ' . self::POPULARITY . ' DESC, p.id',
        'price_asc'   => 'p.sold_out, ' . self::PRICE . ' ASC, p.id',
        'price_desc'  => 'p.sold_out, ' . self::PRICE . ' DESC, p.id',
        'discount'    => 'p.sold_out, ' . self::DISCOUNT . ' DESC, p.id',
        'newest'      => 'p.release_year DESC NULLS LAST, p.id DESC',
        'rating'      => 'p.rating DESC NULLS LAST, p.id',
    ];

    private const FACETS = ['platform' => 'p.platform', 'region' => 'p.region', 'category' => 'p.category'];

    /** GET /api/products — filters, sorting, search, pagination */
    public static function list(): void
    {
        $f = self::filters();
        $sortKey = Http::query('sort', 'relevance');
        if (!array_key_exists($sortKey, self::SORTS)) {
            $sortKey = 'relevance';
        }
        $order = self::SORTS[$sortKey]
            ?? ($f['q'] !== '' ? 'score DESC, p.sold_out, ' . self::POPULARITY . ' DESC, p.id' : self::SORTS['bestselling']);

        $perPage = Http::intQuery('perPage', 24, 1, 48);
        $page = Http::intQuery('page', 1, 1, 500);
        $offset = ($page - 1) * $perPage;

        $rows = Db::all(
            'SELECT ' . self::CARD_COLUMNS . ", {$f['score']} AS score, count(*) OVER () AS total
               FROM product_cards p {$f['join']}
              WHERE {$f['where']}
              ORDER BY $order
              LIMIT $perPage OFFSET $offset",
            $f['params']
        );
        $total = (int) ($rows[0]['total'] ?? 0);

        Http::publicJson([
            'didYouMean' => self::suggestion($f['q'], $rows),
            'items' => array_map([self::class, 'card'], $rows),
            'page' => $page,
            'perPage' => $perPage,
            'total' => $total,
            'totalPages' => (int) ceil($total / $perPage),
            'query' => $f['q'],
        ], 30);
    }

    /** GET /api/search?q= — quick results for the global search box (typo tolerant) */
    public static function search(): void
    {
        $q = self::cleanQuery(Http::query('q'));
        if (mb_strlen($q) < 2) {
            Http::publicJson(['items' => [], 'query' => $q], 30);
            return;
        }
        [$cond, $score] = self::matchSql();
        $rows = Db::all(
            'SELECT ' . self::CARD_COLUMNS . ", $score AS score
               FROM product_cards p " . self::QUERY_JOIN . "
              WHERE $cond
              ORDER BY score DESC, p.sold_out, p.title
              LIMIT 8",
            ['q' => $q, 'qlike' => '%' . self::escapeLike($q) . '%']
        );
        Http::publicJson(['items' => array_map([self::class, 'card'], $rows), 'query' => $q, 'didYouMean' => self::suggestion($q, $rows)], 30);
    }

    /**
     * "Did you mean": the best-scoring title, but only when no result contains the query
     * and none scored as an exact or alias match, i.e. the query itself had a typo.
     */
    private static function suggestion(string $q, array $rows): ?string
    {
        if ($q === '' || !$rows) {
            return null;
        }
        $best = null;
        foreach ($rows as $r) {
            if (stripos($r['title'], $q) !== false || (float) $r['score'] >= 0.9) {
                return null;
            }
            if ($best === null || (float) $r['score'] > (float) $best['score']) {
                $best = $r;
            }
        }
        return $best['title'];
    }

    /**
     * GET /api/facets — filter options with counts for the current search and filters.
     * Each facet is counted with every OTHER filter applied, so the numbers say what you get if you tick it.
     */
    public static function facets(): void
    {
        $out = [];
        foreach (self::FACETS as $key => $col) {
            $f = self::filters($key);
            $out[$key] = array_map(
                fn ($r) => ['value' => $r['value'], 'count' => (int) $r['count']],
                Db::all("SELECT $col AS value, count(*) AS count
                           FROM product_cards p {$f['join']}
                          WHERE {$f['where']}
                          GROUP BY $col ORDER BY count DESC, $col", $f['params'])
            );
            // Keep options that are currently selected visible even when they match nothing
            foreach (self::listParam($key) as $selected) {
                if (!in_array($selected, array_column($out[$key], 'value'), true)) {
                    $out[$key][] = ['value' => $selected, 'count' => 0];
                }
            }
        }
        $range = Db::one('SELECT min(' . self::PRICE . ') AS min, max(' . self::PRICE . ') AS max FROM product_cards p');
        $out['price'] = ['min' => ((int) $range['min']) / 100, 'max' => ((int) $range['max']) / 100];
        Http::publicJson($out, 30);
    }

    /** GET /api/products/{slug} — details plus every seller's offer, cheapest in-stock first */
    public static function show(string $slug): void
    {
        if (!preg_match('/^[a-z0-9-]{1,120}$/', $slug)) {
            throw new HttpError(404, 'Product not found');
        }
        $p = Db::one('SELECT * FROM products WHERE slug = ?', [$slug]);
        if ($p === null) {
            throw new HttpError(404, 'Product not found');
        }
        $offers = Db::all(
            'SELECT o.id, o.price_cents, o.original_price_cents, o.currency, o.stock,
                    s.id AS seller_id, s.name AS seller_name, s.rating AS seller_rating, s.sales_count
               FROM offer_stock o JOIN sellers s ON s.id = o.seller_id
              WHERE o.product_id = ?
              ORDER BY o.stock = 0, o.price_cents, s.rating DESC',
            [$p['id']]
        );
        $similar = Db::all(
            'SELECT ' . self::CARD_COLUMNS . '
               FROM product_cards p
              WHERE p.id <> ? AND NOT p.sold_out AND (p.genre = ? OR p.platform = ?)
              ORDER BY (p.genre = ?) DESC, p.rating DESC NULLS LAST
              LIMIT 6',
            [$p['id'], $p['genre'], $p['platform'], $p['genre']]
        );

        Http::publicJson([
            'product' => [
                'id' => (int) $p['id'],
                'slug' => $p['slug'],
                'title' => $p['title'],
                'platform' => $p['platform'],
                'region' => $p['region'],
                'category' => $p['category'],
                'genre' => $p['genre'],
                'description' => $p['description'],
                'coverUrl' => $p['cover_url'],
                'imageUrl' => $p['image_url'],
                'releaseYear' => $p['release_year'] !== null ? (int) $p['release_year'] : null,
                'rating' => $p['rating'] !== null ? (float) $p['rating'] : null,
            ],
            'offers' => array_map(fn ($o) => [
                'id' => (int) $o['id'],
                'price' => (int) $o['price_cents'] / 100,
                'originalPrice' => $o['original_price_cents'] !== null ? (int) $o['original_price_cents'] / 100 : null,
                'currency' => $o['currency'],
                'stock' => (int) $o['stock'],
                'seller' => [
                    'id' => (int) $o['seller_id'],
                    'name' => $o['seller_name'],
                    'rating' => (float) $o['seller_rating'],
                    'sales' => (int) $o['sales_count'],
                ],
            ], $offers),
            'similar' => array_map([self::class, 'card'], $similar),
        ], 15);
    }

    // ---------- helpers ----------

    /**
     * Builds the WHERE clause from the query string: facets, search text and price range.
     * $skip leaves one facet out (used to count that facet's options).
     *
     * @return array{where:string, params:array, join:string, score:string, q:string}
     */
    private static function filters(?string $skip = null): array
    {
        $where = ['1=1'];
        $params = [];

        foreach (self::FACETS as $key => $col) {
            $values = $key === $skip ? [] : self::listParam($key);
            if ($values) {
                $ph = [];
                foreach ($values as $i => $v) {
                    $ph[] = ":{$key}{$i}";
                    $params["{$key}{$i}"] = $v;
                }
                $where[] = "$col IN (" . implode(',', $ph) . ')';
            }
        }

        $q = self::cleanQuery(Http::query('q'));
        $join = '';
        $score = '0';
        if ($q !== '') {
            $join = self::QUERY_JOIN;
            [$cond, $score] = self::matchSql();
            $where[] = $cond;
            $params['q'] = $q;
            $params['qlike'] = '%' . self::escapeLike($q) . '%';
        }

        $min = Http::query('minPrice');
        $max = Http::query('maxPrice');
        if (is_numeric($min) && is_numeric($max) && (float) $min > (float) $max) {
            [$min, $max] = [$max, $min]; // a swapped range still means what the user meant
        }
        if (is_numeric($min)) {
            $where[] = self::PRICE . ' >= :minp';
            $params['minp'] = (int) round((float) $min * 100);
        }
        if (is_numeric($max)) {
            $where[] = self::PRICE . ' <= :maxp';
            $params['maxp'] = (int) round((float) $max * 100);
        }

        return ['where' => implode(' AND ', $where), 'params' => $params, 'join' => $join, 'score' => $score, 'q' => $q];
    }

    /** Shared match condition + score for search. Needs self::QUERY_JOIN in the FROM clause. */
    private static function matchSql(): array
    {
        // Match: partial text, typo-tolerant word match, or an alias keyword ("gta", "cod")
        $cond = "(p.title ILIKE qi.ql OR p.keywords ILIKE qi.ql
                  OR word_similarity(qi.q, p.title) > 0.45 OR similarity(p.title, qi.q) > 0.3
                  OR word_similarity(qi.q, p.keywords) > 0.6)";
        // Rank: title starts with the query > a word starts with it > alias > contains it > fuzzy score
        $score = "CASE WHEN p.title ILIKE (qi.q || '%') THEN 3
                       WHEN position((' ' || lower(qi.q)) IN (' ' || lower(p.title))) > 0 THEN 2.5
                       WHEN p.keywords ILIKE qi.ql THEN 2.2
                       WHEN p.title ILIKE qi.ql THEN 2
                       ELSE greatest(word_similarity(qi.q, p.title), similarity(p.title, qi.q)) END";
        return [$cond, $score];
    }

    /** Product card shape used by store, search and homepage blocks. */
    public static function card(array $r): array
    {
        $soldOut = (bool) $r['sold_out'];
        $priceCents = $soldOut ? $r['any_min_price'] : $r['min_price'];
        $price = $priceCents !== null ? (int) $priceCents / 100 : null;
        $orig = !$soldOut && $r['original_price'] !== null ? (int) $r['original_price'] / 100 : null;
        $hasDiscount = $orig !== null && $price !== null && $orig > $price;
        return [
            'id' => (int) $r['id'],
            'slug' => $r['slug'],
            'title' => $r['title'],
            'platform' => $r['platform'],
            'region' => $r['region'],
            'category' => $r['category'],
            'coverUrl' => $r['cover_url'],
            'imageUrl' => $r['image_url'],
            'rating' => $r['rating'] !== null ? (float) $r['rating'] : null,
            'price' => $price,
            'originalPrice' => $hasDiscount ? $orig : null,
            'discountPercent' => $hasDiscount ? (int) round((1 - $price / $orig) * 100) : null,
            'offerCount' => (int) $r['offer_count'],
            'soldOut' => $soldOut,
        ];
    }

    private static function listParam(string $key): array
    {
        $v = $_GET[$key] ?? [];
        $v = is_array($v) ? $v : explode(',', (string) $v);
        $v = array_values(array_filter(array_map(fn ($x) => is_string($x) ? trim($x) : '', $v), fn ($x) => $x !== '' && mb_strlen($x) <= 40));
        return array_slice($v, 0, 10);
    }

    private static function cleanQuery(?string $q): string
    {
        $q = trim(preg_replace('/\s+/u', ' ', (string) $q));
        return mb_substr($q, 0, 80);
    }

    private static function escapeLike(string $s): string
    {
        return addcslashes($s, '%_\\');
    }
}
