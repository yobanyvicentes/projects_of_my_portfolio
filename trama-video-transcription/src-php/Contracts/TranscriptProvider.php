<?php
declare(strict_types=1);
namespace Trama\Contracts;

interface TranscriptProvider
{
    public function id(): string;
    public function checkConnection(string $apiKey, string $model): void;
    public function analyze(string $bytes, string $mimeType, array $options, string $apiKey, string $model): array;
}
