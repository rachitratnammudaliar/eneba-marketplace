<?php
declare(strict_types=1);

namespace App;

/**
 * Homepage = a list of blocks. The layout endpoint says which blocks to show, in which order,
 * and which endpoint feeds each one. Every block is served by its own endpoint and data source,
 * so the frontend renders only what it receives — nothing about the content is hardcoded there.
 */
final class Home
{
    /** Block type => endpoint that serves its content */
    private const SOURCES = [
        'banner'       => '/api/home/banner',
        'bestsellers'  => '/api/home/bestsellers',
        'deals'        => '/api/home/deals',
        'new_releases' => '/api/home/new-releases',
        'platform_picks' => '/api/home/platform-picks',
    ];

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
            $blocks[] = ['id' => (int) $r['id'], 'type' => $r['block_type'], 'title' => $r['title'], 'endpoint' => $endpoint];
        }
        Http::publicJson(['blocks' => $blocks], 60);
    }

    /** GET /api/home/banner — hero slides from the banners table */
    public static function banner(): void
    {
        $rows = Db::all(
            'SELECT b.id, b.headline, b.subline, b.cta_label, b.image_url, p.slug
               FROM banners b LEFT JOIN products p ON p.id = b.product_id
              WHERE b.active ORDER BY b.position'
        );
        Http::publicJson(['slides' => array_map(fn ($r) => [
            'id' => (int) $r['id'],
            'headline' => $r['headline'],
            'subline' => $r['subline'],
            'ctaLabel' => $r['cta_label'],
            'imageUrl' => $r['image_url'],
            'productSlug' => $r['slug'],
        ], $rows)], 60);
    }

    /** GET /api/home/bestsellers — ranked by real orders, then by seller sales history */
    public static function bestsellers(): void
    {
        $rows = Db::all(self::cardSql(
            'coalesce((SELECT count(*) FROM order_items oi WHERE oi.product_id = p.id), 0) * 1000 + sum(se.sales_count) DESC'
        ) . ' LIMIT 10');
        Http::publicJson(['items' => array_map([Catalog::class, 'card'], $rows)], 60);
    }

    /** GET /api/home/deals — biggest discounts */
    public static function deals(): void
    {
        $rows = Db::all(self::cardSql(
            '(1 - min(o.price_cents)::numeric / nullif(max(o.original_price_cents), 0)) DESC NULLS LAST',
            'HAVING max(o.original_price_cents) > min(o.price_cents)'
        ) . ' LIMIT 10');
        Http::publicJson(['items' => array_map([Catalog::class, 'card'], $rows)], 60);
    }

    /** GET /api/home/new-releases */
    public static function newReleases(): void
    {
        $rows = Db::all(self::cardSql('p.release_year DESC NULLS LAST, p.rating DESC NULLS LAST') . ' LIMIT 10');
        Http::publicJson(['items' => array_map([Catalog::class, 'card'], $rows)], 60);
    }

    /** GET /api/home/platform-picks?platform=Xbox */
    public static function platformPicks(): void
    {
        $platform = Http::query('platform', 'Steam');
        $rows = Db::all(
            self::cardSql('p.rating DESC NULLS LAST', '', 'WHERE p.platform = ?') . ' LIMIT 10',
            [$platform]
        );
        Http::publicJson(['items' => array_map([Catalog::class, 'card'], $rows)], 60);
    }

    private static function cardSql(string $orderBy, string $having = '', string $where = ''): string
    {
        $sql = "SELECT p.id, p.slug, p.title, p.platform, p.region, p.category, p.cover_url, p.rating, p.release_year,
                       min(o.price_cents) AS min_price, max(o.original_price_cents) AS original_price, count(o.id) AS offer_count
                  FROM products p
                  JOIN offers o ON o.product_id = p.id
                  JOIN sellers se ON se.id = o.seller_id
                  $where
                 GROUP BY p.id
                 $having
                 ORDER BY $orderBy";
        return $sql;
    }
}
