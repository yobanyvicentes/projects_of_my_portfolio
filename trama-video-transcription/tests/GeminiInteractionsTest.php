<?php
declare(strict_types=1);
require_once __DIR__.'/../src-php/bootstrap.php';
use Trama\Http\ProviderHttp;
use Trama\Providers\GeminiProvider;

$interactionReply = static fn(string $text, string $status = 'completed', ?string $token = null) =>
    [200, json_encode(['status'=>$status, 'continuation_token'=>$token, 'steps'=>[
        ['type'=>'thought', 'content'=>[['type'=>'text','text'=>'ignored']]],
        ['type'=>'user_input', 'content'=>[['type'=>'text','text'=>'ignored']]],
        ['type'=>'model_output', 'content'=>[['type'=>'text','text'=>$text]]],
    ]], JSON_THROW_ON_ERROR)];
$fixture = ['video_context'=>['setting'=>'Room','topics'=>[],'on_screen_text'=>[],'key_actions'=>[]],
    'speakers'=>[['id'=>'SPEAKER_1','label'=>'Speaker 1']],
    'segments'=>[['id'=>'seg-1','speaker_id'=>'SPEAKER_1','start'=>0,'end'=>1,'text'=>'Hi',
        'jefferson_text'=>'Hi','annotations'=>[]]], 'overlaps'=>[]];
$encoded = json_encode($fixture, JSON_THROW_ON_ERROR);
$requests = [];
$http = new ProviderHttp(static function($method,$url,$headers,$body) use (&$requests,$interactionReply,$encoded) {
    check($method === 'POST' && $url === 'https://generativelanguage.googleapis.com/v1beta/interactions', 'Interactions endpoint');
    check(in_array('x-goog-api-key: test-key', $headers, true) && !str_contains($url,'test-key'), 'Key in header only');
    $requests[] = json_decode($body, true, 512, JSON_THROW_ON_ERROR);
    return count($requests) === 1 ? $interactionReply(substr($encoded,0,20),'requires_continuation','opaque')
        : $interactionReply(substr($encoded,20));
});
$out = (new GeminiProvider($http))->analyze('video bytes','video/mp4',[], 'test-key','gemini-helium');
check($out['_model'] === 'gemini-helium' && $out['segments'] === $fixture['segments'], 'Continuation assembles transcript');
$r = $requests[0];
check($r['model'] === 'gemini-helium' && $r['store'] === false && !isset($r['generation_config']), 'SDK defaults');
check($r['input'][0] === ['type'=>'video','mime_type'=>'video/mp4','data'=>base64_encode('video bytes')]
    && $r['input'][1]['type'] === 'text', 'Media first, prompt second');
check(str_contains($r['system_instruction'], 'CRITICAL') && str_contains($r['input'][1]['text'], 'ALL applicable conventions'), 'Original instructions');
check($r['response_format']['schema']['type'] === 'object'
    && $r['response_format']['schema']['properties']['segments']['items']['properties']['jefferson_text']['type'] === 'string', 'JSON schema types');
check($requests[1] === array_merge($r, ['continuation_token'=>'opaque']), 'Stateless continuation preserves input');

$requests = [];
$http = new ProviderHttp(static function($method,$url,$headers,$body) use (&$requests,$interactionReply) {
    $requests[] = json_decode($body, true);
    return $interactionReply('{}','requires_continuation','same-token');
});
try { (new GeminiProvider($http))->analyze('audio','audio/mpeg',[], 'test-key','gemini-4-hydrogen'); throw new RuntimeException('Expected failure'); }
catch (RuntimeException $e) { check($e->getCode() === 502 && count($requests) === 2 && $requests[0]['input'][0]['type'] === 'audio', 'Repeated token rejected'); }

$count = 0;
$http = new ProviderHttp(static function() use (&$count) { $count++; return [503,'{"error":{"message":"secret"}}']; },
    static fn() => throw new RuntimeException('Unexpected retry'));
try { (new GeminiProvider($http))->analyze('x','video/mp4',[], 'test-key','gemini-helium'); throw new RuntimeException('Expected failure'); }
catch (RuntimeException $e) { check($e->getCode() === 503 && $count === 1 && !str_contains($e->getMessage(),'secret'), '503 never resubmitted'); }
foreach (['incomplete','failed','requires_action'] as $status) {
    $http = new ProviderHttp(static fn() => $interactionReply($encoded,$status,'token'));
    try { (new GeminiProvider($http))->analyze('x','video/mp4',[], 'test-key','gemini-helium'); throw new RuntimeException('Expected failure'); }
    catch (RuntimeException $e) { check($e->getCode() === 502, 'Incomplete response rejected'); }
}
echo "Gemini Interactions contract tests passed\n";


// Capacity replay is opt-in, respects Retry-After, and is bounded.
$waits = []; $calls = 0;
$http = new ProviderHttp(
    static function() use (&$calls, $interactionReply, $encoded) {
        $calls++;
        return $calls === 1
            ? [503, '{"error":{"message":"High demand"}}', ['retry-after'=>'30']]
            : $interactionReply($encoded);
    },
    static function($ms) use (&$waits) { $waits[] = $ms; }
);
$out = (new GeminiProvider($http))->analyze('video','video/mp4',['retryGeminiCapacity'=>true], 'test-key','gemini-helium');
check($calls === 2 && count($waits) === 30 && array_sum($waits) === 30000
    && $out['_model'] === 'gemini-helium', 'Opt-in waits for Google then retries once');
foreach ([['retry-after'=>'30'], ['retry-after'=>'90'], []] as $headers) {
    $calls = 0; $waits = [];
    $http = new ProviderHttp(
        static function() use (&$calls,$headers) {
            $calls++;
            return [503, '{"error":{"message":"High demand"}}', $headers];
        },
        static function($ms) use (&$waits) { $waits[] = $ms; }
    );
    try {
        (new GeminiProvider($http))->analyze('video','video/mp4',['retryGeminiCapacity'=>true], 'test-key','gemini-helium');
        throw new RuntimeException('Expected failure');
    } catch (RuntimeException $e) {
        $expected = ($headers['retry-after'] ?? '') === '30' ? 2 : 1;
        check($e->getCode() === 503 && $calls === $expected, 'Capacity retries bounded and respect wait limits');
    }
}
$calls = 0;
$http = new ProviderHttp(static function() use (&$calls) {
    $calls++;
    throw new RuntimeException('Transport timeout', 504);
}, static fn() => throw new RuntimeException('Unexpected retry'));
try {
    (new GeminiProvider($http))->analyze('video','video/mp4',['retryGeminiCapacity'=>true], 'test-key','gemini-helium');
    throw new RuntimeException('Expected failure');
} catch (RuntimeException $e) {
    check($e->getCode() === 504 && $calls === 1, 'Timeout is never replayed');
}
echo "Opt-in Gemini capacity retry tests passed\n";


// Accept a complete transcript wrapped in Markdown without another API call.
$calls = 0;
$http = new ProviderHttp(static function() use (&$calls,$interactionReply,$encoded) {
    $calls++;
    return $interactionReply(chr(96).chr(96).chr(96)."json\n".$encoded."\n".chr(96).chr(96).chr(96));
});
$out = (new GeminiProvider($http))->analyze('video','video/mp4',[], 'test-key','gemini-helium');
check($calls === 1 && $out['segments'] === $fixture['segments'], 'Fenced JSON accepted without regeneration');

$http = new ProviderHttp(static fn() => $interactionReply('{"segments":['));
try {
    (new GeminiProvider($http))->analyze('video','video/mp4',[], 'test-key','gemini-helium');
    throw new RuntimeException('Expected invalid output');
} catch (\Trama\Providers\GeminiOutputException $e) {
    check($e->output === '{"segments":[' && $e->metadata['output_bytes'] === 13
        && !str_contains($e->getMessage(), '{"segments":['), 'Partial output available without logging content');
}
echo "Gemini output recovery tests passed\n";

 // A retry must fit the remaining hosting budget, including a second generation.
$calls = 0; $waits = [];
$http = new ProviderHttp(
    static function() use (&$calls) {
        $calls++;
        return [503, '{"error":{"message":"High demand"}}', ['retry-after'=>'30']];
    },
    static function($ms) use (&$waits) { $waits[] = $ms; },
    deadline: microtime(true) + 50
);
try {
    (new GeminiProvider($http))->analyze('video','video/mp4',['retryGeminiCapacity'=>true], 'test-key','gemini-helium');
    throw new RuntimeException('Expected failure');
} catch (RuntimeException $e) {
    check($e->getCode() === 503 && $calls === 1 && $waits === [], 'Skip capacity retry when insufficient time remains');
}

$requests = [];
$http = new ProviderHttp(static function($method, $url, $headers, $body) use (&$requests, $interactionReply, $encoded) {
    $requests[] = [$method, $url, $body === null ? null : json_decode($body, true)];
    if ($method === 'POST') return [200, '{"id":"interaction_123","status":"in_progress"}'];
    if ($method === 'GET' && count($requests) === 2) return [200, '{"status":"in_progress"}'];
    if ($method === 'GET') return $interactionReply($encoded);
    return [200, '{}'];
});
$adapter = new \Trama\Providers\GeminiInteractions($http);
$id = $adapter->startBackground('video', 'video/mp4', 'system', 'prompt', [], 'test-key', 'gemini-helium');
check($id === 'interaction_123' && $requests[0][2]['background'] === true
    && $requests[0][2]['store'] === true && $requests[0][2]['input'][0]['data'] === base64_encode('video'),
    'Background requires explicit stored interaction');
check($adapter->pollBackground($id, 'test-key') === null, 'Background in progress');
check($adapter->pollBackground($id, 'test-key')['segments'] === $fixture['segments'], 'Background completed transcript');
$adapter->deleteBackground($id, 'test-key');
check(array_column($requests, 0) === ['POST','GET','GET','DELETE'], 'Poll and deletion never create new generations');
try {
    $adapter->pollBackground('../invalid', 'test-key');
    throw new RuntimeException('Expected invalid ID');
} catch (RuntimeException $e) {
    check($e->getCode() === 400 && count($requests) === 4, 'Invalid background ID rejected before network');
}
echo "Background interaction tests passed\n";

// Large media uses a temporary Files API reference and is removed after generation.
$largeCalls = [];
$largeHttp = new ProviderHttp(static function($method, $url, $headers, $body) use (&$largeCalls, $interactionReply, $encoded) {
    $largeCalls[] = [$method, $url];
    if (str_ends_with($url, '/upload/v1beta/files')) {
        return [200, '{}', ['x-goog-upload-url'=>'https://generativelanguage.googleapis.com/upload/v1beta/files?upload_id=test']];
    }
    if (str_contains($url, 'upload_id=test')) {
        return [200, '{"file":{"name":"files/test123","state":"ACTIVE"}}'];
    }
    if ($method === 'DELETE') return [200, '{}'];
    $request = json_decode($body, true, 512, JSON_THROW_ON_ERROR);
    check(($request['input'][0]['uri'] ?? '') === 'https://generativelanguage.googleapis.com/v1beta/files/test123'
        && !isset($request['input'][0]['data']), 'Large input references the uploaded file');
    return $interactionReply($encoded);
});
$largeResult = (new GeminiProvider($largeHttp))->analyze(str_repeat('x', 12 * 1024 * 1024 + 1), 'video/mp4', [], 'test-key', 'gemini-helium');
check($largeResult['_model'] === 'gemini-helium' && array_column($largeCalls, 0) === ['POST','POST','POST','DELETE'],
    'Large media uploaded once and deleted after analysis');
echo "Large Gemini media test passed\n";
