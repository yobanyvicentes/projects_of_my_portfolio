<?php
declare(strict_types=1);
require_once __DIR__.'/../src-php/RecoveryStore.php';
use Trama\RecoveryStore;

$dir = sys_get_temp_dir().'/trama-recovery-test-'.bin2hex(random_bytes(8));
$store = new RecoveryStore($dir);
$token = bin2hex(random_bytes(32));
$other = bin2hex(random_bytes(32));
try {
    check(!RecoveryStore::validToken('../bad') && RecoveryStore::validToken($token), 'Recovery token validation');
    check(RecoveryStore::responsePayload(503, ['error'=>'secret'], false) === null, 'Validation errors are not stored');
    $failure = RecoveryStore::responsePayload(503, ['error'=>'secret'], true);
    check($failure !== null && !str_contains(json_encode($failure), 'secret'), 'Terminal errors are sanitized');
    $store->save($token, 503, $failure);
    check($store->read($token)['status'] === 503, 'Terminal errors can be recovered');
    $store->delete($token);
    $payload = ['transcript'=>['segments'=>[['text'=>'private test text']]]];
    $store->save($token, 200, $payload);
    $files = glob($dir.'/*.enc');
    check(count($files) === 1 && !str_contains(file_get_contents($files[0]), 'private test text'), 'Encrypted result on disk');
    check($store->read($token) === ['status'=>200,'payload'=>$payload] && $store->read($other) === null, 'Capability-based recovery');
    $cipher = file_get_contents($files[0]);
    file_put_contents($files[0], substr($cipher, 0, -1).chr(ord(substr($cipher, -1)) ^ 1));
    check($store->read($token) === null, 'Tampered ciphertext rejected');
    touch($files[0], time() - RecoveryStore::TTL - 1);
    clearstatcache();
    check($store->read($token) === null && !is_file($files[0]), 'Expired results are inaccessible and deleted');
    $store->save($other, 200, $payload);
    $files = glob($dir.'/*.enc');
    touch($files[0], time() - RecoveryStore::TTL - 1);
    clearstatcache();
    check($store->purge() === 1 && count(glob($dir.'/*.enc')) === 0, 'Scheduled purge removes expired results');
    $store->save($token, 200, $payload);
    $store->delete($token);
    check($store->read($token) === null, 'Acknowledgement deletes saved result');
} finally {
    foreach (glob($dir.'/*') ?: [] as $file) @unlink($file);
    foreach (glob($dir.'/.tmp-*') ?: [] as $file) @unlink($file);
    @rmdir($dir);
}
echo "Encrypted recovery tests passed\n";
