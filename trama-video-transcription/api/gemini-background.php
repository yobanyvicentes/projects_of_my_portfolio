<?php
declare(strict_types=1);
use Trama\ProviderRegistry;
use Trama\TranscriptNormalizer;
use Trama\Http\ProviderHttp;
use Trama\Providers\GeminiInteractions;
use Trama\Providers\GeminiProvider;
use Trama\Providers\GeminiFiles;
use Trama\Providers\GeminiOutputException;

require_once __DIR__.'/../src-php/bootstrap.php';
require_once __DIR__.'/../src-php/Mcp/OriginPolicy.php';
\Trama\Mcp\OriginPolicy::applyApiCors($_SERVER['REQUEST_METHOD'] ?? '', 'POST');
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');
function finishBackground(int $status, array $body): never {
    http_response_code($status);
    echo json_encode($body, JSON_INVALID_UTF8_SUBSTITUTE | JSON_UNESCAPED_UNICODE);
    exit;
}
if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') finishBackground(405, ['error'=>'Use POST.']);
try {
    $key = ProviderRegistry::validateKey($_SERVER['HTTP_X_TRAMA_API_KEY'] ?? null);
    $data = json_decode((string)file_get_contents('php://input', false, null, 0, 4097), true);
    if (!is_array($data)) throw new RuntimeException('Invalid request.', 400);
    $model = $data['model'] ?? '';
    if (!is_string($model) || !isset(ProviderRegistry::catalog()['gemini']['models'][$model]))
        throw new RuntimeException('Unsupported model.', 400);
    $adapter = new GeminiInteractions(new ProviderHttp(deadline: microtime(true) + 45));
    $id = $data['id'] ?? null;
    if (($data['action'] ?? '') === 'delete') {
        $file = $data['file'] ?? null;
        if ($file !== null && (!is_string($file) || !preg_match('/^files\/[a-zA-Z0-9_-]+$/D', $file)))
            throw new RuntimeException('Invalid temporary file identifier.', 400);
        if ($file !== null) (new GeminiFiles(new ProviderHttp(deadline: microtime(true) + 45)))->deleteFile($file, $key);
        $adapter->deleteBackground($id, $key);
        finishBackground(200, ['ok'=>true]);
    }
    if (($data['action'] ?? '') !== 'poll') throw new RuntimeException('Invalid action.', 400);
    $meta = $data['metadata'] ?? [];
    if (!is_array($meta)) throw new RuntimeException('Invalid metadata.', 400);
    $mime = $meta['mime_type'] ?? '';
    $allowed = ['video/mp4','video/webm','video/quicktime','video/x-matroska','audio/mpeg','audio/wav','audio/mp4','audio/ogg'];
    if (!in_array($mime, $allowed, true)) throw new RuntimeException('Invalid media type.', 400);
    $raw = $adapter->pollBackground($id, $key);
    if ($raw === null) finishBackground(202, ['pending'=>true]);
    $audio = str_starts_with($mime, 'audio/');
    $raw = GeminiProvider::finishResult($raw, $model, ($meta['visual'] ?? true) === true, $audio);
    $name = is_string($meta['source_filename'] ?? null) ? basename(str_replace('\\', '/', $meta['source_filename'])) : 'media';
    $language = is_string($meta['language'] ?? null) && preg_match('/^[a-z]{2}(?:-[A-Z]{2})?$/D', $meta['language']) ? $meta['language'] : 'en';
    $pause = is_numeric($meta['pause_threshold_ms'] ?? null) ? (int)$meta['pause_threshold_ms'] : 500;
    $size = is_numeric($meta['file_size_bytes'] ?? null) ? (int)$meta['file_size_bytes'] : 0;
    $doc = TranscriptNormalizer::normalize($raw, ['source_filename'=>substr($name, 0, 255),
        'mime_type'=>$mime,'file_size_bytes'=>max(0, $size),'language'=>$language,'model'=>$model,
        'pause_threshold_ms'=>max(200, min(5000, $pause))]);
    finishBackground(200, ['transcript'=>$doc,'warnings'=>[]]);
} catch (GeminiOutputException $e) {
    $body = ['error'=>$e->getMessage()];
    if ($e->output !== '' && strlen($e->output) <= 2 * 1024 * 1024) $body['raw_output'] = $e->output;
    finishBackground(502, $body);
} catch (Throwable $e) {
    $status = $e->getCode();
    if ($status < 400 || $status > 599) $status = 502;
    finishBackground($status, ['error'=>$e instanceof RuntimeException ? $e->getMessage() : 'Background request failed.']);
}
