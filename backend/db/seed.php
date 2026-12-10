<?php
declare(strict_types=1);

/**
 * Creates the schema and fills the database with demo data:
 * products, sellers, several offers per product, encrypted keys, homepage blocks and banners.
 *
 * Usage:  php db/seed.php            (keeps existing data if already seeded)
 *         php db/seed.php --fresh    (drops everything and reseeds)
 */

require dirname(__DIR__) . '/src/bootstrap.php';

use App\{Db, KeyVault};

$pdo = Db::pdo();
$fresh = in_array('--fresh', $argv, true);

if ($fresh) {
    $pdo->exec('DROP VIEW IF EXISTS product_cards, offer_stock');
    $pdo->exec('DROP TABLE IF EXISTS order_items, orders, banners, home_blocks, game_keys, offers, sellers, products,
                login_attempts, sessions, users, rate_limits CASCADE');
}
$pdo->exec(file_get_contents(__DIR__ . '/schema.sql'));

// Official store artwork (portrait library capsules from the Steam store CDN), matched by slug fragment.
// Products without one (Nintendo and PlayStation exclusives, gift cards, subscriptions, DLC) keep the typographic cover.
$artwork = [
    'cyberpunk-2077' => 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1091500/6399de67cce3cecadce7900e03f6e09ff910a235/library_capsule.jpg?t=1794474878',
    'witcher' => 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/292030/dd1c19c4e41b120ddfa35734cc31f79254c25082/library_capsule.jpg?t=1793900434',
    'elden-ring' => 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1245620/library_600x900.jpg?t=1790290043',
    'baldur' => 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1086940/library_600x900.jpg?t=1777363040',
    'red-dead' => 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1174180/library_600x900.jpg?t=1759502961',
    'grand-theft' => 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/271590/library_600x900.jpg?t=1765387725',
    'hogwarts' => 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/990080/dca9bb926befe37ff9754e3336cd9fe4c969c1e9/library_capsule.jpg?t=1790708992',
    'starfield' => 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1716740/library_600x900.jpg?t=1786648030',
    'forza-horizon-5' => 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1551360/library_600x900.jpg?t=1788546569',
    'halo-infinite' => 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1240440/5c09b42d3b89901b78c322bb366bb34a1123f468/library_capsule.jpg?t=1774464322',
    'god-of-war' => 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2322010/library_600x900.jpg?t=1776465233',
    'spider-man' => 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2651280/6fa28738ef8cde05390d3f0a9b942185b5763cbd/library_600x900.jpg?t=1763569811',
    'battlefield' => 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1517290/e68a8598b5c60d8188968f2da0da941f4834d5b2/library_600x900.jpg?t=1777324359',
    'assassin' => 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/3035570/60f638c4278782727586f112f9ef2e927c1463f2/library_600x900.jpg?t=1792777978',
    'far-cry-6' => 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2369390/library_600x900.jpg?t=1793372616',
    'rainbow' => 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/359550/5878a9291aaf2334e08424c6db8e9635d9fa05b4/library_capsule.jpg?t=1796294343',
    'counter-strike' => 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/730/library_600x900.jpg?t=1793054556',
    'stardew' => 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/413150/library_600x900.jpg?t=1786554168',
    'hades-ii' => 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1145350/2ba105370a00877459144db0dd68af5f2d338429/library_capsule.jpg?t=1779901265',
    'silksong' => 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1030300/93637c34351160eaa7d7ff0cce69cb4312abb819/library_capsule.jpg?t=1776125736',
    'palworld' => 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1623730/f85c38b444047c686d44eea5f649c9ae761fd06a/library_capsule.jpg?t=1796374668',
    'wukong' => 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2358720/library_600x900.jpg?t=1760601605',
    'helldivers' => 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/553850/8e19ddf4d639bfdd03f258279a74fd53d4d90adb/library_capsule.jpg?t=1796723888',
    'sea-of-thieves' => 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1172620/library_600x900.jpg?t=1793617680',
    'diablo' => 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2344520/94a971a57dbfc1a8d9ddcb3ec39cfd93e2418d23/library_capsule.jpg?t=1796148026',
    'black-ops-6' => 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/4384550/e88de53b958760b68c081ec3e2ee1ddea2b5ceb7/library_capsule.jpg?t=1783699904',
    'fc-26' => 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/3405690/3e62e7456809a5cf182104711ed7465762d3b5fb/library_capsule.jpg?t=1789751159',
    'football-manager' => 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/3551340/834e08ae1ca124e7c439f933ff2bf73e612664aa/library_capsule.jpg?t=1796038873',
];
$artFor = function (string $slug, string $category) use ($artwork): ?string {
    if ($category !== 'Game') {
        return null;
    }
    foreach ($artwork as $fragment => $url) {
        if (str_contains($slug, $fragment)) {
            return $url;
        }
    }
    return null;
};

// Homepage blocks: order and titles come from the database, not the frontend
$blocks = [
    ['banner', 'Featured', 1, '{}'],
    ['bestsellers', 'Bestsellers', 2, '{}'],
    ['search_tips', 'Search like a gamer', 3, '{"examples":["gta","cod","bg3","witchr","zelda","fc"]}'],
    ['deals', 'Top deals', 4, '{}'],
    ['new_releases', 'New releases', 5, '{}'],
    ['platform_picks', 'Best on Xbox', 6, '{"platform":"Xbox"}'],
];

/** Artwork and homepage layout are configuration: synced on every start, also on an already seeded database. */
function syncConfig(array $blocks, callable $artFor): void
{
    foreach (Db::all('SELECT id, slug, category FROM products') as $p) {
        Db::exec('UPDATE products SET image_url = ? WHERE id = ?', [$artFor($p['slug'], $p['category']), $p['id']]);
    }
    // Rewritten only when the layout changed, so block ids (used in cached URLs) stay stable
    $current = array_map(fn ($b) => [$b['block_type'], $b['title'], (int) $b['position'], json_encode(json_decode($b['config'], true))],
        Db::all('SELECT block_type, title, position, config FROM home_blocks ORDER BY position'));
    $wanted = array_map(fn ($b) => [$b[0], $b[1], $b[2], json_encode(json_decode($b[3], true))], $blocks);
    if ($current === $wanted) {
        return;
    }
    Db::exec('DELETE FROM home_blocks');
    foreach ($blocks as [$type, $title, $pos, $config]) {
        Db::exec('INSERT INTO home_blocks (block_type, title, position, config) VALUES (?, ?, ?, ?::jsonb)', [$type, $title, $pos, $config]);
    }
}

if ((int) Db::one('SELECT count(*) AS c FROM products')['c'] > 0) {
    syncConfig($blocks, $artFor);
    echo "Already seeded; artwork and homepage blocks synced. Use --fresh to reseed.\n";
    exit(0);
}

mt_srand(2027); // deterministic demo data

// title, platform, region, category, genre, year, rating, base price €
$products = [
    ['Cyberpunk 2077', 'Steam', 'GLOBAL', 'Game', 'RPG', 2020, 4.6, 29.99],
    ['The Witcher 3: Wild Hunt GOTY', 'Steam', 'GLOBAL', 'Game', 'RPG', 2016, 4.9, 39.99],
    ['Elden Ring', 'Steam', 'EUROPE', 'Game', 'RPG', 2022, 4.8, 59.99],
    ['Baldur\'s Gate 3', 'Steam', 'GLOBAL', 'Game', 'RPG', 2023, 4.9, 59.99],
    ['Red Dead Redemption 2', 'Rockstar', 'GLOBAL', 'Game', 'Action', 2019, 4.8, 59.99],
    ['Grand Theft Auto V Premium Edition', 'Rockstar', 'GLOBAL', 'Game', 'Action', 2015, 4.7, 29.99],
    ['Hogwarts Legacy', 'Steam', 'EUROPE', 'Game', 'Action', 2023, 4.5, 59.99],
    ['Starfield', 'Xbox', 'GLOBAL', 'Game', 'RPG', 2023, 4.0, 69.99],
    ['Forza Horizon 5', 'Xbox', 'GLOBAL', 'Game', 'Racing', 2021, 4.7, 59.99],
    ['Halo Infinite', 'Xbox', 'GLOBAL', 'Game', 'Shooter', 2021, 4.2, 39.99],
    ['Xbox Game Pass Ultimate 3 Months', 'Xbox', 'EUROPE', 'Subscription', 'Subscription', 2025, 4.8, 44.99],
    ['Xbox Gift Card 25 EUR', 'Xbox', 'EUROPE', 'Gift card', 'Gift card', 2025, 4.9, 25.00],
    ['God of War Ragnarök', 'PlayStation', 'EUROPE', 'Game', 'Action', 2022, 4.9, 69.99],
    ['Marvel\'s Spider-Man 2', 'PlayStation', 'EUROPE', 'Game', 'Action', 2023, 4.7, 69.99],
    ['Gran Turismo 7', 'PlayStation', 'EUROPE', 'Game', 'Racing', 2022, 4.5, 59.99],
    ['PlayStation Plus Essential 12 Months', 'PlayStation', 'EUROPE', 'Subscription', 'Subscription', 2025, 4.8, 71.99],
    ['PlayStation Store Gift Card 50 EUR', 'PlayStation', 'EUROPE', 'Gift card', 'Gift card', 2025, 4.9, 50.00],
    ['The Legend of Zelda: Tears of the Kingdom', 'Nintendo', 'EUROPE', 'Game', 'Adventure', 2023, 4.9, 69.99],
    ['Mario Kart 8 Deluxe', 'Nintendo', 'EUROPE', 'Game', 'Racing', 2017, 4.8, 59.99],
    ['Animal Crossing: New Horizons', 'Nintendo', 'EUROPE', 'Game', 'Simulation', 2020, 4.7, 59.99],
    ['Nintendo eShop Card 25 EUR', 'Nintendo', 'EUROPE', 'Gift card', 'Gift card', 2025, 4.9, 25.00],
    ['EA SPORTS FC 26', 'EA App', 'GLOBAL', 'Game', 'Sports', 2025, 4.1, 69.99],
    ['Battlefield 2042', 'EA App', 'GLOBAL', 'Game', 'Shooter', 2021, 3.6, 59.99],
    ['The Sims 4 Cats & Dogs DLC', 'EA App', 'GLOBAL', 'DLC', 'Simulation', 2017, 4.4, 39.99],
    ['Assassin\'s Creed Mirage', 'Ubisoft Connect', 'EUROPE', 'Game', 'Action', 2023, 4.3, 49.99],
    ['Far Cry 6', 'Ubisoft Connect', 'EUROPE', 'Game', 'Shooter', 2021, 4.0, 59.99],
    ['Rainbow Six Siege Deluxe', 'Ubisoft Connect', 'GLOBAL', 'Game', 'Shooter', 2015, 4.2, 29.99],
    ['Counter-Strike 2 Prime Status', 'Steam', 'GLOBAL', 'DLC', 'Shooter', 2023, 4.4, 14.99],
    ['Steam Gift Card 20 EUR', 'Steam', 'EUROPE', 'Gift card', 'Gift card', 2025, 4.9, 20.00],
    ['Stardew Valley', 'Steam', 'GLOBAL', 'Game', 'Simulation', 2016, 4.9, 13.99],
    ['Hades II', 'Steam', 'GLOBAL', 'Game', 'Action', 2025, 4.8, 29.99],
    ['Hollow Knight: Silksong', 'Steam', 'GLOBAL', 'Game', 'Adventure', 2025, 4.8, 19.99],
    ['Palworld', 'Steam', 'GLOBAL', 'Game', 'Adventure', 2024, 4.3, 28.99],
    ['Black Myth: Wukong', 'Steam', 'GLOBAL', 'Game', 'Action', 2024, 4.6, 59.99],
    ['Helldivers 2', 'Steam', 'GLOBAL', 'Game', 'Shooter', 2024, 4.5, 39.99],
    ['Minecraft Java & Bedrock Edition', 'Minecraft', 'GLOBAL', 'Game', 'Simulation', 2011, 4.8, 29.99],
    ['Football Manager 2026', 'Steam', 'EUROPE', 'Game', 'Sports', 2025, 4.2, 59.99],
    ['Diablo IV', 'Battle.net', 'GLOBAL', 'Game', 'RPG', 2023, 4.1, 69.99],
    ['Call of Duty: Black Ops 6', 'Battle.net', 'GLOBAL', 'Game', 'Shooter', 2024, 4.0, 69.99],
    ['Sea of Thieves', 'Xbox', 'GLOBAL', 'Game', 'Adventure', 2018, 4.4, 39.99],
];

$aliases = [
    'Grand Theft Auto V Premium Edition' => 'gta gta5 gtav gta 5',
    'Red Dead Redemption 2' => 'rdr2 rdr 2',
    'Counter-Strike 2 Prime Status' => 'cs2 cs go csgo counter strike',
    "Baldur's Gate 3" => 'bg3 baldurs gate',
    'Call of Duty: Black Ops 6' => 'cod bo6 black ops',
    'EA SPORTS FC 26' => 'fifa fc26 fc 26',
    'The Legend of Zelda: Tears of the Kingdom' => 'totk zelda',
    'The Witcher 3: Wild Hunt GOTY' => 'witcher 3 tw3',
    'Xbox Game Pass Ultimate 3 Months' => 'gamepass gpu game pass',
    'PlayStation Plus Essential 12 Months' => 'ps plus psn',
    'Football Manager 2026' => 'fm26 fm 2026',
    "Marvel's Spider-Man 2" => 'spiderman spider man',
];

$sellers = [
    ['KeyKingdom', 99.4, 182340], ['PixelVault', 98.7, 95410], ['NordKeys', 99.1, 64220],
    ['GameHarbor', 97.9, 41870], ['BalticPlay', 98.9, 23950], ['LootLane', 96.8, 12730],
    ['CodeCrate', 99.6, 210500], ['RapidKeys', 97.2, 8840],
];

$descriptions = [
    'RPG' => 'A vast role-playing adventure with deep character builds, branching quests and a world that reacts to your choices.',
    'Action' => 'Fast, cinematic action with tight combat, memorable set pieces and a story that keeps you moving.',
    'Shooter' => 'Precise gunplay, team tactics and modes for every play style — solo, co-op and competitive.',
    'Racing' => 'Hundreds of cars, beautiful tracks and handling that rewards skill, from casual to simulation.',
    'Adventure' => 'Explore, solve puzzles and uncover secrets in a hand-crafted world full of surprises.',
    'Simulation' => 'Build, create and relax at your own pace — a game you can come back to for years.',
    'Sports' => 'Authentic teams, real competitions and modes that let you play, manage and build your dream squad.',
    'Subscription' => 'Instant access to a large and growing library of games, online play and member discounts.',
    'Gift card' => 'Top up your wallet instantly and choose any game, add-on or subscription you like.',
];

$pdo->beginTransaction();

$sellerIds = [];
foreach ($sellers as [$name, $rating, $sales]) {
    $sellerIds[] = (int) Db::one('INSERT INTO sellers (name, rating, sales_count) VALUES (?, ?, ?) RETURNING id', [$name, $rating, $sales])['id'];
}

$productIds = [];
foreach ($products as $i => [$title, $platform, $region, $category, $genre, $year, $rating, $base]) {
    $slug = trim(preg_replace('/[^a-z0-9]+/', '-', strtolower(iconv('UTF-8', 'ASCII//TRANSLIT', $title))), '-');
    $hue = (crc32($slug) % 360);
    $pid = (int) Db::one(
        'INSERT INTO products (slug, title, keywords, platform, region, category, genre, description, cover_url, image_url, release_year, rating)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id',
        [$slug, $title, $aliases[$title] ?? '', $platform, $region, $category, $genre, $descriptions[$genre], "gradient:$hue", $artFor($slug, $category), $year, $rating]
    )['id'];
    $productIds[$slug] = $pid;

    // 2–5 sellers per product, each with its own price and stock
    $shuffled = $sellerIds;
    shuffle($shuffled);
    $offerCount = mt_rand(2, 5);
    $isCard = in_array($category, ['Gift card'], true);
    for ($s = 0; $s < $offerCount; $s++) {
        $factor = $isCard ? mt_rand(93, 99) / 100 : mt_rand(35, 92) / 100;
        $price = (int) round($base * $factor * 100) - 1;
        $orig = mt_rand(0, 2) > 0 ? (int) round($base * 100) : null;
        $offerId = (int) Db::one(
            'INSERT INTO offers (product_id, seller_id, price_cents, original_price_cents) VALUES (?, ?, ?, ?) RETURNING id',
            [$pid, $shuffled[$s], max(99, $price), $orig !== null && $orig > $price ? $orig : null]
        )['id'];
        // Some offers are sold out to show stock handling; one product is sold out everywhere
        $stock = mt_rand(0, 9) === 0 ? 0 : mt_rand(3, 12);
        if ($title === 'Football Manager 2026') {
            $stock = 0;
        }
        for ($k = 0; $k < $stock; $k++) {
            $key = implode('-', array_map(fn () => strtoupper(substr(bin2hex(random_bytes(3)), 0, 5)), range(1, 3)));
            [$c, $n] = KeyVault::encrypt($key);
            Db::exec('INSERT INTO game_keys (offer_id, key_ciphertext, key_nonce) VALUES (?, ?, ?)', [$offerId, $c, $n]);
        }
    }
}


// Banners hold no prices: the API adds the live "from" price, so the copy can never go stale.
$banners = [
    // headline, subline, call to action, product slug (or null), store link (or null), hue
    ["Baldur's Gate 3", 'The RPG everyone is still talking about', 'Compare offers', 'baldur-s-gate-3', null, 'gradient:265'],
    ['Top deals', 'The biggest discounts from every seller, in one list', 'See all deals', null, '/store?sort=discount', 'gradient:200'],
    ['Game Pass Ultimate', 'Hundreds of games, one subscription', 'Compare offers', 'xbox-game-pass-ultimate-3-months', null, 'gradient:120'],
];
foreach ($banners as $i => [$headline, $sub, $cta, $slug, $link, $img]) {
    Db::exec('INSERT INTO banners (headline, subline, cta_label, product_id, link_url, image_url, position) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [$headline, $sub, $cta, $slug ? $productIds[$slug] : null, $link, $img, $i + 1]);
}

syncConfig($blocks, $artFor);
$pdo->commit();

$counts = Db::one('SELECT (SELECT count(*) FROM products) p, (SELECT count(*) FROM offers) o, (SELECT count(*) FROM game_keys) k');
echo "Seeded {$counts['p']} products, {$counts['o']} offers, {$counts['k']} encrypted keys.\n";
