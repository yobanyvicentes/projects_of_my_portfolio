<?php
declare(strict_types=1);
use Trama\RecoveryStore;
require_once __DIR__.'/../src-php/RecoveryStore.php';
require_once __DIR__.'/../src-php/Mcp/OriginPolicy.php';
\Trama\Mcp\OriginPolicy::applyApiCors($_SERVER['REQUEST_METHOD'] ?? '', 'POST');
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store, private');
header('X-Content-Type-Options: nosniff');
if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo '{"error":"Use POST."}';
    exit;
}
$token = $_SERVER['HTTP_X_TRAMA_RECOVERY_TOKEN'] ?? null;
if (!RecoveryStore::validToken($token)) {
    http_response_code(400);
    echo '{"error":"Invalid recovery token."}';
    exit;
}
$body = json_decode((string)file_get_contents('php://input', false, null, 0, 256), true);
$store = new RecoveryStore();
if (($body['action'] ?? '') === 'delete') {
    $store->delete($token);
    echo '{"ok":true}';
    exit;
}
if (($body['action'] ?? '') !== 'read') {
    http_response_code(400);
    echo '{"error":"Invalid recovery action."}';
    exit;
}
try {
    $result = $store->read($token);
    if ($result === null) {
        http_response_code(202);
        echo '{"pending":true}';
        exit;
    }
    echo json_encode($result, JSON_THROW_ON_ERROR | JSON_INVALID_UTF8_SUBSTITUTE);
} catch (Throwable) {
    http_response_code(503);
    echo '{"error":"Recovery unavailable."}';
}
