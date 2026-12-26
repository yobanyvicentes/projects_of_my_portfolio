<?php
declare(strict_types=1);
require_once __DIR__.'/../src-php/bootstrap.php';
require_once __DIR__.'/../src-php/Mcp/OriginPolicy.php';
require_once __DIR__.'/../src-php/Mcp/Server.php';

use Trama\Mcp\OriginPolicy;
use Trama\Mcp\Server;

function mcpAssert(bool $condition, string $message): void {
    if (!$condition) throw new RuntimeException('MCP: '.$message);
}
function mcpCall(string $method, array $params = []): ?array {
    return Server::dispatch(json_encode(['jsonrpc'=>'2.0','id'=>17,'method'=>$method,'params'=>(object)$params], JSON_THROW_ON_ERROR));
}
$initialize = mcpCall('initialize',['protocolVersion'=>'2025-11-25']);
mcpAssert($initialize['id'] === 17 && $initialize['result']['protocolVersion'] === '2025-11-25','legacy handshake');
mcpAssert(mcpCall('server/discover')['result']['supportedVersions'][0] === Server::VERSION, 'stateless discovery');
mcpAssert(Server::dispatch('{"jsonrpc":"2.0","method":"notifications/initialized"}') === null,'notification no body');
mcpAssert(Server::dispatch('{')['error']['code'] === -32700,'parse error');
mcpAssert(Server::dispatch('[]')['error']['code'] === -32600,'invalid request');
mcpAssert(mcpCall('not/a/method')['error']['code'] === -32601,'unknown method');
$tools = mcpCall('tools/list')['result']['tools'];
mcpAssert(count($tools) === 1 && $tools[0]['name'] === 'transcribe_with_gemini' && $tools[0]['_meta']['ui']['resourceUri'] === Server::URI,'tool/resource mapping');
foreach ($tools as $tool) {
    mcpAssert($tool['inputSchema']['additionalProperties'] === false && count((array)$tool['inputSchema']['properties']) === 0,'no keys or media in tool arguments');
}
mcpAssert(mcpCall('tools/call',['name'=>'transcribe_with_gemini','arguments'=>(object)[]])['result']['content'][0]['type'] === 'text','panel open');
$fake = 'secret-unit-test-value-123';
$rejected = mcpCall('tools/call',['name'=>'open_transcription','arguments'=>['apiKey'=>$fake]]);
mcpAssert($rejected['error']['code'] === -32602 && !str_contains(json_encode($rejected),$fake),'reject and never echo key');
mcpAssert(mcpCall('resources/read',['uri'=>'https://evil.invalid'])['error']['code'] === -32602,'no arbitrary resource URLs');
mcpAssert(mcpCall('tools/call',['name'=>'list_transcription_models'])['error']['code'] === -32602,'model selection is not exposed');
$resource = mcpCall('resources/read',['uri'=>Server::URI])['result']['contents'][0];
mcpAssert(mcpCall('tools/call',['name'=>'open_transcription'])['result']['content'][0]['type'] === 'text','legacy tool call');
foreach (['ui://trama/transcription-v1.html', 'ui://trama/transcription-v2.html', 'ui://trama/transcription-v3.html', 'ui://trama/transcription-v4.html'] as $uri) {
    $legacy = mcpCall('resources/read',['uri'=>$uri])['result']['contents'][0];
    mcpAssert($legacy['uri'] === $uri && $legacy['text'] === $resource['text'], 'legacy resource returns current panel');
}
mcpAssert($resource['mimeType'] === Server::MIME && str_contains($resource['text'],'id="key"') && str_contains($resource['text'],'<script>') && !str_contains($resource['text'],'<!-- TRAMA_WIDGET_SCRIPT -->'),'compiled widget served');
foreach (['id="provider"', 'id="model"', 'id="gemini-api"', 'id="advanced"', 'id="drive-link"', 'id="drive-pick"', 'id="drive-cancel"'] as $setting) {
    mcpAssert(!str_contains($resource['text'], $setting), 'no configurable AI settings in panel');
}
mcpAssert($resource['_meta']['ui']['csp']['connectDomains'] === [OriginPolicy::SITE],'CSP permits Trama API only');
mcpAssert(!str_contains($resource['text'], '/api/drive-relay.php'), 'MCP does not initialize Drive relay');
mcpAssert(OriginPolicy::widgetOrigin() === 'https://mcp-endpoint-'.substr(hash('sha256',OriginPolicy::ENDPOINT),0,32).'.web-sandbox.oaiusercontent.com','exact registered widget origin');
mcpAssert(OriginPolicy::allowsWidgetOrigin(OriginPolicy::widgetOrigin()) && !OriginPolicy::allowsWidgetOrigin('https://evil.invalid') && !OriginPolicy::allowsWidgetOrigin(null),'narrow CORS');
mcpAssert(OriginPolicy::allowsMcpOrigin(null) && !OriginPolicy::allowsMcpOrigin('null') && !OriginPolicy::allowsMcpOrigin('https://evil.invalid'),'origin validation');
$modern = mcpCall('tools/list',['_meta'=>['io.modelcontextprotocol/protocolVersion'=>Server::VERSION]]);
mcpAssert($modern['result']['resultType'] === 'complete' && $modern['result']['ttlMs'] === 0,'modern list hints');
echo "MCP protocol, widget and origin policy tests passed.\n";
