<?php
declare(strict_types=1);
namespace Trama\Providers;

use RuntimeException;
use Trama\Http\ProviderHttp;

/** Carries only generated output for an optional client-side download. */
final class GeminiOutputException extends RuntimeException
{
    public function __construct(public readonly string $output, public readonly array $metadata)
    {
        parent::__construct('Gemini returned an invalid or incomplete transcript. Download the raw output if available before retrying.', 502);
    }
}

/** Stateless Gemini Interactions REST adapter. No provider-side storage. */
final class GeminiInteractions
{
    public function __construct(private ProviderHttp $http) {}

    private static function jsonSchema(mixed $value): mixed
    {
        if (!is_array($value)) return $value;
        foreach ($value as $key => $item) {
            $value[$key] = $key === 'type' && is_string($item)
                ? strtolower($item) : self::jsonSchema($item);
        }
        return $value;
    }

    private static function transcriptJson(string $text): ?array
    {
        $text = trim($text);
        if (str_starts_with($text, "\xEF\xBB\xBF")) $text = trim(substr($text, 3));
        // Some responses wrap otherwise valid JSON in a Markdown fence.
        if (preg_match('/\A' . chr(96) . '{3}(?:json)?\s*\R(.*?)\R?' . chr(96) . '{3}\z/is', $text, $match)) {
            $text = trim($match[1]);
        }
        $decoded = json_decode($text, true);
        if (is_string($decoded)) $decoded = json_decode($decoded, true);
        return is_array($decoded) && is_array($decoded['segments'] ?? null)
            && is_array($decoded['speakers'] ?? null) && is_array($decoded['video_context'] ?? null)
            ? $decoded : null;
    }

    private static function validId(mixed $id): bool
    {
        return is_string($id) && preg_match('/^[A-Za-z0-9_-]{1,200}$/D', $id) === 1;
    }

    public function startBackground(string $bytes, string $mime, string $system, string $prompt,
        array $schema, string $key, string $model, ?string $fileUri = null): string
    {
        $body = json_encode([
            'model'=>$model, 'system_instruction'=>$system,
            'input'=>[['type'=>str_starts_with($mime, 'audio/') ? 'audio' : 'video',
                'mime_type'=>$mime] + ($fileUri !== null ? ['uri'=>$fileUri] : ['data'=>base64_encode($bytes)]), ['type'=>'text','text'=>$prompt]],
            'response_format'=>['type'=>'text','mime_type'=>'application/json','schema'=>self::jsonSchema($schema)],
            'background'=>true, 'store'=>true,
        ], JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE);
        $reply = $this->http->send('POST', 'https://generativelanguage.googleapis.com/v1beta/interactions',
            ['Content-Type: application/json','x-goog-api-key: '.$key,'User-Agent: aistudio-build','Api-Revision: 2026-05-20'],
            $body, 90, operation: 'analysis');
        if (!self::validId($reply['id'] ?? null)) {
            throw new RuntimeException('Google did not return a background interaction ID. Check usage before retrying.', 502);
        }
        return $reply['id'];
    }

    public function pollBackground(string $id, string $key): ?array
    {
        if (!self::validId($id)) throw new RuntimeException('Invalid interaction ID.', 400);
        $reply = $this->http->send('GET', 'https://generativelanguage.googleapis.com/v1beta/interactions/'.rawurlencode($id),
            ['x-goog-api-key: '.$key,'User-Agent: aistudio-build','Api-Revision: 2026-05-20'], null, 30, operation: 'request');
        $status = $reply['status'] ?? '';
        if ($status === 'in_progress') return null;
        if ($status !== 'completed') {
            throw new RuntimeException('Google background analysis ended or requires action. Check usage before starting another.', 502);
        }
        $text = '';
        $steps = [];
        foreach (is_array($reply['steps'] ?? null) ? $reply['steps'] : [] as $step) {
            if (!is_array($step) || ($step['type'] ?? '') !== 'model_output') continue;
            $partText = '';
            foreach (is_array($step['content'] ?? null) ? $step['content'] : [] as $part) {
                if (is_array($part) && ($part['type'] ?? '') === 'text' && is_string($part['text'] ?? null)) {
                    $partText .= $part['text'];
                }
            }
            $steps[] = $partText;
            $text .= $partText;
        }
        $decoded = self::transcriptJson($text);
        if ($decoded !== null) return $decoded;
        foreach (array_reverse($steps) as $stepText) {
            $decoded = self::transcriptJson($stepText);
            if ($decoded !== null) return $decoded;
        }
        throw new GeminiOutputException($text, ['output_bytes'=>strlen($text),'text_parts'=>count($steps),
            'output_steps'=>count($steps),'json_error'=>json_last_error()]);
    }

    public function deleteBackground(string $id, string $key): void
    {
        if (!self::validId($id)) throw new RuntimeException('Invalid interaction ID.', 400);
        $this->http->send('DELETE', 'https://generativelanguage.googleapis.com/v1beta/interactions/'.rawurlencode($id),
            ['x-goog-api-key: '.$key,'Api-Revision: 2026-05-20'], null, 30, operation: 'cleanup');
    }

    public function generate(string $bytes, string $mime, string $system, string $prompt,
        array $schema, string $key, string $model, bool $capacityRetry = false, ?string $fileUri = null): array
    {
        $request = [
            'model'=>$model,
            'system_instruction'=>$system,
            'input'=>[
                ['type'=>str_starts_with($mime, 'audio/') ? 'audio' : 'video',
                    'mime_type'=>$mime] + ($fileUri !== null ? ['uri'=>$fileUri] : ['data'=>base64_encode($bytes)]),
                ['type'=>'text', 'text'=>$prompt],
            ],
            'response_format'=>['type'=>'text', 'mime_type'=>'application/json', 'schema'=>self::jsonSchema($schema)],
            'store'=>false,
        ];
        $headers = ['Content-Type: application/json', 'x-goog-api-key: '.$key, 'User-Agent: aistudio-build'];
        $text = '';
        $outputSteps = [];
        $parts = 0;
        $seen = [];
        for ($continuations = 0; ; $continuations++) {
            $body = json_encode($request, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE);
            $response = $this->http->send('POST', 'https://generativelanguage.googleapis.com/v1beta/interactions',
                $headers, $body, 240, operation: 'analysis', capacityRetry: $capacityRetry && $continuations === 0);
            unset($body);
            $status = $response['status'] ?? null;
            if (!in_array($status, ['completed', 'requires_continuation', 'incomplete'], true)) {
                throw new RuntimeException('Gemini interaction did not complete. Check usage before retrying.', 502);
            }
            $steps = $response['steps'] ?? [];
            if (!is_array($steps)) throw new RuntimeException('Invalid Gemini interaction steps.', 502);
            foreach ($steps as $step) {
                if (!is_array($step) || ($step['type'] ?? '') !== 'model_output') continue;
                $content = $step['content'] ?? [];
                if (!is_array($content)) continue;
                $stepText = '';
                foreach ($content as $part) {
                    if (is_array($part) && ($part['type'] ?? '') === 'text' && is_string($part['text'] ?? null)) {
                        $text .= $part['text'];
                        $stepText .= $part['text'];
                        $parts++;
                    }
                }
                if ($stepText !== '') $outputSteps[] = $stepText;
            }
            if ($status === 'incomplete') {
                throw new GeminiOutputException($text, [
                    'output_bytes'=>strlen($text), 'text_parts'=>$parts,
                    'output_steps'=>count($outputSteps), 'json_error'=>-1,
                ]);
            }
            if ($status === 'completed') break;
            $token = $response['continuation_token'] ?? null;
            // A continuation is a new, potentially billable request. Resume only
            // when explicitly requested by Google and bound the number of calls.
            if (!is_string($token) || $token === '' || isset($seen[$token]) || $continuations >= 2) {
                throw new RuntimeException('Gemini requires further continuation. Check usage before retrying.', 502);
            }
            $seen[$token] = true;
            // Stateless continuation requires the original input with the token.
            $request['continuation_token'] = $token;
        }
        $decoded = self::transcriptJson($text);
        if ($decoded !== null) return $decoded;
        // A model can emit a separate output step before its final JSON.
        foreach (array_reverse($outputSteps) as $stepText) {
            $decoded = self::transcriptJson($stepText);
            if ($decoded !== null) return $decoded;
        }
        throw new GeminiOutputException($text, [
            'output_bytes'=>strlen($text), 'text_parts'=>$parts, 'output_steps'=>count($outputSteps),
            'json_error'=>json_last_error(),
        ]);
    }
}
