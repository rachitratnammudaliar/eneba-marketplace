<?php
declare(strict_types=1);

namespace App;

/**
 * Homepage = a list of blocks. The layout endpoint says which blocks to show, in which order,
 * and which endpoint feeds each one. Every block is served by its own endpoint and data source,
 * so the frontend renders only what it receives — nothing about the content is hardcoded there.
 *
 * All rows read from the product_cards view and skip sold-out products, so every price shown
 * can actually be bought.
 */
final class Home
{
    /** Block type => endpoint that serves its content */
    private const SOURCES = [
        'banner'         => '/api/home/banner',
        'bestsellers'    => '/api/home/bestsellers',
        'deals'          => '/api/home/deals',
        'new_releases'   => '/api/home/new-releases',
        'platform_picks' => '/api/home/platform-picks',
        'search_tips'    => '/api/home/search-tips',
    ];

    private const ROW_SIZE = 12;
    private const POPULARITY = '(p.orders_sold * 1000 + p.seller_sales)';
    private const DISCOUNT = '(1 - p.min_price::numeric / nullif(p.original_price, 0))';

    /** GET /api/home/layout */
    public static function layout(): void
    {
        $rows = Db::all('SELECT id, block_type, title, config FROM home_blocks WHERE enabled ORDER BY position');
        $blocks = [];
        foreach ($rows as $r) {
            if (!isset(self::SOURCES[$r['block_type']])) {
                continue;
            }
            $config = json_decode($r['config'], true) ?: [];
            $endpoint = self::SOURCES[$r['block_type']];
            if ($r['block_type'] === 'platform_picks' && isset($config['platform'])) {
                $endpoint .= '?platform=' . rawurlencode($config['platform']);
            }
            if ($r['block_type'] === 'search_tips') {
                $endpoint .= '?block=' . (int) $r['id'];
            }
            $blocks[] = ['id' => (int) $r['id'], 'type' => $r['block_type'], 'title' => $r['title'], 'endpoint' => $endpoint];
        }
        Http::publicJson(['blocks' => $blocks], 60);
    }

    /** GET /api/home/banner — hero slides; product slides get their live "from" price */
    public static function banner(): void
    {
        $rows = Db::all(
            'SELECT b.id, b.headline, b.subline, b.cta_label, b.image_url, b.link_url,
                    p.slug, p.min_price, p.sold_out, p.image_url AS art_url
               FROM banners b LEFT JOIN product_cards p ON p.id = b.product_id
              WHERE b.active ORDER BY b.position'
        );
        Http::publicJson(['slides' => array_map(fn ($r) => [
            'id' => (int) $r['id'],
            'headline' => $r['headline'],
            'subline' => $r['subline'],
            'ctaLabel' => $r['cta_label'],
            'imageUrl' => $r['image_url'],
            'artUrl' => $r['art_url'],
            'href' => $r['slug'] !== null ? '/p/' . $r['slug'] : ($r['link_url'] ?: '/store'),
            'fromPrice' => $r['slug'] !== null && !$r['sold_out'] ? (int) $r['min_price'] / 100 : null,
        ], $rows)], 60);
    }

    /** GET /api/home/bestsellers — ranked by real orders, then by seller sales history */
    public static function bestsellers(): void
    {
        self::row(self::POPULARITY . ' DESC');
    }

    /** GET /api/home/deals — biggest discounts, leaving out what Bestsellers already shows */
    public static function deals(): void
    {
        self::row(self::DISCOUNT . ' DESC NULLS LAST', 'p.original_price > p.min_price AND p.id NOT IN (' . self::bestsellerIds() . ')');
    }

    /** GET /api/home/new-releases — newest first, leaving out what Bestsellers already shows */
    public static function newReleases(): void
    {
        self::row('p.release_year DESC NULLS LAST, p.rating DESC NULLS LAST', 'p.id NOT IN (' . self::bestsellerIds() . ')');
    }

    /** GET /api/home/platform-picks?platform=Xbox */
    public static function platformPicks(): void
    {
        $platform = Http::query('platform', 'Steam');
        self::row('p.rating DESC NULLS LAST', 'p.platform = ?', [$platform]);
    }

    /**
     * GET /api/home/search-tips?block=3 — example searches (short names and typos) taken from the
     * block's config, each resolved with the real search so the card shows what it finds.
     */
    public static function searchTips(): void
    {
        $block = Db::one("SELECT config FROM home_blocks WHERE id = ? AND block_type = 'search_tips' AND enabled",
            [Http::intQuery('block', 0, 0, PHP_INT_MAX)]);
        $examples = array_slice(json_decode($block['config'] ?? '{}', true)['examples'] ?? [], 0, 8);
        $tips = [];
        foreach ($examples as $q) {
            if (!is_string($q) || $q === '') {
                continue;
            }
            $hit = Db::one(
                "SELECT p.slug, p.title FROM product_cards p
                   CROSS JOIN (SELECT CAST(? AS text) AS q) qi
                  WHERE p.title ILIKE '%' || qi.q || '%' OR p.keywords ILIKE '%' || qi.q || '%'
                     OR word_similarity(qi.q, p.title) > 0.45 OR word_similarity(qi.q, p.keywords) > 0.6
                  ORDER BY (p.keywords ILIKE '%' || qi.q || '%') DESC, word_similarity(qi.q, p.title) DESC
                  LIMIT 1",
                [$q]
            );
            if ($hit) {
                $tips[] = ['query' => $q, 'finds' => $hit['title'], 'slug' => $hit['slug']];
            }
        }
        Http::publicJson(['tips' => $tips], 300);
    }

    private static function bestsellerIds(): string
    {
        return 'SELECT id FROM product_cards p WHERE NOT p.sold_out ORDER BY ' . self::POPULARITY . ' DESC LIMIT ' . self::ROW_SIZE;
    }

    private static function row(string $orderBy, string $where = 'true', array $params = []): void
    {
        $rows = Db::all(
            'SELECT ' . Catalog::CARD_COLUMNS . "
               FROM product_cards p
              WHERE NOT p.sold_out AND ($where)
              ORDER BY $orderBy, p.id
              LIMIT " . self::ROW_SIZE,
            $params
        );
        Http::publicJson(['items' => array_map([Catalog::class, 'card'], $rows)], 60);
    }
}
