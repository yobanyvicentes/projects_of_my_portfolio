<?php
declare(strict_types=1);
use Trama\Providers\OpenAIProvider;
use Trama\Http\ProviderHttp;

$calls = [];
$raw = ['video_context'=>['setting'=>'Room','topics'=>[],'on_screen_text'=>[],'key_actions'=>[]],
    'speakers'=>[['id'=>'s1','label'=>'Speaker 1']], 'segments'=>[]];
$http = new ProviderHttp(static function($method,$url,$headers,$body) use (&$calls,$raw) {
    $calls[] = [$method,$url,$headers,$body];
    check(in_array('Authorization: Bearer openai-test-key', $headers, true), 'Only OpenAI receives OpenAI key');
    check(str_starts_with($url, 'https://api.openai.com/'), 'OpenAI endpoint only');
    if (str_ends_with($url, '/files')) return [200,'{"id":"file-test123"}'];
    if (str_ends_with($url, '/responses')) return [200,json_encode(['status'=>'completed','output'=>[
        ['type'=>'message','content'=>[['type'=>'output_text','text'=>json_encode($raw)]]]
    ]])];
    return [200,'{"deleted":true}'];
});
$provider = new OpenAIProvider($http);
$out = $provider->analyze('video','video/mp4',['includeVisualAnnotations'=>true], 'openai-test-key','gpt-6.3-astra');
check(count($calls) === 3 && $calls[2][0] === 'DELETE', 'Remote file deleted');
$payload = json_decode($calls[1][3], true);
check($payload['tools'][0]['type'] === 'video_read' && $payload['input'][1]['content'][0]['type'] === 'input_video_reference', 'Native video flow');
check($payload['store'] === false && $payload['text']['format']['strict'] === true, 'Structured output and no response storage');
check($payload['text']['format']['schema']['additionalProperties'] === false, 'Strict schema');
check($out['_model'] === 'gpt-6.3-astra', 'Model recorded');
$calls = [];
$provider->analyze('audio','audio/mpeg',[], 'openai-test-key','gpt-6.3-astra');
$payload = json_decode($calls[1][3], true);
check(!isset($payload['tools']) && $payload['input'][1]['content'][0]['type'] === 'input_audio', 'Audio flow has no video tool');
$calls = [];
$http = new ProviderHttp(static function($method,$url) use (&$calls) {
    $calls[] = $method;
    if (str_ends_with($url,'/files')) return [200,'{"id":"file-test123"}'];
    if (str_ends_with($url,'/responses')) return [500,'{}'];
    return [200,'{"deleted":true}'];
});
try { (new OpenAIProvider($http))->analyze('video','video/mp4',[], 'openai-test-key','gpt-6.3-astra'); throw new RuntimeException('Expected error'); }
catch (RuntimeException $e) { check($e->getCode() === 503 && $calls === ['POST','POST','DELETE'], 'Failed analysis cleans file without replay'); }
echo "OpenAI provider tests passed\n";
