<?php
declare(strict_types=1);
namespace Trama\Providers;

use Trama\Http\ProviderHttp;
use RuntimeException;
use Throwable;

final class GeminiFiles
{
    public function __construct(private ProviderHttp $http) {}

    public function deleteFile(string $name, string $key): void
    {
        $this->http->send('DELETE', 'https://generativelanguage.googleapis.com/v1beta/'.$name,
            ['x-goog-api-key: '.$key], null, 30, operation: 'cleanup');
    }

    public function uploadFile(string $bytes, string $mime, string $key): array
    {
        $base = 'https://generativelanguage.googleapis.com';
        $headers = ['x-goog-api-key: '.$key, 'Content-Type: application/json',
            'X-Goog-Upload-Protocol: resumable', 'X-Goog-Upload-Command: start',
            'X-Goog-Upload-Header-Content-Length: '.strlen($bytes), 'X-Goog-Upload-Header-Content-Type: '.$mime];
        $responseHeaders = [];
        $this->http->send('POST', $base.'/upload/v1beta/files', $headers,
            '{"file":{"display_name":"Trama temporary"}}', 30, false, $responseHeaders, operation: 'upload_session');
        $url = $responseHeaders['x-goog-upload-url'] ?? '';
        $parts = is_string($url) ? parse_url($url) : false;
        if (!$parts || ($parts['scheme'] ?? '') !== 'https' || ($parts['host'] ?? '') !== 'generativelanguage.googleapis.com'
            || !str_starts_with($parts['path'] ?? '', '/upload/') || isset($parts['user']) || isset($parts['port'])) {
            throw new RuntimeException('Google returned an invalid upload session.', 502);
        }
        $uploaded = $this->http->send('POST', $url, ['Content-Type: '.$mime,
            'X-Goog-Upload-Offset: 0', 'X-Goog-Upload-Command: upload, finalize'], $bytes, 120, operation: 'upload_media');
        $file = $uploaded['file'] ?? [];
        $name = $file['name'] ?? '';
        if (!is_string($name) || !preg_match('/^files\/[a-zA-Z0-9_-]+$/D', $name)) {
            throw new RuntimeException('Google returned an invalid file identifier. Check your Gemini files.', 502);
        }
        try {
            for ($attempt = 0; ($file['state'] ?? '') === 'PROCESSING' && $attempt < 30; $attempt++) {
                sleep(3);
                $file = $this->http->send('GET', $base.'/v1beta/'.$name, ['x-goog-api-key: '.$key], null, 20, operation: 'file_processing');
            }
            if (($file['state'] ?? '') !== 'ACTIVE') throw new RuntimeException('Google could not prepare the media in time.', 502);
            // Use a fixed Google URI derived from the validated file name.
            return [$name, $base.'/v1beta/'.$name];
        } catch (Throwable $e) {
            try { $this->deleteFile($name, $key); }
            catch (Throwable) { throw new RuntimeException('Google file processing and cleanup failed. Check your Gemini files.', 502); }
            throw $e;
        }
    }

}
