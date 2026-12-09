<?php
declare(strict_types=1);

namespace App;

/**
 * Encrypts digital game keys at rest with libsodium secretbox (XSalsa20-Poly1305).
 * The 32-byte master key comes from the KEY_ENCRYPTION_KEY env var (base64) and never touches the database,
 * so a stolen DB dump contains no usable keys.
 */
final class KeyVault
{
    private static function masterKey(): string
    {
        $b64 = getenv('KEY_ENCRYPTION_KEY') ?: throw new \RuntimeException('KEY_ENCRYPTION_KEY is not set');
        $key = base64_decode($b64, true);
        if ($key === false || strlen($key) !== SODIUM_CRYPTO_SECRETBOX_KEYBYTES) {
            throw new \RuntimeException('KEY_ENCRYPTION_KEY must be 32 bytes, base64-encoded');
        }
        return $key;
    }

    /** @return array{0:string,1:string} [ciphertext_b64, nonce_b64] */
    public static function encrypt(string $plain): array
    {
        $nonce = random_bytes(SODIUM_CRYPTO_SECRETBOX_NONCEBYTES);
        $cipher = sodium_crypto_secretbox($plain, $nonce, self::masterKey());
        return [base64_encode($cipher), base64_encode($nonce)];
    }

    public static function decrypt(string $cipherB64, string $nonceB64): string
    {
        $plain = sodium_crypto_secretbox_open(base64_decode($cipherB64), base64_decode($nonceB64), self::masterKey());
        if ($plain === false) {
            throw new \RuntimeException('Key decryption failed');
        }
        return $plain;
    }
}
