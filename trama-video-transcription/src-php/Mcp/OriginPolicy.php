<?php
declare(strict_types=1);
namespace Trama\Mcp;

final class OriginPolicy
{
    public const SITE = 'https://trama.example';
    public const ENDPOINT = self::SITE.'/mcp';

    public static function widgetOrigin(): string
    {
        return 'https://mcp-endpoint-'.substr(hash('sha256', self::ENDPOINT), 0, 32).'.web-sandbox.oaiusercontent.com';
    }

    public static function allowsMcpOrigin(?string $origin): bool
    {
        return $origin === null || in_array($origin, [self::SITE, 'https://chatgpt.com', self::widgetOrigin()], true);
    }

    public static function allowsWidgetOrigin(?string $origin): bool
    {
        return $origin === self::widgetOrigin();
    }

    // Existing same-origin web requests are unchanged; only the exact registered
    // ChatGPT sandbox gets permission to read cross-origin API responses.
    public static function applyApiCors(string $method, string $allowedMethod): void
    {
        $origin = $_SERVER['HTTP_ORIGIN'] ?? null;
        header('Vary: Origin');
        if (self::allowsWidgetOrigin($origin)) {
            header('Access-Control-Allow-Origin: '.$origin);
            header('Access-Control-Expose-Headers: X-Trama-Request-Id');
            header('Access-Control-Allow-Methods: '.$allowedMethod.', OPTIONS');
            header('Access-Control-Allow-Headers: Content-Type, Accept, X-Trama-Api-Key, X-Trama-Recovery-Token');
            header('Access-Control-Max-Age: 600');
        }
        if ($method === 'OPTIONS') {
            $allowed = self::allowsWidgetOrigin($origin)
                && ($_SERVER['HTTP_ACCESS_CONTROL_REQUEST_METHOD'] ?? '') === $allowedMethod;
            http_response_code($allowed ? 204 : 403);
            exit;
        }
    }
}
