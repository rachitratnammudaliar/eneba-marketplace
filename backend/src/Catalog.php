<?php
declare(strict_types=1);

namespace App;

/**
 * Store, search and product page.
 *
 * Search is typo-tolerant using PostgreSQL trigrams (pg_trgm):
 *   word_similarity('witchr', 'The Witcher 3') ≈ 0.6  → match despite the typo
 * combined with a plain partial match (ILIKE) so short prefixes like "cyb" still work.
 */
final class Catalog
{
    /** Binds the search text once; PostgreSQL native prepares don't allow a named placeholder twice. */
    private const QUERY_JOIN = 'CROSS JOIN (SELECT CAST(:q AS text) AS q, CAST(:qlike AS text) AS ql) qi';

    private const SORTS = [
        'relevance'   => null, // decided below: by match score when searching, else bestselling
        'price_asc'   => 'min_price ASC, p.id',
        'price_desc'  => 'min_price DESC, p.id',
        'newest'      => 'p.release_year DESC NULLS LAST, p.id DESC',
        'rating'      => 'p.rating DESC NULLS LAST, p.id',
        'bestselling' => 'sold DESC, p.id',
    ];

    /** GET /api/products — filters, sorting, search, pagination */
    public static function list(): void
    {
        $where = ['1=1'];
        $params = [];

        foreach (['platform' => 'p.platform', 'region' => 'p.region', 'category' => 'p.category'] as $key => $col) {
            $values = self::listParam($key);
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
        $score = '0';
        $qJoin = '';
        if ($q !== '') {
            $qJoin = self::QUERY_JOIN;
            [$cond, $score] = self::matchSql();
            $where[] = $cond;
            $params['q'] = $q;
            $params['qlike'] = '%' . self::escapeLike($q) . '%';
        }

        $having = [];
        $min = Http::query('minPrice');
        $max = Http::query('maxPrice');
        if (is_numeric($min)) {
            $having[] = 'min(o.price_cents) >= :minp';
            $params['minp'] = (int) round((float) $min * 100);
        }
        if (is_numeric($max)) {
            $having[] = 'min(o.price_cents) <= :maxp';
            $params['maxp'] = (int) round((float) $max * 100);
        }

        $sortKey = Http::query('sort', 'relevance');
        if (!array_key_exists($sortKey, self::SORTS)) {
            $sortKey = 'relevance';
        }
        $order = self::SORTS[$sortKey] ?? ($q !== '' ? 'score DESC, sold DESC, p.id' : 'sold DESC, p.id');

        $perPage = Http::intQuery('perPage', 24, 1, 48);
        $page = Http::intQuery('page', 1, 1, 500);
        $offset = ($page - 1) * $perPage;

        $whereSql = implode(' AND ', $where);
        $havingSql = $having ? 'HAVING ' . implode(' AND ', $having) : '';

        $sql = "
            WITH sales AS (SELECT product_id, count(*) AS sold FROM order_items GROUP BY product_id)
            SELECT p.id, p.slug, p.title, p.platform, p.region, p.category, p.cover_url, p.rating, p.release_year,
                   min(o.price_cents) AS min_price,
                   max(o.original_price_cents) AS original_price,
                   count(DISTINCT o.id) AS offer_count,
                   coalesce(max(s.sold), 0) + max(se.sales_count) / 100 AS sold,
                   $score AS score,
                   count(*) OVER () AS total
              FROM products p
              JOIN offers o   ON o.product_id = p.id
              JOIN sellers se ON se.id = o.seller_id
              LEFT JOIN sales s ON s.product_id = p.id
              $qJoin
             WHERE $whereSql
             GROUP BY p.id" . ($qJoin ? ', qi.q, qi.ql' : '') . "
             $havingSql
             ORDER BY $order
             LIMIT $perPage OFFSET $offset";

        $rows = Db::all($sql, $params);
        $total = (int) ($rows[0]['total'] ?? 0);

        Http::publicJson([
            'items' => array_map([self::class, 'card'], $rows),
            'page' => $page,
            'perPage' => $perPage,
            'total' => $total,
            'totalPages' => (int) ceil($total / $perPage),
            'query' => $q,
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
            "SELECT p.id, p.slug, p.title, p.platform, p.region, p.category, p.cover_url, p.rating, p.release_year,
                    min(o.price_cents) AS min_price, max(o.original_price_cents) AS original_price,
                    count(o.id) AS offer_count, $score AS score
               FROM products p JOIN offers o ON o.product_id = p.id
               " . self::QUERY_JOIN . "
              WHERE $cond
              GROUP BY p.id, qi.q, qi.ql
              ORDER BY score DESC, p.title
              LIMIT 8",
            ['q' => $q, 'qlike' => '%' . self::escapeLike($q) . '%']
        );
        // "Did you mean": the best match when the query itself had a typo
        $suggestion = null;
        if ($rows && stripos($rows[0]['title'], $q) === false && (float) $rows[0]['score'] < 0.9) {
            $suggestion = $rows[0]['title'];
        }
        Http::publicJson(['items' => array_map([self::class, 'card'], $rows), 'query' => $q, 'didYouMean' => $suggestion], 30);
    }

    /** GET /api/facets — filter options with counts, for the store sidebar */
    public static function facets(): void
    {
        $facet = fn (string $col) => Db::all("SELECT $col AS value, count(*) AS count FROM products GROUP BY $col ORDER BY count DESC, $col");
        $range = Db::one('SELECT min(price_cents) AS min, max(price_cents) AS max FROM offers');
        Http::publicJson([
            'platform' => $facet('platform'),
            'region'   => $facet('region'),
            'category' => $facet('category'),
            'price'    => ['min' => ((int) $range['min']) / 100, 'max' => ((int) $range['max']) / 100],
        ], 300);
    }

    /** GET /api/products/{slug} — details plus every seller's offer, cheapest first */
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
            'SELECT o.id, o.price_cents, o.original_price_cents, o.currency,
                    s.id AS seller_id, s.name AS seller_name, s.rating AS seller_rating, s.sales_count,
                    (SELECT count(*) FROM game_keys k WHERE k.offer_id = o.id AND k.sold_at IS NULL) AS stock
               FROM offers o JOIN sellers s ON s.id = o.seller_id
              WHERE o.product_id = ?
              ORDER BY (SELECT count(*) FROM game_keys k WHERE k.offer_id = o.id AND k.sold_at IS NULL) = 0, o.price_cents, s.rating DESC',
            [$p['id']]
        );
        $similar = Db::all(
            'SELECT p.id, p.slug, p.title, p.platform, p.region, p.category, p.cover_url, p.rating, p.release_year,
                    min(o.price_cents) AS min_price, max(o.original_price_cents) AS original_price, count(o.id) AS offer_count
               FROM products p JOIN offers o ON o.product_id = p.id
              WHERE p.id <> ? AND (p.genre = ? OR p.platform = ?)
              GROUP BY p.id ORDER BY (p.genre = ?) DESC, p.rating DESC NULLS LAST LIMIT 6',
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

    /** Shared match condition + score for search. Needs self::QUERY_JOIN in the FROM clause. */
    private static function matchSql(): array
    {
        // Match: partial text, typo-tolerant word match, or an alias keyword ("gta", "cod")
        $cond = "(p.title ILIKE qi.ql OR p.keywords ILIKE qi.ql
                  OR word_similarity(qi.q, p.title) > 0.45 OR similarity(p.title, qi.q) > 0.3
                  OR word_similarity(qi.q, p.keywords) > 0.6)";
        // Rank: title starts with the query > a word starts with it > contains it > fuzzy score
        $score = "CASE WHEN p.title ILIKE (qi.q || '%') THEN 3
                       WHEN p.title ~* ('\\m' || regexp_replace(qi.q, '([.*+?^\${}()|\[\]\\\\])', '\\\\\\1', 'g')) THEN 2.5
                       WHEN p.keywords ILIKE qi.ql THEN 2.2
                       WHEN p.title ILIKE qi.ql THEN 2
                       ELSE greatest(word_similarity(qi.q, p.title), similarity(p.title, qi.q)) END";
        return [$cond, $score];
    }

    /** Product card shape used by store, search and homepage blocks. */
    public static function card(array $r): array
    {
        $price = (int) $r['min_price'] / 100;
        $orig = isset($r['original_price']) && $r['original_price'] !== null ? (int) $r['original_price'] / 100 : null;
        return [
            'id' => (int) $r['id'],
            'slug' => $r['slug'],
            'title' => $r['title'],
            'platform' => $r['platform'],
            'region' => $r['region'],
            'category' => $r['category'],
            'coverUrl' => $r['cover_url'],
            'rating' => $r['rating'] !== null ? (float) $r['rating'] : null,
            'price' => $price,
            'originalPrice' => $orig !== null && $orig > $price ? $orig : null,
            'discountPercent' => $orig !== null && $orig > $price ? (int) round((1 - $price / $orig) * 100) : null,
            'offerCount' => (int) ($r['offer_count'] ?? 1),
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
