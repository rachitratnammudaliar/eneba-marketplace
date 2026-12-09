<?php
declare(strict_types=1);

/**
 * Bootstrap: config, database connection, security headers, error handling.
 * Everything else lives in small classes under src/.
 */

spl_autoload_register(function (string $class): void {
    $file = __DIR__ . '/' . str_replace('\\', '/', preg_replace('/^App\\\\/', '', $class)) . '.php';
    if (is_file($file)) {
        require $file;
    }
});

// Local development: read backend/.env if it exists (production uses real env vars)
$envFile = dirname(__DIR__) . '/.env';
if (is_file($envFile)) {
    foreach (file($envFile, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) as $line) {
        if (str_starts_with(trim($line), '#') || !str_contains($line, '=')) {
            continue;
        }
        [$k, $v] = array_map('trim', explode('=', $line, 2));
        if (getenv($k) === false) {
            putenv("$k=$v");
        }
    }
}

// Never leak stack traces to the client
ini_set('display_errors', '0');
error_reporting(E_ALL);

set_exception_handler(function (Throwable $e): void {
    if ($e instanceof App\HttpError) {
        App\Http::json(['error' => $e->getMessage()], $e->status);
        return;
    }
    error_log('[unhandled] ' . $e::class . ': ' . $e->getMessage() . ' @ ' . $e->getFile() . ':' . $e->getLine());
    App\Http::json(['error' => 'Internal server error'], 500);
});
