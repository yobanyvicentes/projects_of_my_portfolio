<?php
declare(strict_types=1);
namespace Trama\Http;

use Closure;
use RuntimeException;

final class ProviderHttp
{
    private Closure $transport;
    private Closure $wait;
    private ?Closure $heartbeat;
    private ?float $deadline;
    private ?Closure $diagnostic;

    public function __construct(?callable $transport = null, ?callable $wait = null, ?callable $heartbeat = null, ?float $deadline = null, ?callable $diagnostic = null)
    {
        $this->transport = Closure::fromCallable($transport ?? [$this, 'request']);
        $this->wait = Closure::fromCallable($wait ?? static fn(int $ms) => usleep($ms * 1000));
        $this->heartbeat = $heartbeat === null ? null : Closure::fromCallable($heartbeat);
        $this->deadline = $deadline;
        $this->diagnostic = $diagnostic === null ? null : Closure::fromCallable($diagnostic);
    }

    private function request(string $method, string $url, array $headers, mixed $body, int $timeout): array
    {
        if (!extension_loaded('curl')) throw new RuntimeException('PHP cURL is required.', 503);
        $ch = curl_init($url);
        if ($ch === false) throw new RuntimeException('Could not initialize provider request.', 502);
        try {
            $responseHeaders = [];
            $settings = [CURLOPT_HEADERFUNCTION=>static function($handle, string $line) use (&$responseHeaders): int {
                    $parts = explode(':', $line, 2);
                    if (count($parts) === 2) $responseHeaders[strtolower(trim($parts[0]))] = trim($parts[1]);
                    return strlen($line);
                }, CURLOPT_CUSTOMREQUEST=>$method, CURLOPT_HTTPHEADER=>$headers,
                CURLOPT_RETURNTRANSFER=>true, CURLOPT_CONNECTTIMEOUT=>20, CURLOPT_TIMEOUT=>$timeout,
                CURLOPT_FOLLOWLOCATION=>false, CURLOPT_PROTOCOLS=>CURLPROTO_HTTPS];
            if ($this->heartbeat !== null) {
                // cURL invokes this callback during upload, download and idle waits.
                $settings[CURLOPT_NOPROGRESS] = false;
                $settings[CURLOPT_XFERINFOFUNCTION] = function(): int {
                    ($this->heartbeat)();
                    return 0;
                };
            }
            if ($body !== null) $settings[CURLOPT_POSTFIELDS] = $body;
            if (!curl_setopt_array($ch, $settings)) throw new RuntimeException('Could not initialize provider request.', 502);
            $result = curl_exec($ch);
            $status = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
            if ($result === false) {
                $timeoutError = curl_errno($ch) === CURLE_OPERATION_TIMEDOUT;
                throw new RuntimeException($timeoutError
                    ? 'Provider timed out. The request may have been processed; check usage before retrying.'
                    : 'Could not reach the provider. Check usage before retrying.', $timeoutError ? 504 : 502);
            }
            return [$status, $result, $responseHeaders];
        } finally {
            curl_close($ch);
        }
    }

    /** Return only fixed labels. Provider messages may echo sensitive input. */
    public static function geminiErrorSummary(mixed $body, array $headers = []): array
    {
        $error = is_array($body) && is_array($body['error'] ?? null) ? $body['error'] : [];
        $status = $error['status'] ?? '';
        $allowed = ['UNAVAILABLE','RESOURCE_EXHAUSTED','INVALID_ARGUMENT','FAILED_PRECONDITION',
            'PERMISSION_DENIED','UNAUTHENTICATED','NOT_FOUND','INTERNAL','DEADLINE_EXCEEDED'];
        $status = is_string($status) && in_array($status, $allowed, true) ? $status : 'UNKNOWN';
        $message = is_string($error['message'] ?? null) ? strtolower(substr($error['message'], 0, 2048)) : '';
        $category = match (true) {
            (bool)preg_match('/overload|high demand|capacity|overloaded/', $message) => 'capacity',
            (bool)preg_match('/quota|rate.limit|resource.exhausted/', $message) => 'quota',
            (bool)preg_match('/too large|payload|request size|size limit/', $message) => 'payload_size',
            (bool)preg_match('/permission|api.key|unauthenticated|not authorized/', $message) => 'permissions',
            (bool)preg_match('/model.*(not found|not available|unsupported)/', $message) => 'model_availability',
            default => 'unclassified',
        };
        $retry = $headers['retry-after'] ?? '';
        $retry = is_string($retry) && preg_match('/^[0-9]{1,4}$/D', $retry) === 1 && (int)$retry <= 3600 ? (int)$retry : 0;
        return ['status'=>$status, 'category'=>$category, 'retry_after'=>$retry];
    }

    public function send(string $method, string $url, array $headers, mixed $body = null, int $timeout = 240, bool $rateRetry = false, ?array &$responseHeaders = null, string $operation = 'request', bool $capacityRetry = false): array
    {
        // Only fixed internal stage names can appear in user messages or logs.
        $labels = ['connection'=>'connection check','upload_session'=>'upload session','upload_media'=>'media upload',
            'file_processing'=>'media preparation','analysis'=>'transcript generation','cleanup'=>'temporary file cleanup','request'=>'provider request'];
        if (!isset($labels[$operation])) $operation = 'request';
        $label = $labels[$operation];
        $capacityRetried = false;
        for ($attempt = 0; ; $attempt++) {
            if ($this->heartbeat !== null) ($this->heartbeat)();
            $remaining = $timeout;
            // Bound all upload, poll and analysis calls together. Permit bounded
            // DELETE cleanup even when the work deadline has been exhausted.
            if ($this->deadline !== null && $method !== 'DELETE') {
                $remaining = min($timeout, (int)floor($this->deadline - microtime(true)));
                if ($remaining < 1) {
                    if ($this->diagnostic !== null) ($this->diagnostic)($operation, 0, $attempt + 1, 'deadline', 0);
                    throw new RuntimeException('Analysis exceeded the server time budget during '.$label.'. Check usage before retrying.', 504);
                }
            }
            $requestStarted = microtime(true);
            try {
                $reply = ($this->transport)($method, $url, $headers, $body, $remaining);
            } catch (RuntimeException $e) {
                if ($this->diagnostic !== null) ($this->diagnostic)($operation, 0, $attempt + 1,
                    $e->getCode() === 504 ? 'timeout' : 'transport', (int)((microtime(true)-$requestStarted)*1000));
                throw $e;
            }
            [$status, $raw] = $reply;
            $responseHeaders = $reply[2] ?? [];
            $json = json_decode((string)$raw, true);
            if ($status >= 200 && $status < 300) {
                if ($operation === 'analysis' && $this->diagnostic !== null) {
                    ($this->diagnostic)($operation, $status, $attempt + 1, 'ok', (int)((microtime(true)-$requestStarted)*1000));
                }
                return is_array($json) ? $json : [];
            }
            $summary = str_starts_with($url, 'https://generativelanguage.googleapis.com/')
                ? self::geminiErrorSummary($json, $responseHeaders) : [];
            $code = $json['error']['code'] ?? $json['error']['type'] ?? '';
            $code = is_string($code) ? strtolower($code) : '';
            // GET requests are read-only. Retrying a failed upload or generation
            // is unsafe when the upstream may already have processed it.
            $safeRetry = ($method === 'GET' && in_array($status, [500,502,503,504], true))
                || ($rateRetry && $status === 429 && in_array($code, ['rate_limit_exceeded','rate_limit_error'], true));
            $delay = 600 * (2 ** $attempt);
            // Replaying a generation requires explicit user consent.
            // Never replay timeouts, transport failures or unclassified 503s.
            $capacityDelay = $summary['retry_after'] ?? 0;
            $retryCapacity = $capacityRetry && !$capacityRetried && $method === 'POST'
                && $operation === 'analysis' && $status === 503
                && ($summary['category'] ?? '') === 'capacity'
                && $capacityDelay >= 1 && $capacityDelay <= 60
                // Leave at least 30 seconds for the second generation and 5 for returning the result.
                && ($this->deadline === null || $this->deadline - microtime(true) > $capacityDelay + 35);
            if ($retryCapacity) {
                $capacityRetried = true;
                if ($this->diagnostic !== null) ($this->diagnostic)($operation, $status, $attempt + 1,
                    'retry_capacity', (int)((microtime(true)-$requestStarted)*1000), $summary);
                for ($second = 0; $second < $capacityDelay; $second++) {
                    if ($this->heartbeat !== null) ($this->heartbeat)();
                    ($this->wait)(1000);
                }
                continue;
            }
            $willRetry = $safeRetry && $attempt < 2
                && ($this->deadline === null || $this->deadline - microtime(true) > 1 + $delay / 1000);
            if ($this->diagnostic !== null) ($this->diagnostic)($operation, $status, $attempt + 1, $willRetry ? 'retry' : 'rejected', (int)((microtime(true)-$requestStarted)*1000), $summary);
            if ($willRetry) {
                ($this->wait)($delay);
                continue;
            }
            if ($status === 401 || $status === 403) throw new RuntimeException('Provider rejected the API key or its permissions.', 401);
            if ($status === 404) throw new RuntimeException('The selected model or resource is unavailable for this key.', 422);
            if ($status === 429) throw new RuntimeException('Provider rate limit or quota reached.', 429);
            if ($status === 413) throw new RuntimeException('Media exceeds the provider request limit.', 413);
            if ($status >= 500) {
                $detail = $summary ? '; '.$summary['status'].'; '.$summary['category'] : '';
                $wait = ($summary['retry_after'] ?? 0) > 0 ? ' Suggested wait '.$summary['retry_after'].'s.' : '';
                throw new RuntimeException('Provider unavailable during '.$label.' (upstream HTTP '.$status.$detail.').'.$wait.' Check usage before retrying.', 503);
            }
            throw new RuntimeException('Provider could not process the request (HTTP '.$status.').', 502);
        }
    }
}
