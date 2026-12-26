<?php
declare(strict_types=1);
use Trama\ProviderRegistry;
use Trama\Http\AnalysisStream;
use Trama\Http\ProviderHttp;
use Trama\TranscriptNormalizer;

require_once __DIR__.'/../src-php/bootstrap.php';
require_once __DIR__.'/../src-php/RecoveryStore.php';
require_once __DIR__.'/../src-php/Mcp/OriginPolicy.php';
\Trama\Mcp\OriginPolicy::applyApiCors($_SERVER['REQUEST_METHOD'] ?? '', 'POST');

header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');
header('Cache-Control: no-store');
require_once __DIR__.'/../src-php/Http/AnalysisStream.php';
$stream = new AnalysisStream();
$requestId = bin2hex(random_bytes(8));
$startedAt = microtime(true);
$phase = 'validation';
$analysisStarted = false;
$responded = false;
$recoveryToken = null;
header('X-Trama-Request-Id: '.$requestId);

function response(int $status, array $body): never
{
    global $stream, $requestId, $startedAt, $phase, $analysisStarted, $responded, $recoveryToken;
    $responded = true;
    $recoveryPayload = \Trama\RecoveryStore::responsePayload($status, $body, $analysisStarted);
    if ($recoveryToken !== null && $recoveryPayload !== null) {
        try {
            (new \Trama\RecoveryStore())->save($recoveryToken, $status, $recoveryPayload);
            error_log(sprintf('[Trama] request=%s phase=recovery event=saved', $requestId));
        } catch (Throwable) {
            error_log(sprintf('[Trama] request=%s phase=recovery event=save_failed', $requestId));
        }
    }
    if ($status >= 400 && $_SERVER['REQUEST_METHOD'] === 'POST') {
        // Keep diagnostics deliberately free of media names, tokens and provider bodies.
        error_log(sprintf('[Trama] request=%s status=%d phase=%s elapsed_ms=%d',
            $requestId, $status, $phase, (int)((microtime(true) - $startedAt) * 1000)));
        $body['request_id'] = $requestId;
    }
    if ($analysisStarted && $status < 400) {
        error_log(sprintf('[Trama] request=%s status=%d phase=%s elapsed_ms=%d connection_status=%d',
            $requestId, $status, $phase, (int)((microtime(true) - $startedAt) * 1000), connection_status()));
    }
    if ($stream->started()) {
        $stream->finish($status, $body);
        exit;
    }
    http_response_code($status);
    echo json_encode($body, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
}
if ($_SERVER['REQUEST_METHOD'] === 'GET' && ($_GET['health'] ?? '') === '1') response(200, ['ok'=>true]);
if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    header('Allow: POST');
    response(405, ['error'=>'Use POST.']);
}
if (!isset($_FILES['file'])) {
    if ((int)($_SERVER['CONTENT_LENGTH'] ?? 0) > 0 && empty($_POST)) {
        response(413, ['error'=>'Upload exceeds PHP post_max_size or was not received.']);
    }
    response(400, ['error'=>'Please attach a video or audio file.']);
}
$f = $_FILES['file'];
if (!is_array($f) || !is_int($f['error'] ?? null)) response(400, ['error'=>'Invalid upload.']);
if ($f['error'] !== UPLOAD_ERR_OK) {
    $status = in_array($f['error'], [UPLOAD_ERR_INI_SIZE, UPLOAD_ERR_FORM_SIZE], true) ? 413 : 400;
    response($status, ['error'=>'Could not receive media file. Check PHP upload limits.']);
}
try {
    $candidateToken = $_SERVER['HTTP_X_TRAMA_RECOVERY_TOKEN'] ?? null;
    if (\Trama\RecoveryStore::validToken($candidateToken)) $recoveryToken = $candidateToken;
    $providerId = is_string($_POST['provider'] ?? null) ? $_POST['provider'] : '';
    $model = is_string($_POST['model'] ?? null) ? $_POST['model'] : '';
    $geminiApi = $_POST['geminiApi'] ?? 'interactions';
    if ($providerId === 'gemini' && !in_array($geminiApi, ['interactions','generateContent'], true)) {
        throw new RuntimeException('Unsupported Gemini API.', 400);
    }
    $background = $providerId === 'gemini' && $geminiApi === 'interactions'
        && ($_POST['geminiBackgroundConsent'] ?? '') === 'true';
    $apiLabel = $providerId === 'gemini' ? $geminiApi : 'responses';
    $provider = ProviderRegistry::create($providerId, $model, new ProviderHttp(
        // Reserve time for normalization and recovery before the hosting worker expires.
        heartbeat: [$stream, 'heartbeat'], deadline: $startedAt + ($providerId === 'gemini' && (int)($f['size'] ?? 0) <= 12 * 1024 * 1024 ? 115 : 300),
        diagnostic: static function(string $operation, int $upstreamStatus, int $attempt, string $outcome, int $elapsedMs, array $summary = []) use ($requestId, $providerId, $model, $apiLabel): void {
            // The registry validated the provider and model before this callback
            // can run. Never log headers, URLs, file IDs or provider bodies.
            $errorType = $outcome === 'ok' ? 'none' : match ($upstreamStatus) {
                401, 403 => 'authentication', 404 => 'not_found', 413 => 'payload_too_large',
                429 => 'rate_limit', 500, 502, 503, 504 => 'upstream', default => $outcome,
            };
            error_log(sprintf('[Trama] request=%s provider=%s model=%s api=%s phase=%s http=%d attempt=%d error_type=%s outcome=%s elapsed_ms=%d upstream_status=%s reason=%s retry_after=%d',
                $requestId, $providerId, $model, $apiLabel, $operation, $upstreamStatus, $attempt, $errorType, $outcome, $elapsedMs, $summary['status'] ?? 'none',
                $summary['category'] ?? 'none', $summary['retry_after'] ?? 0));
        }
    ));
    $key = ProviderRegistry::validateKey($_SERVER['HTTP_X_TRAMA_API_KEY'] ?? null);
    require_once __DIR__.'/../src-php/config.php';
    $max = (int)(getenv('MAX_UPLOAD_BYTES') ?: 104857600);
    if ($max < 1) throw new RuntimeException('Invalid server upload limit.', 503);
    if (!is_string($f['tmp_name'] ?? null) || !is_uploaded_file($f['tmp_name'])) response(400, ['error'=>'Invalid uploaded file.']);
    $size = (int)($f['size'] ?? 0);
    if ($size < 1) response(400, ['error'=>'The selected file is empty.']);
    if ($size > $max) response(413, ['error'=>'The file exceeds the configured upload limit.']);
    $types = ['mp4'=>'video/mp4','webm'=>'video/webm','mov'=>'video/quicktime','m4v'=>'video/mp4',
        'mkv'=>'video/x-matroska','mp3'=>'audio/mpeg','wav'=>'audio/wav','m4a'=>'audio/mp4','ogg'=>'audio/ogg'];
    $name = basename(str_replace('\\', '/', (string)($f['name'] ?? '')));
    $ext = strtolower(pathinfo($name, PATHINFO_EXTENSION));
    if (!isset($types[$ext])) response(415, ['error'=>'Unsupported media extension.']);
    if (!extension_loaded('fileinfo')) throw new RuntimeException('PHP Fileinfo is required.', 503);
    $detected = (new finfo(FILEINFO_MIME_TYPE))->file($f['tmp_name']) ?: '';
    if (!str_starts_with($detected, 'video/') && !str_starts_with($detected, 'audio/')
        && !in_array($detected, ['application/octet-stream','application/ogg'], true)) {
        response(415, ['error'=>'The file does not appear to contain supported media.']);
    }
    // Use the extension mapping for consistent MIME values across Fileinfo versions.
    $mime = $types[$ext];
    $language = is_string($_POST['language'] ?? null) ? $_POST['language'] : 'en';
    if ($language !== 'auto' && !preg_match('/^[a-z]{2}(?:-[A-Z]{2})?$/D', $language)) $language = 'en';
    $sp = is_numeric($_POST['expectedSpeakers'] ?? null) ? (float)$_POST['expectedSpeakers'] : 0;
    $sp = $sp >= 0 && $sp <= 12 ? (int)round($sp) : 0;
    $pause = is_numeric($_POST['pauseThresholdMs'] ?? null) ? (float)$_POST['pauseThresholdMs'] : 500;
    $pause = $pause >= 200 && $pause <= 5000 ? (int)round($pause) : 500;
    $bytes = file_get_contents($f['tmp_name']);
    if ($bytes === false) throw new RuntimeException('Could not read uploaded file.', 500);
    // Continue the current request after a client disconnect when recovery is enabled.
    if ($recoveryToken !== null) ignore_user_abort(true);
    $phase = 'provider';
    $analysisStarted = true;
    error_log(sprintf('[Trama] request=%s provider=%s model=%s api=%s phase=provider event=started', $requestId, $providerId, $model, $apiLabel));
    register_shutdown_function(static function() use (&$responded, &$phase, $requestId, $startedAt, $recoveryToken): void {
        if ($responded) return;
        $last = error_get_last();
        $fatal = in_array($last['type'] ?? 0, [E_ERROR, E_PARSE, E_CORE_ERROR, E_COMPILE_ERROR, E_USER_ERROR], true);
        error_log(sprintf('[Trama] request=%s phase=%s event=terminated_without_result elapsed_ms=%d connection_status=%d fatal=%d',
            $requestId, $phase, (int)((microtime(true) - $startedAt) * 1000), connection_status(), (int)$fatal));
        if ($recoveryToken !== null) {
            try {
                $payload = \Trama\RecoveryStore::responsePayload(504, [], true);
                (new \Trama\RecoveryStore())->save($recoveryToken, 504, $payload);
                error_log(sprintf('[Trama] request=%s phase=recovery event=termination_saved', $requestId));
            } catch (Throwable) {
                error_log(sprintf('[Trama] request=%s phase=recovery event=termination_save_failed', $requestId));
            }
        }
    });
    if (str_contains($_SERVER['HTTP_ACCEPT'] ?? '', 'application/x-ndjson')) {
        $stream->start();
    }
    $raw = $provider->analyze($bytes, $mime, ['geminiApi'=>$geminiApi, 'geminiBackground'=>$background, 'retryGeminiCapacity'=>($_POST['retryGeminiCapacity'] ?? '') === 'true', 'language'=>$language, 'expectedSpeakers'=>$sp,
        'pauseThresholdMs'=>$pause, 'includeVisualAnnotations'=>($_POST['includeVisualAnnotations'] ?? 'true') !== 'false'], $key, $model);
    error_log(sprintf('[Trama] request=%s provider=%s model=%s api=%s phase=provider event=completed elapsed_ms=%d',
        $requestId, $providerId, $model, $apiLabel, (int)((microtime(true)-$startedAt)*1000)));
    if (isset($raw['_background_id'])) {
        response(200, ['background_id'=>$raw['_background_id'], 'background_file'=>$raw['_background_file'] ?? null]);
    }
    $phase = 'normalization';
    $document = TranscriptNormalizer::normalize($raw, ['source_filename'=>$name,'mime_type'=>$mime,
        'file_size_bytes'=>$size,'language'=>$language === 'auto' ? 'en' : $language,
        'model'=>$raw['_model'],'pause_threshold_ms'=>$pause]);
    response(200, ['transcript'=>$document, 'warnings'=>$raw['_warnings'] ?? []]);
} catch (\Trama\Providers\GeminiOutputException $e) {
    // Only the requesting client receives generated text. Never write it to logs.
    error_log(sprintf('[Trama] request=%s phase=output_parse output_bytes=%d text_parts=%d output_steps=%d json_error=%d',
        $requestId, $e->metadata['output_bytes'], $e->metadata['text_parts'],
        $e->metadata['output_steps'], $e->metadata['json_error']));
    $body = ['error'=>$e->getMessage()];
    if ($e->output !== '' && strlen($e->output) <= 2 * 1024 * 1024) $body['raw_output'] = $e->output;
    response(502, $body);
} catch (Throwable $e) {
    $status = $e->getCode();
    if ($status < 400 || $status > 599) $status = 502;
    response($status, ['error'=>$e instanceof RuntimeException ? $e->getMessage() : 'Could not complete transcription.']);
}
