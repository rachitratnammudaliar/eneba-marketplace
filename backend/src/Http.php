<?php
declare(strict_types=1);

namespace App;

/** Request/response helpers, security headers, CORS and input validation. */
final class Http
{
    public static function securityHeaders(): void
    {
        header('X-Content-Type-Options: nosniff');
        header('X-Frame-Options: DENY');
        header('Referrer-Policy: strict-origin-when-cross-origin');
        header("Content-Security-Policy: default-src 'none'; frame-ancestors 'none'");
        header('Permissions-Policy: camera=(), microphone=(), geolocation=()');
        header('Cross-Origin-Resource-Policy: same-site');
        if (self::isHttps()) {
            header('Strict-Transport-Security: max-age=31536000; includeSubDomains');
        }
    }

    /** CORS: only the configured frontend origin may call the API with credentials. */
    public static function cors(): void
    {
        $allowed = array_filter(array_map('trim', explode(',', getenv('FRONTEND_ORIGIN') ?: 'http://localhost:5173')));
        $origin = $_SERVER['HTTP_ORIGIN'] ?? '';
        if ($origin !== '' && in_array($origin, $allowed, true)) {
            header("Access-Control-Allow-Origin: $origin");
            header('Access-Control-Allow-Credentials: true');
            header('Access-Control-Allow-Headers: Content-Type, X-CSRF-Token, Idempotency-Key');
            header('Access-Control-Allow-Methods: GET, POST, DELETE, OPTIONS');
            header('Vary: Origin');
        }
        if (($_SERVER['REQUEST_METHOD'] ?? '') === 'OPTIONS') {
            http_response_code(204);
            exit;
        }
    }

    public static function isHttps(): bool
    {
        return ($_SERVER['HTTPS'] ?? '') === 'on'
            || ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https';
    }

    public static function json(mixed $data, int $status = 200, array $headers = []): void
    {
        http_response_code($status);
        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: no-store');
        foreach ($headers as $k => $v) {
            header("$k: $v");
        }
        echo json_encode($data, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
    }

    /** Public, cacheable JSON (catalog and homepage blocks). */
    public static function publicJson(mixed $data, int $maxAge = 60): void
    {
        self::json($data, 200, ['Cache-Control' => "public, max-age=$maxAge"]);
    }

    /** JSON request body, max 32 KB, must be an object. */
    public static function body(): array
    {
        $raw = file_get_contents('php://input', false, null, 0, 32 * 1024 + 1);
        if ($raw === false || strlen($raw) > 32 * 1024) {
            throw new HttpError(413, 'Request body too large');
        }
        if ($raw === '') {
            return [];
        }
        $data = json_decode($raw, true);
        if (!is_array($data)) {
            throw new HttpError(400, 'Body must be a JSON object');
        }
        return $data;
    }

    public static function query(string $key, ?string $default = null): ?string
    {
        $v = $_GET[$key] ?? $default;
        return is_string($v) ? trim($v) : $default;
    }

    public static function intQuery(string $key, int $default, int $min, int $max): int
    {
        $v = filter_var($_GET[$key] ?? $default, FILTER_VALIDATE_INT);
        if ($v === false) {
            return $default;
        }
        return max($min, min($max, $v));
    }

    public static function clientIp(): string
    {
        // Behind Render's proxy the real client is the first X-Forwarded-For entry
        $fwd = $_SERVER['HTTP_X_FORWARDED_FOR'] ?? '';
        $ip = trim(explode(',', $fwd)[0] ?? '');
        if (filter_var($ip, FILTER_VALIDATE_IP)) {
            return $ip;
        }
        return $_SERVER['REMOTE_ADDR'] ?? '0.0.0.0';
    }
}
