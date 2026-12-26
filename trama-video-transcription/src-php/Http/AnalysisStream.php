<?php
declare(strict_types=1);
namespace Trama\Http;

use Closure;

/**
 * Opt-in response stream for long-running analysis. No media, keys, or provider
 * payloads appear in heartbeat events. The final event retains the JSON contract.
 */
final class AnalysisStream
{
    private ?float $lastBeat = null;
    private ?Closure $writer;
    private Closure $clock;
    private bool $started = false;
    private bool $finished = false;

    public function __construct(?callable $writer = null, ?callable $clock = null)
    {
        $this->writer = $writer === null ? null : Closure::fromCallable($writer);
        $this->clock = Closure::fromCallable($clock ?? static fn(): float => microtime(true));
    }

    public function started(): bool { return $this->started; }

    public function start(): void
    {
        if ($this->started) return;
        $this->started = true;
        if ($this->writer === null) {
            header('Content-Type: application/x-ndjson; charset=utf-8');
            header('X-Accel-Buffering: no');
            ini_set('zlib.output_compression', '0');
            while (ob_get_level() > 0) {
                if (!ob_end_clean()) break;
            }
        }
        $this->heartbeat();
    }

    public function heartbeat(): void
    {
        if (!$this->started || $this->finished) return;
        $now = ($this->clock)();
        if ($this->lastBeat !== null && $now - $this->lastBeat < 5) return;
        $this->lastBeat = $now;
        // Pad to cross typical 4KB server/proxy output buffer thresholds.
        $this->emit(['type'=>'heartbeat'], true);
    }

    public function finish(int $status, array $body): void
    {
        if (!$this->started || $this->finished) return;
        $this->finished = true;
        $this->emit(['type'=>'result', 'status'=>$status, 'payload'=>$body]);
    }

    private function emit(array $event, bool $pad = false): void
    {
        $line = json_encode($event, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE | JSON_THROW_ON_ERROR)
            .($pad ? str_repeat(' ', 4096) : '')."\n";
        if ($this->writer !== null) {
            ($this->writer)($line);
        } else {
            echo $line;
            flush();
        }
    }
}
