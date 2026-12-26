<?php
declare(strict_types=1);
use Trama\Mcp\OriginPolicy;
use Trama\Mcp\Server;

require_once __DIR__.'/../src-php/bootstrap.php';
require_once __DIR__.'/../src-php/Mcp/OriginPolicy.php';
require_once __DIR__.'/../src-php/Mcp/Server.php';

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');
if (!OriginPolicy::allowsMcpOrigin($_SERVER['HTTP_ORIGIN'] ?? null)) {
    http_response_code(403); echo '{"error":"Origin not permitted"}'; exit;
}
if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    header('Allow: POST');
    http_response_code(405); echo '{"error":"Use MCP Streamable HTTP POST."}'; exit;
}
$version = $_SERVER['HTTP_MCP_PROTOCOL_VERSION'] ?? null;
if ($version !== null && !in_array($version,[Server::VERSION,...Server::LEGACY_VERSIONS],true)) {
    http_response_code(400); echo json_encode(Server::error(null,-32600,'Unsupported MCP protocol version')); exit;
}
if (!preg_match('~^application/json(?:\s*;|$)~i',$_SERVER['CONTENT_TYPE'] ?? '')) {
    http_response_code(415); echo '{"error":"Use application/json."}'; exit;
}
if ((int)($_SERVER['CONTENT_LENGTH'] ?? 0) > Server::MAX_BODY) {
    http_response_code(413); echo '{"error":"MCP request too large."}'; exit;
}
$body = file_get_contents('php://input', false, null, 0, Server::MAX_BODY+1);
if ($body === false || strlen($body)>Server::MAX_BODY) {
    http_response_code(413); echo '{"error":"MCP request too large."}'; exit;
}
$result = Server::dispatch($body);
if ($result === null) { http_response_code(202); exit; }
echo json_encode($result,JSON_THROW_ON_ERROR|JSON_UNESCAPED_UNICODE|JSON_INVALID_UTF8_SUBSTITUTE);
