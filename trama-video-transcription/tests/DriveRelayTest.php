<?php
declare(strict_types=1);
require_once __DIR__.'/../src-php/DriveRelayStore.php';
use Trama\DriveRelayStore;
$dir = sys_get_temp_dir().'/trama-drive-test-'.bin2hex(random_bytes(8));
$store = new DriveRelayStore($dir);
$public = random_bytes(294);
$flow = hash('sha256', $public);
try {
    $store->create($flow, base64_encode($public));
    check($store->read($flow, true)['spki'] === base64_encode($public), 'Public key bound to flow');
    check($store->read($flow, false)['envelope'] === null, 'Empty relay');
    try { $store->create(str_repeat('a', 64), base64_encode($public)); throw new RuntimeException('Expected rejection'); }
    catch (RuntimeException $e) { check($e->getCode() === 400, 'Reject mismatched public key'); }
    $envelope = ['wrapped'=>base64_encode(random_bytes(256)), 'iv'=>base64_encode(random_bytes(12)),
        'ciphertext'=>base64_encode(random_bytes(64))];
    $store->send($flow, $envelope);
    check($store->read($flow, false)['envelope'] === $envelope, 'Opaque envelope round trip');
    try { $store->send($flow, $envelope); throw new RuntimeException('Expected rejection'); }
    catch (RuntimeException $e) { check($e->getCode() === 409, 'Reject replay'); }
    touch($dir.'/'.$flow.'.json', time() - DriveRelayStore::TTL - 1);
    clearstatcache();
    $store->purge();
    check(!is_file($dir.'/'.$flow.'.json'), 'Expired relay removed');
} finally {
    foreach (glob($dir.'/*') ?: [] as $file) @unlink($file);
    @rmdir($dir);
}
echo "Drive relay tests passed\n";
