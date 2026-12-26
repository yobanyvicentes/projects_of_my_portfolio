<?php
declare(strict_types=1);
// Only non-secret deployment settings are supported.
$path = getenv('TRAMA_CONFIG_FILE') ?: dirname(__DIR__, 2).'/trama-config.php';
if (is_file($path)) {
    $config = require $path;
    if (!is_array($config)) throw new RuntimeException('Invalid private configuration.', 503);
    if (getenv('MAX_UPLOAD_BYTES') === false && isset($config['MAX_UPLOAD_BYTES']) && is_scalar($config['MAX_UPLOAD_BYTES'])) {
        putenv('MAX_UPLOAD_BYTES='.(string)$config['MAX_UPLOAD_BYTES']);
    }
}
