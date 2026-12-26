<?php
declare(strict_types=1);
use Trama\DriveRelayStore;
use Trama\Mcp\OriginPolicy;
require_once __DIR__.'/../src-php/DriveRelayStore.php';
require_once __DIR__.'/../src-php/Mcp/OriginPolicy.php';
OriginPolicy::applyApiCors($_SERVER['REQUEST_METHOD'] ?? '', 'POST');
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store, private');
header('X-Content-Type-Options: nosniff');
function relayResponse(int $status, array $body): never {
    http_response_code($status);
    echo json_encode($body, JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
}
if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') relayResponse(405, ['error'=>'Use POST.']);
$origin = $_SERVER['HTTP_ORIGIN'] ?? '';
if ($origin !== OriginPolicy::SITE && !OriginPolicy::allowsWidgetOrigin($origin)) relayResponse(403, ['error'=>'Origin denied.']);
if (!str_starts_with(strtolower($_SERVER['CONTENT_TYPE'] ?? ''), 'application/json')) relayResponse(415, ['error'=>'JSON required.']);
try {
    $raw = file_get_contents('php://input', false, null, 0, 16385);
    if (!is_string($raw) || strlen($raw) > 16384) throw new RuntimeException('Invalid request.', 400);
    $data = json_decode($raw, true);
    if (!is_array($data) || !is_string($data['flow'] ?? null)) throw new RuntimeException('Invalid request.', 400);
    $relay = new DriveRelayStore();
    $flow = $data['flow'];
    switch ($data['action'] ?? '') {
        case 'create':
            if (!is_string($data['spki'] ?? null)) throw new RuntimeException('Invalid key.', 400);
            $relay->create($flow, $data['spki']); relayResponse(201, ['ok'=>true]);
        case 'info': relayResponse(200, $relay->read($flow, true));
        case 'poll': relayResponse(200, $relay->read($flow, false));
        case 'send':
            if (!is_array($data['envelope'] ?? null)) throw new RuntimeException('Invalid envelope.', 400);
            $relay->send($flow, $data['envelope']); relayResponse(200, ['ok'=>true]);
        case 'delete': $relay->delete($flow); relayResponse(200, ['ok'=>true]);
        default: throw new RuntimeException('Invalid action.', 400);
    }
} catch (Throwable $e) {
    $status = $e->getCode();
    if ($status < 400 || $status > 599) $status = 503;
    relayResponse($status, ['error'=>$status === 410 ? 'Drive selection expired. Start again.' : 'Drive relay unavailable. Start again.']);
}
