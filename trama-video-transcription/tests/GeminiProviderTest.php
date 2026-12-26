<?php
declare(strict_types=1);
require_once __DIR__.'/../src-php/bootstrap.php';
use Trama\Providers\GeminiProvider;
use Trama\Http\ProviderHttp;
use Trama\ProviderRegistry;

$raw = ['video_context'=>['setting'=>'Classroom','topics'=>['Maps'],'on_screen_text'=>['NZ'],
    'key_actions'=>[['at_seconds'=>2,'description'=>'Points']]],
    'speakers'=>[['id'=>'s1','label'=>'Teacher']],
    'segments'=>[['id'=>'a','speaker_id'=>'s1','start'=>1,'end'=>2,'text'=>'Yes.',
        'jefferson_text'=>'°Yes.°','annotations'=>[['label'=>'quiet','category'=>'vocal'],['label'=>'points','category'=>'visual']]]],
    'overlaps'=>[]];
$success = static fn(array $data) => [200, json_encode(['candidates'=>[['content'=>['parts'=>[
    ['thought'=>true,'text'=>'private thought'],['text'=>json_encode($data)]
]]]]], JSON_THROW_ON_ERROR)];
$calls = 0; $waits = []; $payloads = [];
$http = new ProviderHttp(
    static function($method,$url,$headers,$body) use (&$calls,&$payloads,$success,$raw) {
        $calls++;
        $payloads[] = json_decode($body, true, 512, JSON_THROW_ON_ERROR);
        check(str_contains($url, '/models/gemini-3.8-flash:generateContent'), 'Allowlisted model endpoint');
        check(in_array('x-goog-api-key: test-key', $headers, true), 'Key in Google header');
        check(!str_contains($url, 'test-key'), 'No key in URL');
        return $calls <= 2 ? [429, '{"error":{"type":"rate_limit_error"}}'] : $success($raw);
    },
    static function($ms) use (&$waits) { $waits[] = $ms; }
);
$provider = new GeminiProvider($http);
$out = $provider->analyze('video','video/mp4',['includeVisualAnnotations'=>false, 'geminiApi'=>'generateContent'], 'test-key','gemini-3.8-flash');
check($calls === 3 && $waits === [600,1200], 'Explicit rate limits retried with bounded backoff');
check(count($out['segments'][0]['annotations']) === 1, 'Visual segment annotation removed');
check(count($out['video_context']['key_actions']) === 1 && $out['video_context']['on_screen_text'] === ['NZ'], 'General visual context retained');
check($payloads[0]['generationConfig']['responseSchema']['properties']['segments']['items']['properties']['jefferson_text']['type'] === 'STRING', 'Schema preserved');
$provider = new GeminiProvider(new ProviderHttp(static fn() => $success($raw)));
$out = $provider->analyze('audio','audio/mpeg',['geminiApi'=>'generateContent'], 'test-key','gemini-3.8-flash');
check($out['video_context']['key_actions'] === [] && count($out['segments'][0]['annotations']) === 1, 'Audio has no visual actions');
foreach ([403=>401,429=>429,413=>413,500=>503] as $status=>$expected) {
    $n = 0;
    $http = new ProviderHttp(static function() use ($status,&$n) { $n++; return [$status,'{"error":{"message":"secret"}}']; },
        static fn() => throw new RuntimeException('Unexpected retry'));
    try { (new GeminiProvider($http))->analyze('x','audio/mpeg',['geminiApi'=>'generateContent'], 'test-key','gemini-3.8-flash'); throw new RuntimeException('Expected error'); }
    catch (RuntimeException $e) { check($e->getCode() === $expected && $n === 1 && !str_contains($e->getMessage(),'secret'), 'Safe non-retry error'); }
}
$provider = new GeminiProvider(new ProviderHttp(static fn() => [200,'{"candidates":[]}']));
try { $provider->analyze('x','audio/mpeg',['geminiApi'=>'generateContent'], 'test-key','gemini-3.8-flash'); throw new RuntimeException('Expected error'); }
catch (RuntimeException $e) { check($e->getCode() === 502, 'Invalid response rejected'); }
foreach ([['other','gemini-3.8-flash'],['gemini','https://evil.test'],['openai','gemini-3.8-flash']] as [$p,$m]) {
    try { ProviderRegistry::create($p,$m); throw new RuntimeException('Expected error'); }
    catch (RuntimeException $e) { check($e->getCode() === 400, 'Provider/model allowlist enforced'); }
}
try { ProviderRegistry::validateKey("bad\r\nheader"); throw new RuntimeException('Expected error'); }
catch (RuntimeException $e) { check($e->getCode() === 400, 'Header injection rejected'); }
echo "Gemini and provider registry tests passed\n";
$methods = [];
$http = new ProviderHttp(static function($method,$url,$headers,$body) use (&$methods,$success,$raw) {
    $methods[] = [$method,$url];
    if (str_ends_with($url, '/upload/v1beta/files')) {
        return [200,'', ['x-goog-upload-url'=>'https://generativelanguage.googleapis.com/upload/v1beta/files?upload_id=test']];
    }
    if (str_contains($url, 'upload_id=')) return [200,'{"file":{"name":"files/abc123","state":"ACTIVE"}}'];
    if ($method === 'DELETE') return [200,'{}'];
    $payload = json_decode($body, true);
    check($payload['contents'][0]['parts'][1]['fileData']['fileUri'] === 'https://generativelanguage.googleapis.com/v1beta/files/abc123', 'Google file reference');
    return $success($raw);
});
(new GeminiProvider($http))->analyze(str_repeat('x', 12*1024*1024+1),'video/mp4',['geminiApi'=>'generateContent'], 'test-key','gemini-3.8-flash');
check(count($methods) === 4 && $methods[3][0] === 'DELETE', 'Google temporary file deleted');
$http = new ProviderHttp(static fn() => [200,'', ['x-goog-upload-url'=>'https://evil.example/upload/file']]);
try { (new GeminiProvider($http))->analyze(str_repeat('x', 12*1024*1024+1),'video/mp4',['geminiApi'=>'generateContent'], 'test-key','gemini-3.8-flash'); throw new RuntimeException('Expected error'); }
catch (RuntimeException $e) { check($e->getCode() === 502, 'Untrusted upload URL rejected'); }
echo "Google file lifecycle tests passed\n";

check(isset(ProviderRegistry::catalog()['gemini']['models']['gemini-helium']), 'Helium is listed');
check(ProviderRegistry::create('gemini', 'gemini-helium') instanceof GeminiProvider, 'Helium is allowlisted');
$heliumHttp = new ProviderHttp(static function($method, $url, $headers, $body) use ($success, $raw) {
    check($url === 'https://generativelanguage.googleapis.com/v1beta/models/gemini-helium:generateContent', 'Helium inference endpoint');
    check(in_array('x-goog-api-key: test-key', $headers, true), 'Helium uses user key');
    return $success($raw);
});
$helium = ProviderRegistry::create('gemini', 'gemini-helium', $heliumHttp);
check($helium->analyze('video', 'video/mp4', ['geminiApi'=>'generateContent'], 'test-key', 'gemini-helium')['_model'] === 'gemini-helium', 'Helium model preserved');
echo "Gemini Helium selection tests passed\n";
