<?php
declare(strict_types=1);

namespace App;

/**
 * Fixed-window rate limiting per IP, stored in PostgreSQL so it works across server restarts
 * and multiple instances (no Redis needed on the free tier).
 */
final class RateLimit
{
    public static function hit(string $bucket, int $limit, int $windowSeconds): void
    {
        $window = intdiv(time(), $windowSeconds);
        $key = $bucket . ':' . Http::clientIp() . ':' . $window;
        $row = Db::one(
            "INSERT INTO rate_limits (key, hits, expires_at) VALUES (?, 1, now() + make_interval(secs => ?))
             ON CONFLICT (key) DO UPDATE SET hits = rate_limits.hits + 1
             RETURNING hits",
            [$key, $windowSeconds]
        );
        // Occasionally clean up old windows
        if (random_int(1, 200) === 1) {
            Db::exec('DELETE FROM rate_limits WHERE expires_at < now()');
        }
        if ((int) $row['hits'] > $limit) {
            header('Retry-After: ' . ($windowSeconds - time() % $windowSeconds));
            throw new HttpError(429, 'Too many requests. Please slow down.');
        }
    }
}
