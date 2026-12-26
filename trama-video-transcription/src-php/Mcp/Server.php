<?php
declare(strict_types=1);
namespace Trama\Mcp;

final class Server
{
    public const URI = 'ui://trama/transcription-v5.html';
    private const PREVIOUS_URIS = [
        'ui://trama/transcription-v1.html',
        'ui://trama/transcription-v2.html',
        'ui://trama/transcription-v3.html',
        'ui://trama/transcription-v4.html',
    ];
    public const MIME = 'text/html;profile=mcp-app';
    public const MAX_BODY = 65536;
    public const LEGACY_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26'];
    public const VERSION = '2026-07-28';
    private const INFO = ['name'=>'trama', 'title'=>'Trama', 'version'=>'1.4.0', 'websiteUrl'=>OriginPolicy::SITE];
    private const INSTRUCTIONS = 'Open the transcription panel when users want to transcribe audio or video. Never ask for an API key in chat. The panel uses Gemini Helium with Interactions. Files are selected and keys entered privately in the panel; only explicitly shared transcript data is added to model context. The full web app retains editing, Google Drive and Docs.';

    private static function capabilities(): array
    {
        return ['tools'=>(object)[], 'resources'=>(object)[]];
    }

    public static function tools(): array
    {
        $schema = ['type'=>'object', 'properties'=>(object)[], 'additionalProperties'=>false];
        return [
            ['name'=>'transcribe_with_gemini', 'title'=>'Transcribe with Trama',
                'description'=>'Open the interactive Trama panel. The user selects a local media file and enters their own Gemini API key privately, then explicitly starts transcription. No file or API key is accepted as tool arguments.',
                'inputSchema'=>$schema, 'annotations'=>['readOnlyHint'=>true,'destructiveHint'=>false,'openWorldHint'=>false],
                '_meta'=>['ui'=>['resourceUri'=>self::URI], 'openai/outputTemplate'=>self::URI]],
        ];
    }

    private static function widget(string $uri): array
    {
        $path = __DIR__.'/widget.js';
        if (!is_file($path)) $path = __DIR__.'/../../dist/mcp/widget.js';
        $script = is_file($path) ? file_get_contents($path) : false;
        $html = file_get_contents(__DIR__.'/widget.html');
        if ($script === false || $html === false) throw new \RuntimeException('Widget build unavailable.');
        // Inline only the trusted bundled code. Prevent a literal closing script tag.
        $script = str_ireplace('</script', '<\/script', $script);
        $html = str_replace('<!-- TRAMA_WIDGET_SCRIPT -->', '<script>'.$script.'</script>', $html);
        $csp = ['connectDomains'=>[OriginPolicy::SITE], 'resourceDomains'=>[]];
        return ['contents'=>[[
            'uri'=>$uri, 'mimeType'=>self::MIME, 'text'=>$html,
            '_meta'=>['ui'=>['csp'=>$csp, 'prefersBorder'=>true],
                'openai/widgetCSP'=>['connect_domains'=>[OriginPolicy::SITE], 'resource_domains'=>[], 'redirect_domains'=>[OriginPolicy::SITE]],
                'openai/widgetPrefersBorder'=>true, 'openai/widgetDescription'=>'Trama private BYOK media transcription panel.'],
        ]]];
    }

    public static function error(mixed $id, int $code, string $message): array
    {
        return ['jsonrpc'=>'2.0','id'=>$id,'error'=>['code'=>$code,'message'=>$message]];
    }

    /** One JSON-RPC exchange. Null means a notification (HTTP 202, no body). */
    public static function dispatch(string $body): ?array
    {
        try { $request = json_decode($body, false, 64, JSON_THROW_ON_ERROR); }
        catch (\JsonException) { return self::error(null,-32700,'Parse error'); }
        if (!is_object($request) || ($request->jsonrpc ?? '') !== '2.0' || !is_string($request->method ?? null)
            || (property_exists($request,'id') && !is_string($request->id) && !is_int($request->id))) {
            return self::error(null,-32600,'Invalid request');
        }
        if (!property_exists($request,'id')) return null;
        $id = $request->id;
        $params = $request->params ?? (object)[];
        if (!is_object($params)) return self::error($id,-32602,'Invalid parameters');
        $method = $request->method;
        try {
            switch ($method) {
                case 'initialize':
                    if (!is_string($params->protocolVersion ?? null)) return self::error($id,-32602,'Missing protocolVersion');
                    $version = in_array($params->protocolVersion,self::LEGACY_VERSIONS,true)
                        ? $params->protocolVersion : self::LEGACY_VERSIONS[0];
                    $result = ['protocolVersion'=>$version,'capabilities'=>self::capabilities(),
                        'serverInfo'=>self::INFO,'instructions'=>self::INSTRUCTIONS];
                    break;
                case 'server/discover':
                    $result = ['supportedVersions'=>[self::VERSION, ...self::LEGACY_VERSIONS],
                        'capabilities'=>self::capabilities(), 'instructions'=>self::INSTRUCTIONS,
                        'ttlMs'=>0,'cacheScope'=>'private','resultType'=>'complete'];
                    break;
                case 'ping': $result = (object)[]; break;
                case 'tools/list': $result = ['tools'=>self::tools()]; break;
                case 'resources/list':
                    $result = ['resources'=>[['uri'=>self::URI,'name'=>'Trama transcription panel','mimeType'=>self::MIME]]]; break;
                case 'resources/templates/list': $result = ['resourceTemplates'=>[]]; break;
                case 'resources/read':
                    $uri = $params->uri ?? null;
                    if ($uri !== self::URI && !in_array($uri, self::PREVIOUS_URIS, true)) return self::error($id,-32602,'Unknown resource');
                    // Older hosts may retain the original tool descriptor. Serve the
                    // current panel under the requested legacy URI as well.
                    $result = self::widget($uri); break;
                case 'tools/call':
                    $arguments = $params->arguments ?? (object)[];
                    if (!is_object($arguments) || count(get_object_vars($arguments)) !== 0) {
                        return self::error($id,-32602,'No tool arguments are accepted. Enter credentials only in the private panel.');
                    }
                    if (in_array($params->name ?? null, ['transcribe_with_gemini', 'open_transcription'], true)) {
                        $result = ['content'=>[['type'=>'text','text'=>'Open the Trama panel to choose a local file, transcribe it, and download Word, TXT or JSON. If the panel is not supported, open '.OriginPolicy::SITE.'. No API key is needed in chat.']]];
                    } else return self::error($id,-32602,'Unknown tool');
                    break;
                default: return self::error($id,-32601,'Method not found');
            }
            // Content remains static; this stamp also supports modern sessionless clients.
            if ($method === 'server/discover' || ($params->_meta->{'io.modelcontextprotocol/protocolVersion'} ?? null) === self::VERSION) {
                $result = (array)$result;
                $result['_meta'] = ['io.modelcontextprotocol/serverInfo'=>self::INFO];
                if (in_array($method, ['tools/list','resources/list','resources/templates/list','resources/read'],true)) {
                    $result += ['ttlMs'=>0,'cacheScope'=>'private','resultType'=>'complete'];
                } elseif ($method === 'tools/call') {
                    $result += ['resultType'=>'complete','isError'=>false];
                }
            }
            return ['jsonrpc'=>'2.0','id'=>$id,'result'=>$result];
        } catch (\Throwable) { return self::error($id,-32603,'Internal server error'); }
    }
}
