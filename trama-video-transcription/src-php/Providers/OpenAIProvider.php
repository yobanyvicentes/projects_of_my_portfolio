<?php
declare(strict_types=1);
namespace Trama\Providers;

use RuntimeException;
use Throwable;
use Trama\Contracts\TranscriptProvider;
use Trama\Http\ProviderHttp;

final class OpenAIProvider implements TranscriptProvider
{
    private ProviderHttp $http;

    public function __construct(?ProviderHttp $http = null)
    {
        $this->http = $http ?? new ProviderHttp();
    }

    public function id(): string { return 'openai'; }

    public function checkConnection(string $apiKey, string $model): void
    {
        $this->http->send('GET', 'https://api.openai.com/v1/models/'.rawurlencode($model),
            ['Authorization: Bearer '.$apiKey], null, 30, operation: 'connection');
    }

    private static function strictSchema(array $schema, bool $optional = false): array
    {
        $type = strtolower($schema['type']);
        $out = ['type'=>$optional ? [$type, 'null'] : $type];
        if (isset($schema['description'])) $out['description'] = $schema['description'];
        if (isset($schema['enum'])) {
            $out['enum'] = $optional ? [...$schema['enum'], null] : $schema['enum'];
        }
        if ($type === 'object') {
            $out['properties'] = [];
            $required = $schema['required'] ?? [];
            foreach ($schema['properties'] as $name=>$property) {
                $out['properties'][$name] = self::strictSchema($property, !in_array($name, $required, true));
            }
            $out['required'] = array_keys($out['properties']);
            $out['additionalProperties'] = false;
        } elseif ($type === 'array') {
            $out['items'] = self::strictSchema($schema['items']);
        }
        return $out;
    }

    public function analyze(string $bytes, string $mimeType, array $options, string $apiKey, string $model): array
    {
        if (!class_exists(\CURLStringFile::class)) throw new RuntimeException('PHP cURL with CURLStringFile is required.', 503);
        $extensions = ['video/mp4'=>'mp4','audio/mpeg'=>'mp3','audio/wav'=>'wav','audio/mp4'=>'m4a'];
        if (!isset($extensions[$mimeType])) throw new RuntimeException('OpenAI supports MP4 video and MP3, WAV or M4A audio in this application.', 415);
        $headers = ['Authorization: Bearer '.$apiKey];
        $file = new \CURLStringFile($bytes, 'media.'.$extensions[$mimeType], $mimeType);
        $uploaded = $this->http->send('POST', 'https://api.openai.com/v1/files', $headers,
            ['purpose'=>'user_data','file'=>$file], 120, operation: 'upload_media');
        $id = $uploaded['id'] ?? '';
        if (!is_string($id) || !preg_match('/^file-[A-Za-z0-9_-]+$/D', $id)) {
            throw new RuntimeException('Provider returned an invalid file identifier.', 502);
        }
        $audio = str_starts_with($mimeType, 'audio/');
        $visual = (bool)($options['includeVisualAnnotations'] ?? true);
        $cleanupFailed = false;
        try {
            $schema = json_decode((string)file_get_contents(__DIR__.'/../transcript-schema.json'), true, 512, JSON_THROW_ON_ERROR);
            $system = trim((string)file_get_contents(__DIR__.'/../system-instruction.txt'));
            $prompt = 'Analyze the supplied media. Return verbatim speech in the original language, stable speakers, real timestamps in seconds, pauses and overlaps, and faithful Jefferson notation. Write descriptions in English. '
                .'Language: '.($options['language'] ?? 'auto').'. Expected speakers: '.(int)($options['expectedSpeakers'] ?? 0).' (0 means detect). Pause threshold in milliseconds: '.(int)($options['pauseThresholdMs'] ?? 500).'. '
                .($audio
                    ? 'Audio only. Do not include visual annotations, on-screen text or visual actions.'
                    : 'Describe the general visual setting, topics, readable screen text and chronological key actions in video_context. '
                        .($visual ? 'Include observed visual annotations per segment.' : 'Omit segment visual annotations while preserving general visual context.'))
                .' Never invent times, gestures, speech or symbols when evidence is unclear.';
            $media = $audio ? ['type'=>'input_audio','file_id'=>$id]
                : ['type'=>'input_video_reference','execution'=>'server','file_id'=>$id];
            $payload = [
                'model'=>$model, 'store'=>false,
                'input'=>[
                    ['role'=>'system','content'=>[['type'=>'input_text','text'=>$system]]],
                    ['role'=>'user','content'=>[$media,['type'=>'input_text','text'=>$prompt]]],
                ],
                'text'=>['format'=>['type'=>'json_schema','name'=>'trama_transcript','strict'=>true,'schema'=>self::strictSchema($schema)]],
            ];
            if (!$audio) $payload['tools'] = [['type'=>'video_read','execution'=>'server']];
            $response = $this->http->send('POST', 'https://api.openai.com/v1/responses',
                [...$headers, 'Content-Type: application/json'],
                json_encode($payload, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE), 240, true, operation: 'analysis');
            if (($response['status'] ?? '') !== 'completed') {
                throw new RuntimeException('OpenAI did not complete the analysis. Check model access and usage before retrying.', 502);
            }
            $text = '';
            foreach ($response['output'] ?? [] as $item) {
                if (($item['type'] ?? '') !== 'message') continue;
                foreach ($item['content'] ?? [] as $part) {
                    if (($part['type'] ?? '') === 'output_text' && is_string($part['text'] ?? null)) $text .= $part['text'];
                }
            }
            $result = json_decode($text, true);
            if (!is_array($result) || !is_array($result['segments'] ?? null)
                || !is_array($result['speakers'] ?? null) || !is_array($result['video_context'] ?? null)) {
                throw new RuntimeException('OpenAI did not return a valid transcript structure.', 502);
            }
            if ($audio || !$visual) {
                foreach ($result['segments'] as &$segment) {
                    if (!is_array($segment) || !is_array($segment['annotations'] ?? null)) continue;
                    $segment['annotations'] = array_values(array_filter($segment['annotations'], static fn($a) =>
                        !is_array($a) || strtolower((string)($a['category'] ?? '')) !== 'visual'));
                }
                unset($segment);
            }
            if ($audio) {
                $result['video_context']['on_screen_text'] = [];
                $result['video_context']['key_actions'] = [];
            }
            $result['_model'] = $model;
        } catch (Throwable $e) {
            try { $this->http->send('DELETE', 'https://api.openai.com/v1/files/'.$id, $headers, null, 30, operation: 'cleanup'); }
            catch (Throwable) { throw new RuntimeException('Analysis failed and the temporary provider file could not be deleted. Check your OpenAI Files and usage.', 502); }
            throw $e;
        }
        try { $this->http->send('DELETE', 'https://api.openai.com/v1/files/'.$id, $headers, null, 30, operation: 'cleanup'); }
        catch (Throwable) { $result['_warnings'] = ['The temporary OpenAI file could not be deleted. Check your OpenAI Files.']; }
        return $result;
    }
}
