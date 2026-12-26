<?php
declare(strict_types=1);
namespace Trama;

use RuntimeException;
use Throwable;

/** Encrypted, short-lived results. The decryption capability is held by the client. */
final class RecoveryStore
{
    public const TTL = 900;
    private string $directory;

    public function __construct(?string $directory = null)
    {
        // The domain directory is outside public_html.
        $this->directory = $directory ?? dirname(__DIR__, 2).'/.trama-recovery';
    }

    /** Retain terminal analysis outcomes so interrupted clients can recover errors too. */
    public static function responsePayload(int $status, array $body, bool $analysisStarted): ?array
    {
        if (!$analysisStarted) return null;
        if (($status === 200 && isset($body['transcript'])) || isset($body['raw_output'])) return $body;
        if ($status >= 400 && $status <= 599) {
            // Do not persist arbitrary exception messages or provider response bodies.
            return ['error'=>'Analysis ended without a transcript (HTTP '.$status.'). Check provider usage before retrying.'];
        }
        return null;
    }

    public static function validToken(mixed $token): bool
    {
        return is_string($token) && preg_match('/\A[a-f0-9]{64}\z/D', $token) === 1;
    }

    private function path(string $token): string
    {
        if (!self::validToken($token)) throw new RuntimeException('Invalid recovery token.', 400);
        return $this->directory.'/'.hash('sha256', $token).'.enc';
    }

    private function ensureDirectory(): void
    {
        if (is_link($this->directory)) throw new RuntimeException('Invalid recovery directory.');
        if (!is_dir($this->directory) && !@mkdir($this->directory, 0700, true) && !is_dir($this->directory)) {
            throw new RuntimeException('Recovery storage unavailable.');
        }
        if (!is_writable($this->directory)) throw new RuntimeException('Recovery storage unavailable.');
    }

    public function save(string $token, int $status, array $payload): void
    {
        $path = $this->path($token);
        $this->ensureDirectory();
        $this->purge();
        $plain = json_encode(['status'=>$status, 'payload'=>$payload], JSON_THROW_ON_ERROR | JSON_INVALID_UTF8_SUBSTITUTE);
        if (strlen($plain) > 8 * 1024 * 1024) throw new RuntimeException('Result exceeds recovery limit.');
        $iv = random_bytes(12);
        $tag = '';
        $cipher = openssl_encrypt($plain, 'aes-256-gcm', hex2bin($token), OPENSSL_RAW_DATA, $iv, $tag, 'trama-recovery-v1', 16);
        if ($cipher === false || strlen($tag) !== 16) throw new RuntimeException('Recovery encryption failed.');
        $tmp = tempnam($this->directory, '.tmp-');
        if ($tmp === false) throw new RuntimeException('Recovery storage unavailable.');
        if (realpath(dirname($tmp)) !== realpath($this->directory)) {
            @unlink($tmp);
            throw new RuntimeException('Recovery storage unavailable.');
        }
        try {
            if (!chmod($tmp, 0600) || file_put_contents($tmp, "TR1".$iv.$tag.$cipher, LOCK_EX) === false
                || !rename($tmp, $path)) throw new RuntimeException('Recovery storage failed.');
        } finally {
            if (is_file($tmp)) @unlink($tmp);
        }
    }

    public function read(string $token): ?array
    {
        $path = $this->path($token);
        clearstatcache(true, $path);
        if (!is_file($path) || is_link($path)) return null;
        if (time() - (int)filemtime($path) >= self::TTL) {
            @unlink($path);
            return null;
        }
        $data = @file_get_contents($path);
        if (!is_string($data) || strlen($data) < 31 || substr($data, 0, 3) !== 'TR1') return null;
        $plain = openssl_decrypt(substr($data, 31), 'aes-256-gcm', hex2bin($token), OPENSSL_RAW_DATA,
            substr($data, 3, 12), substr($data, 15, 16), 'trama-recovery-v1');
        if ($plain === false) return null;
        $result = json_decode($plain, true);
        return is_array($result) ? $result : null;
    }

    public function delete(string $token): void
    {
        $path = $this->path($token);
        if (is_file($path) && !is_link($path)) @unlink($path);
    }

    public function purge(): int
    {
        if (!is_dir($this->directory) || is_link($this->directory)) return 0;
        $removed = 0;
        foreach (array_merge(glob($this->directory.'/*.enc') ?: [], glob($this->directory.'/.tmp-*') ?: []) as $file) {
            if (is_link($file) || !is_file($file)) continue;
            $modified = @filemtime($file);
            if ($modified !== false && time() - $modified >= self::TTL && @unlink($file)) $removed++;
        }
        return $removed;
    }
}
