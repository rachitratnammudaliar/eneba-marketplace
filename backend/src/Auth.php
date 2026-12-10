<?php
declare(strict_types=1);

namespace App;

/**
 * Authentication with server-side sessions.
 *
 * - Passwords: Argon2id (password_hash), never stored or logged in plain text.
 * - Session cookie: 32 random bytes, HttpOnly + Secure + SameSite=Lax; the DB keeps only SHA-256(token),
 *   so a database leak does not leak usable sessions.
 * - CSRF: every state-changing request must send X-CSRF-Token matching the session's token,
 *   and its Origin must be our frontend.
 * - Brute force: max 5 failed logins per e-mail and 20 per IP in 15 minutes.
 */
final class Auth
{
    private const COOKIE = 'keynova_session';
    private const SESSION_TTL = 60 * 60 * 24 * 7; // 7 days
    private const MAX_FAILS_PER_EMAIL = 5;
    private const MAX_FAILS_PER_IP = 20;
    private const WINDOW_MINUTES = 15;

    private static ?array $current = null;
    private static bool $loaded = false;

    // ---------- Endpoints ----------

    public static function register(): void
    {
        $in = Http::body();
        $email = self::validEmail($in['email'] ?? null);
        $name = trim((string) ($in['displayName'] ?? ''));
        $password = (string) ($in['password'] ?? '');

        if (mb_strlen($name) < 2 || mb_strlen($name) > 40) {
            throw new HttpError(422, 'Display name must be 2–40 characters');
        }
        self::validatePassword($password);

        // Same response time and message whether or not the e-mail exists would be ideal for
        // enumeration; for sign-up we must tell the user, so we only rate-limit instead.
        self::throttle($email);

        $hash = password_hash($password, PASSWORD_ARGON2ID);
        try {
            $user = Db::one(
                'INSERT INTO users (email, display_name, password_hash) VALUES (?, ?, ?) RETURNING id, email, display_name',
                [$email, $name, $hash]
            );
        } catch (\PDOException $e) {
            if ($e->getCode() === '23505') {
                throw new HttpError(409, 'An account with this e-mail already exists');
            }
            throw $e;
        }
        $csrf = self::startSession((int) $user['id']);
        Http::json(['user' => self::publicUser($user), 'csrfToken' => $csrf], 201);
    }

    public static function login(): void
    {
        $in = Http::body();
        $email = self::validEmail($in['email'] ?? null);
        $password = (string) ($in['password'] ?? '');

        self::throttle($email);

        $user = Db::one('SELECT id, email, display_name, password_hash FROM users WHERE email = ?', [$email]);
        // Verify against a dummy hash when the user doesn't exist, so timing doesn't reveal which e-mails are registered
        $hash = $user['password_hash'] ?? password_hash('timing-equaliser', PASSWORD_ARGON2ID);
        $ok = password_verify($password, $hash) && $user !== null;

        Db::exec('INSERT INTO login_attempts (ip, email, succeeded) VALUES (?, ?, ?)', [Http::clientIp(), $email, $ok ? 'true' : 'false']);

        if (!$ok) {
            throw new HttpError(401, 'Wrong e-mail or password');
        }
        if (password_needs_rehash($user['password_hash'], PASSWORD_ARGON2ID)) {
            Db::exec('UPDATE users SET password_hash = ? WHERE id = ?', [password_hash($password, PASSWORD_ARGON2ID), $user['id']]);
        }
        // Rotate: a fresh session ID on every login prevents session fixation
        $csrf = self::startSession((int) $user['id']);
        Http::json(['user' => self::publicUser($user), 'csrfToken' => $csrf]);
    }

    public static function logout(): void
    {
        self::requireCsrf();
        $token = $_COOKIE[self::COOKIE] ?? '';
        if ($token !== '') {
            Db::exec('DELETE FROM sessions WHERE token_hash = ?', [self::hashToken($token)]);
        }
        self::setCookie('', time() - 3600);
        Http::json(['ok' => true]);
    }

    public static function me(): void
    {
        $s = self::session();
        if ($s === null) {
            Http::json(['user' => null, 'csrfToken' => null]);
            return;
        }
        Http::json(['user' => self::publicUser($s), 'csrfToken' => $s['csrf_token']]);
    }

    // ---------- Guards used by other endpoints ----------

    /** Returns the signed-in user or throws 401. */
    public static function requireUser(): array
    {
        $s = self::session();
        if ($s === null) {
            throw new HttpError(401, 'Please sign in');
        }
        return $s;
    }

    /** CSRF protection for POST/DELETE: Origin check + synchronizer token (constant-time compare). */
    public static function requireCsrf(): void
    {
        $allowed = array_filter(array_map('trim', explode(',', getenv('FRONTEND_ORIGIN') ?: 'http://localhost:5173')));
        $origin = $_SERVER['HTTP_ORIGIN'] ?? '';
        if ($origin !== '' && !in_array($origin, $allowed, true)) {
            throw new HttpError(403, 'Origin not allowed');
        }
        $s = self::session();
        $sent = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '';
        if ($s === null || $sent === '' || !hash_equals($s['csrf_token'], $sent)) {
            throw new HttpError(403, 'Invalid CSRF token');
        }
    }

    // ---------- Internals ----------

    private static function session(): ?array
    {
        if (self::$loaded) {
            return self::$current;
        }
        self::$loaded = true;
        $token = $_COOKIE[self::COOKIE] ?? '';
        if (!is_string($token) || !preg_match('/^[A-Za-z0-9_-]{43}$/', $token)) {
            return null;
        }
        self::$current = Db::one(
            'SELECT u.id, u.email, u.display_name, s.csrf_token
               FROM sessions s JOIN users u ON u.id = s.user_id
              WHERE s.token_hash = ? AND s.expires_at > now()',
            [self::hashToken($token)]
        );
        return self::$current;
    }

    private static function startSession(int $userId): string
    {
        $old = $_COOKIE[self::COOKIE] ?? '';
        if (is_string($old) && $old !== '') {
            Db::exec('DELETE FROM sessions WHERE token_hash = ?', [self::hashToken($old)]);
        }
        Db::exec('DELETE FROM sessions WHERE user_id = ? AND expires_at < now()', [$userId]);

        $token = self::b64url(random_bytes(32));
        $csrf = self::b64url(random_bytes(32));
        Db::exec(
            "INSERT INTO sessions (token_hash, user_id, csrf_token, expires_at) VALUES (?, ?, ?, now() + interval '7 days')",
            [self::hashToken($token), $userId, $csrf]
        );
        self::setCookie($token, time() + self::SESSION_TTL);
        self::$loaded = false;
        return $csrf;
    }

    private static function throttle(string $email): void
    {
        $since = sprintf("now() - interval '%d minutes'", self::WINDOW_MINUTES);
        $byEmail = (int) Db::one("SELECT count(*) AS c FROM login_attempts WHERE email = ? AND NOT succeeded AND attempted_at > $since", [$email])['c'];
        $byIp = (int) Db::one("SELECT count(*) AS c FROM login_attempts WHERE ip = ? AND NOT succeeded AND attempted_at > $since", [Http::clientIp()])['c'];
        if ($byEmail >= self::MAX_FAILS_PER_EMAIL || $byIp >= self::MAX_FAILS_PER_IP) {
            throw new HttpError(429, 'Too many failed attempts. Try again in 15 minutes.');
        }
    }

    private static function setCookie(string $value, int $expires): void
    {
        setcookie(self::COOKIE, $value, [
            'expires'  => $expires,
            'path'     => '/',
            'secure'   => Http::isHttps(),
            'httponly' => true,
            'samesite' => 'Lax',
        ]);
    }

    private static function validEmail(mixed $email): string
    {
        $email = is_string($email) ? trim($email) : '';
        if (strlen($email) > 254 || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
            throw new HttpError(422, 'Enter a valid e-mail address');
        }
        return mb_strtolower($email);
    }

    private static function validatePassword(string $p): void
    {
        if (strlen($p) < 8 || strlen($p) > 128) {
            throw new HttpError(422, 'Password must be 8–128 characters');
        }
        if (!preg_match('/[a-z]/', $p) || !preg_match('/[A-Z]/', $p) || !preg_match('/\d/', $p)) {
            throw new HttpError(422, 'Password needs an upper-case letter, a lower-case letter and a number');
        }
    }

    private static function hashToken(string $token): string
    {
        return hash('sha256', $token);
    }

    private static function b64url(string $bytes): string
    {
        return rtrim(strtr(base64_encode($bytes), '+/', '-_'), '=');
    }

    private static function publicUser(array $u): array
    {
        return ['id' => (int) $u['id'], 'email' => $u['email'], 'displayName' => $u['display_name']];
    }
}
