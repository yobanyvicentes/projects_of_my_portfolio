<?php
declare(strict_types=1);
require_once __DIR__.'/../src-php/bootstrap.php';
require_once __DIR__.'/../src-php/Mcp/OriginPolicy.php';
\Trama\Mcp\OriginPolicy::applyApiCors($_SERVER['REQUEST_METHOD'] ?? '', 'GET');
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');
if ($_SERVER['REQUEST_METHOD'] !== 'GET') {
    http_response_code(405);
    header('Allow: GET');
    echo '{"error":"Use GET."}';
    exit;
}
echo json_encode(['providers'=>\Trama\ProviderRegistry::catalog()], JSON_UNESCAPED_UNICODE);
