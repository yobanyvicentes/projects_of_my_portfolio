<?php
declare(strict_types=1);
use Trama\ProviderRegistry;
require_once __DIR__.'/../src-php/bootstrap.php';
require_once __DIR__.'/../src-php/Mcp/OriginPolicy.php';
\Trama\Mcp\OriginPolicy::applyApiCors($_SERVER['REQUEST_METHOD'] ?? '', 'POST');
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');
function reply(int $status, array $body): never {
    http_response_code($status);
    echo json_encode($body, JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
}
if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    header('Allow: POST');
    reply(405, ['error'=>'Use POST.']);
}
try {
    $body = json_decode((string)file_get_contents('php://input', false, null, 0, 2049), true);
    if (!is_array($body) || !is_string($body['provider'] ?? null) || !is_string($body['model'] ?? null)) {
        reply(400, ['error'=>'Invalid provider selection.']);
    }
    $provider = ProviderRegistry::create($body['provider'], $body['model']);
    $key = ProviderRegistry::validateKey($_SERVER['HTTP_X_TRAMA_API_KEY'] ?? null);
    $provider->checkConnection($key, $body['model']);
    reply(200, ['ok'=>true]);
} catch (Throwable $e) {
    $status = $e->getCode();
    if ($status < 400 || $status > 599) $status = 502;
    reply($status, ['error'=>$e instanceof RuntimeException ? $e->getMessage() : 'Connection test failed.']);
}
