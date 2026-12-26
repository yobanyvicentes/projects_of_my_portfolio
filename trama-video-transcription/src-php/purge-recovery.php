<?php
declare(strict_types=1);
if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}
require_once __DIR__.'/RecoveryStore.php';
(new \Trama\RecoveryStore())->purge();
require_once __DIR__.'/DriveRelayStore.php';
(new \Trama\DriveRelayStore())->purge();
