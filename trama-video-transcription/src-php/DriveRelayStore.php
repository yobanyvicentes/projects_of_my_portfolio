<?php
declare(strict_types=1);
namespace Trama;

use RuntimeException;

/** Short-lived, opaque ciphertext relay. The private key never leaves the MCP panel. */
final class DriveRelayStore
{
    public const TTL = 900;
    private string $directory;
    public function __construct(?string $directory = null) {
        $this->directory = $directory ?? dirname(__DIR__, 2).'/.trama-drive-relay';
    }
    private function path(string $flow): string {
        if (!preg_match('/^[a-f0-9]{64}$/D', $flow)) throw new RuntimeException('Invalid flow.', 400);
        return $this->directory.'/'.$flow.'.json';
    }
    private function ensure(): void {
        if (is_link($this->directory) || (!is_dir($this->directory) && !@mkdir($this->directory, 0700, true) && !is_dir($this->directory))
            || !is_writable($this->directory)) throw new RuntimeException('Relay unavailable.', 503);
    }
    public function create(string $flow, string $spki): void {
        $path = $this->path($flow);
        $der = base64_decode($spki, true);
        if ($der === false || strlen($der) < 200 || strlen($der) > 1000 || !hash_equals($flow, hash('sha256', $der)))
            throw new RuntimeException('Invalid public key.', 400);
        $this->ensure();
        $this->purge();
        if (count(glob($this->directory.'/*.json') ?: []) >= 500)
            throw new RuntimeException('Relay at capacity.', 503);
        $f = @fopen($path, 'x+b');
        if (!$f) throw new RuntimeException('Relay already exists or is unavailable.', 409);
        try {
            chmod($path, 0600);
            if (!flock($f, LOCK_EX) || fwrite($f, json_encode(['created'=>time(),'spki'=>$spki], JSON_THROW_ON_ERROR)) === false)
                throw new RuntimeException('Relay unavailable.', 503);
            fflush($f);
        } finally { fclose($f); }
    }
    private function load($f): array {
        rewind($f);
        $data = json_decode((string)stream_get_contents($f, 16385), true);
        if (!is_array($data) || !is_int($data['created'] ?? null) || time() - $data['created'] >= self::TTL)
            throw new RuntimeException('Drive selection expired. Start again.', 410);
        return $data;
    }
    public function read(string $flow, bool $publicOnly): array {
        $path = $this->path($flow);
        if (is_link($path) || !($f = @fopen($path, 'rb'))) throw new RuntimeException('Drive selection expired.', 410);
        try {
            if (!flock($f, LOCK_SH)) throw new RuntimeException('Relay unavailable.', 503);
            $data = $this->load($f);
            return $publicOnly ? ['spki'=>$data['spki']] : ['envelope'=>$data['envelope'] ?? null];
        } finally { fclose($f); }
    }
    public function send(string $flow, array $envelope): void {
        $valid = static function(mixed $s, int $min, int $max): bool {
            if (!is_string($s) || strlen($s) > 12000) return false;
            $b = base64_decode($s, true);
            return $b !== false && strlen($b) >= $min && strlen($b) <= $max;
        };
        if (!$valid($envelope['wrapped'] ?? null, 256, 512) || !$valid($envelope['iv'] ?? null, 12, 12)
            || !$valid($envelope['ciphertext'] ?? null, 16, 8192)) throw new RuntimeException('Invalid envelope.', 400);
        $path = $this->path($flow);
        if (is_link($path) || !($f = @fopen($path, 'r+b'))) throw new RuntimeException('Drive selection expired.', 410);
        try {
            if (!flock($f, LOCK_EX)) throw new RuntimeException('Relay unavailable.', 503);
            $data = $this->load($f);
            if (isset($data['envelope'])) throw new RuntimeException('Selection already submitted.', 409);
            $data['envelope'] = array_intersect_key($envelope, array_flip(['wrapped','iv','ciphertext']));
            $encoded = json_encode($data, JSON_THROW_ON_ERROR);
            rewind($f);
            if (fwrite($f, $encoded) !== strlen($encoded) || !ftruncate($f, strlen($encoded)))
                throw new RuntimeException('Relay unavailable.', 503);
            fflush($f);
        } finally { fclose($f); }
    }
    public function delete(string $flow): void {
        $path = $this->path($flow);
        if (is_file($path) && !is_link($path)) @unlink($path);
    }
    public function purge(): void {
        if (!is_dir($this->directory) || is_link($this->directory)) return;
        foreach (glob($this->directory.'/*.json') ?: [] as $file) {
            if (!is_link($file) && is_file($file) && time() - (int)filemtime($file) >= self::TTL) @unlink($file);
        }
    }
}
