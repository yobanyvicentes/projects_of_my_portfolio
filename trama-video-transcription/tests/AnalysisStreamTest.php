<?php
declare(strict_types=1);

require_once __DIR__.'/../src-php/Http/AnalysisStream.php';
use Trama\Http\AnalysisStream;
use Trama\Http\ProviderHttp;

$now = 0.0;
$events = [];
$stream = new AnalysisStream(
    static function($line) use (&$events) { $events[] = $line; },
    static function() use (&$now): float { return $now; }
);
$stream->heartbeat();
check(count($events) === 0, 'No heartbeats before stream starts');
$stream->start();
$stream->start();
check(count($events) === 1 && strlen($events[0]) > 4096, 'First heartbeat is padded to flush');
$now = 4;
$stream->heartbeat();
check(count($events) === 1, 'Heartbeat rate limited');
$now = 5;
$stream->heartbeat();
check(count($events) === 2, 'Heartbeat at five seconds');
check(json_decode($events[1], true) === ['type'=>'heartbeat'], 'Heartbeat contains no content');
$stream->finish(504, ['error'=>'Timed out']);
$stream->finish(200, ['transcript'=>[]]);
$now = 20;
$stream->heartbeat();
check(count($events) === 3 && json_decode($events[2], true) ===
    ['type'=>'result','status'=>504,'payload'=>['error'=>'Timed out']], 'Exactly one terminal result carrying status');
$heartbeats = 0;
$calls = [];
$http = new ProviderHttp(
    static function($method, $url, $headers, $body, $timeout) use (&$calls) {
        $calls[] = [$method,$timeout]; return [200,'{}'];
    },
    heartbeat: static function() use (&$heartbeats) { $heartbeats++; },
    deadline: microtime(true) + 10
);
$http->send('POST','https://example.invalid',[],null,240);
check(count($calls)===1 && $calls[0][1] <= 10 && $calls[0][1] >= 1 && $heartbeats===1, 'Transport shares bounded deadline and heartbeat');
$http = new ProviderHttp(
    static function($method, $url, $headers, $body, $timeout) use (&$calls) {
        $calls[] = [$method,$timeout]; return [200,'{}'];
    }, deadline: microtime(true) - 1
);
try { $http->send('POST','https://example.invalid',[]); throw new RuntimeException('Expected timeout'); }
catch (RuntimeException $e) { check($e->getCode()===504 && count($calls)===1, 'Expired deadline prevents more work'); }
$http->send('DELETE','https://example.invalid',[],null,30);
check(count($calls)===2 && $calls[1]===['DELETE',30], 'Bounded cleanup is allowed after deadline');
echo "Analysis stream and time budget tests passed\n";

$diagnostics = []; $waits = []; $count = 0;
$observer = static function($operation,$status,$attempt,$outcome) use (&$diagnostics) {
    $diagnostics[] = [$operation,$status,$attempt,$outcome];
};
$http = new ProviderHttp(
    static function() use (&$count) { return ++$count < 3 ? [503,'{"error":{"message":"private provider response"}}'] : [200,'{"state":"ACTIVE"}']; },
    static function($ms) use (&$waits) { $waits[] = $ms; },
    diagnostic: $observer
);
check($http->send('GET','https://example.invalid',[], operation: 'file_processing')['state']==='ACTIVE'
    && $count===3 && $waits===[600,1200] && $diagnostics===[
        ['file_processing',503,1,'retry'],['file_processing',503,2,'retry']
    ], 'Read-only provider polling retries upstream 503 and logs safe stage');
$diagnostics = []; $waits = []; $count = 0;
$http = new ProviderHttp(
    static function() use (&$count) { ++$count; return [502,'{"error":{"message":"private response"}}']; },
    static function($ms) use (&$waits) { $waits[]=$ms; },
    diagnostic: $observer
);
try { $http->send('POST','https://example.invalid',[], operation: 'analysis'); throw new RuntimeException('Expected failure'); }
catch (RuntimeException $e) {
    check($e->getCode()===503 && $count===1 && $waits===[] && $diagnostics===[['analysis',502,1,'rejected']]
        && str_contains($e->getMessage(),'transcript generation') && str_contains($e->getMessage(),'upstream HTTP 502')
        && !str_contains($e->getMessage(),'private response'), 'Generation 5xx never replayed, original status preserved');
}
$diagnostics = []; $count = 0; $waits = [];
try { $http->send('GET','https://example.invalid',[], operation: 'file_processing'); throw new RuntimeException('Expected failure'); }
catch (RuntimeException $e) {
    check($e->getCode()===503 && $count===3 && $waits===[600,1200] && $diagnostics[2]===['file_processing',502,3,'rejected'], 'GET retries stop after two');
}
echo "Provider error diagnostics and safe GET retries passed\n";


$summary = ProviderHttp::geminiErrorSummary(['error'=>[
    'status'=>'UNAVAILABLE', 'message'=>'High demand; secret-key and private transcript'
]], ['retry-after'=>'30']);
check($summary === ['status'=>'UNAVAILABLE','category'=>'capacity','retry_after'=>30],
    'Gemini diagnostic uses fixed labels only');
$summary = ProviderHttp::geminiErrorSummary(['error'=>[
    'status'=>'SECRET_KEY', 'message'=>'unrecognized secret-key'
]], ['retry-after'=>'secret-key']);
check($summary === ['status'=>'UNKNOWN','category'=>'unclassified','retry_after'=>0],
    'Untrusted error fields are never exposed');
$count = 0; $diagnostics = [];
$http = new ProviderHttp(
    static function() use (&$count) {
        $count++;
        return [503, '{"error":{"status":"UNAVAILABLE","message":"High demand secret-key"}}', ['retry-after'=>'10']];
    },
    static fn() => throw new RuntimeException('Unexpected retry'),
    diagnostic: static function($op,$status,$attempt,$outcome,$ms,$summary = []) use (&$diagnostics) {
        $diagnostics[] = $summary;
    }
);
try { $http->send('POST','https://generativelanguage.googleapis.com/v1beta/interactions',[], '{}', operation: 'analysis'); throw new RuntimeException('Expected failure'); }
catch (RuntimeException $e) {
    check($e->getCode() === 503 && $count === 1 && !str_contains($e->getMessage(),'secret-key')
        && str_contains($e->getMessage(),'capacity') && str_contains($e->getMessage(),'10s')
        && $diagnostics[0]['category'] === 'capacity', 'Safe Gemini error and no automatic replay');
}
echo "Gemini error classification tests passed\n";
