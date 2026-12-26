<?php
declare(strict_types=1);
namespace Trama\Providers;

use Trama\Http\ProviderHttp;
use RuntimeException;
use Throwable;
use Trama\Contracts\TranscriptProvider;

final class GeminiProvider implements TranscriptProvider
{
    private ProviderHttp $http;

    public function __construct(?ProviderHttp $http = null)
    {
        $this->http = $http ?? new ProviderHttp();
    }

    public function id(): string { return 'gemini'; }

    public function checkConnection(string $apiKey, string $model): void
    {
        $this->http->send('GET', 'https://generativelanguage.googleapis.com/v1beta/models/'.rawurlencode($model),
            ['x-goog-api-key: '.$apiKey], null, 30, operation: 'connection');
    }

    public function analyze(string $bytes, string $mimeType, array $options, string $apiKey, string $model): array
    {
        $key = $apiKey;
        $language = (string) ($options['language'] ?? 'auto');
        $expected = (int) ($options['expectedSpeakers'] ?? 0);
        $pause = (int) ($options['pauseThresholdMs'] ?? 500);
        $visual = (bool) ($options['includeVisualAnnotations'] ?? true);
        $audio = str_starts_with($mimeType, 'audio/');
        $languageHint = $language === 'auto'
            ? 'Automatically detect the primary spoken language. Keep annotation labels and the summary in English.'
            : 'The expected primary spoken language is "' . $language . '". Transcribe speech faithfully in its original language, and write annotation labels and the summary in English.';
        $speakerHint = $expected > 0
            ? "Expect approximately $expected distinct speakers, adjusting if the audio clearly shows otherwise."
            : 'Automatically detect how many distinct speakers appear in the recording.';
        $visualHint = $audio
            ? 'This file is audio-only. In video_context, describe the inferred setting and topics from the audio and return empty arrays for on_screen_text and key_actions.'
            : ($visual
                ? 'Carefully inspect the entire video track. In video_context, provide a thorough description of the environment/setting, list all main topics, transcribe exact readable text shown on whiteboards, slides, or screens into on_screen_text, and log important chronological physical actions into key_actions with timestamps. Also use visible names/cues to identify speakers and record concise visual annotations (category="visual").'
                : 'Inspect the video track to populate video_context (setting, topics, readable on-screen/whiteboard text, and major physical actions) and help identify who is speaking, while keeping segment-level annotations focused on vocal, tonal, non-verbal, emphasis, and interruption cues. Do not include visual annotations in segments.');
        $prompt = implode("\n", [
            'Analyze this media file and produce an integrated multimodal Jefferson transcript with:',
            '1. Detailed video_context: overall setting and atmosphere (used as the opening 00:00.000 scene line), main topics covered, exact readable text on whiteboards/slides/screens, and chronological key visual/physical actions with timestamps (including actions occurring during silent pauses).',
            '2. Consistent speaker identification (SPEAKER_1, SPEAKER_2, etc.).',
            '3. Segments with millisecond-accurate start and end timestamps in seconds and verbatim literal text in text.',
            '4. Complete Jefferson Transcription System notation in jefferson_text for EVERY segment — apply ALL applicable conventions (°quiet°, LOUD, _word_/_syl_lable underline, [ ] overlaps, = latching, :: elongation, (.) micropauses, (0.3) intra-turn pauses, ↑/↓ pitch shift, <slow>, >fast<, cut-offs-, . , ? ¿ intonation, .hhh/hhh/heh/wo(h)rd, and inline ((tone; visual action)) comments).',
            '5. Matching structured vocal, tonal, non-verbal, emphasis, interruption, and visual annotations.',
            '6. True overlapping speech intervals in overlaps.',
            "7. Accurate silence gaps (pauses starting at $pause ms).",
            $languageHint, $speakerHint, $visualHint,
        ]);
        $schema = json_decode((string) file_get_contents(__DIR__.'/../transcript-schema.json'), true, 512, JSON_THROW_ON_ERROR);
        $system = trim((string) file_get_contents(__DIR__.'/../system-instruction.txt'));
        $api = $options['geminiApi'] ?? 'interactions';
        if (!in_array($api, ['interactions', 'generateContent'], true)) {
            throw new RuntimeException('Unsupported Gemini API.', 400);
        }
        if (($options['geminiBackground'] ?? false) === true && $api === 'interactions') {
            $files = new GeminiFiles($this->http);
            $fileName = null;
            $fileUri = null;
            try {
                if (strlen($bytes) > 12 * 1024 * 1024) {
                    [$fileName, $fileUri] = $files->uploadFile($bytes, $mimeType, $key);
                }
                $id = (new GeminiInteractions($this->http))->startBackground($bytes, $mimeType, $system, $prompt, $schema, $key, $model, $fileUri);
                return ['_background_id'=>$id, '_background_file'=>$fileName];
            } catch (Throwable $e) {
                if ($fileName !== null) {
                    try { $files->deleteFile($fileName, $key); }
                    catch (Throwable) { throw new RuntimeException('Analysis failed and the temporary Google file could not be deleted. Check your Gemini files and usage.', 502); }
                }
                throw $e;
            }
        }
        $cleanupFailed = false;
        if ($api === 'interactions') {
            $files = new GeminiFiles($this->http);
            $fileName = null;
            $fileUri = null;
            try {
                if (strlen($bytes) > 12 * 1024 * 1024) {
                    [$fileName, $fileUri] = $files->uploadFile($bytes, $mimeType, $key);
                }
                $result = (new GeminiInteractions($this->http))->generate($bytes, $mimeType, $system, $prompt, $schema, $key, $model, ($options['retryGeminiCapacity'] ?? false) === true, $fileUri);
            } catch (Throwable $e) {
                if ($fileName !== null) {
                    try { $files->deleteFile($fileName, $key); }
                    catch (Throwable) { throw new RuntimeException('Analysis failed and the temporary Google file could not be deleted. Check your Gemini files and usage.', 502); }
                }
                throw $e;
            }
            if ($fileName !== null) {
                try { $files->deleteFile($fileName, $key); }
                catch (Throwable) { $cleanupFailed = true; }
            }
        } else {
            if ($audio || !$visual) {
                $system .= ' For this request, omit segment visual annotations and visual inline comments. Preserve general video_context for video files.';
            }
            $headers = ['Content-Type: application/json', 'x-goog-api-key: ' . $key];
            $fileName = null;
            $cleanupFailed = false;
            try {
                // Google limits the entire inline request to 20 MB. Leave room for instructions and base64.
                if (strlen($bytes) > 12 * 1024 * 1024) {
                    [$fileName, $fileUri] = (new GeminiFiles($this->http))->uploadFile($bytes, $mimeType, $key);
                    $media = ['fileData'=>['mimeType'=>$mimeType, 'fileUri'=>$fileUri]];
                } else {
                    $media = ['inlineData'=>['mimeType'=>$mimeType, 'data'=>base64_encode($bytes)]];
                }
                $payload = json_encode([
                    'systemInstruction' => ['parts' => [['text' => $system]]],
                    'contents' => [['role' => 'user', 'parts' => [['text'=>$prompt], $media]]],
                    'generationConfig' => ['responseMimeType' => 'application/json', 'responseSchema' => $schema, 'temperature' => 0.1],
                ], JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE);
                $url = 'https://generativelanguage.googleapis.com/v1beta/models/' . rawurlencode($model) . ':generateContent';
                $json = $this->http->send('POST', $url, $headers, $payload, 240, true, operation: 'analysis', capacityRetry: ($options['retryGeminiCapacity'] ?? false) === true);
            } catch (Throwable $e) {
                if ($fileName !== null) {
                    try { (new GeminiFiles($this->http))->deleteFile($fileName, $key); }
                    catch (Throwable) { throw new RuntimeException('Analysis failed and the temporary Google file could not be deleted. Check your Gemini files and usage.', 502); }
                }
                throw $e;
            }
            if ($fileName !== null) {
                try { (new GeminiFiles($this->http))->deleteFile($fileName, $key); }
                catch (Throwable) { $cleanupFailed = true; }
            }
        }
        if ($api === 'generateContent') {
            $parts = $json['candidates'][0]['content']['parts'] ?? [];
            $text = '';
            if (is_array($parts)) foreach ($parts as $part) {
                if (is_array($part) && is_string($part['text'] ?? null) && empty($part['thought'])) $text .= $part['text'];
            }
            $text = trim($text);
            $result = json_decode($text, true);
            if (!is_array($result)) {
                $fence = str_repeat(chr(96), 3);
                if (str_starts_with($text, $fence . 'json')) $text = substr($text, 7);
                elseif (str_starts_with($text, $fence)) $text = substr($text, 3);
                if (str_ends_with(trim($text), $fence)) $text = substr(trim($text), 0, -3);
                $result = json_decode(trim($text), true);
            }
        }
        return self::finishResult($result, $model, $visual, $audio, $cleanupFailed);
    }

    public static function finishResult(mixed $result, string $model, bool $visual, bool $audio, bool $cleanupFailed = false): array
    {
        if (!is_array($result) || !is_array($result['segments'] ?? null)
            || !is_array($result['speakers'] ?? null) || !is_array($result['video_context'] ?? null)) {
            throw new RuntimeException('Gemini did not return a valid transcript structure.', 502);
        }
        if (!$visual || $audio) {
            foreach ($result['segments'] as &$segment) {
                if (!is_array($segment) || !is_array($segment['annotations'] ?? null)) continue;
                $segment['annotations'] = array_values(array_filter($segment['annotations'], static fn($a) =>
                    !is_array($a) || strtolower((string) ($a['category'] ?? '')) !== 'visual'));
            }
            unset($segment);
        }
        if ($audio) {
            $result['video_context']['on_screen_text'] = [];
            $result['video_context']['key_actions'] = [];
        }
        if ($cleanupFailed) $result['_warnings'] = ['The temporary Google file could not be deleted. Check your Gemini files.'];
        $result['_model'] = $model;
        return $result;
    }

}
