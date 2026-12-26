<?php
declare(strict_types=1);
namespace Trama;

final class TranscriptNormalizer
{
    private const COLORS = ['#0F5C6E','#B45309','#5B21B6','#047857','#BE123C','#1D4ED8','#9A3412','#334155'];
    private const CATEGORIES = ['vocal','emotion','non_verbal','emphasis','interruption','visual','note'];

    private static function str(mixed $v): string { return is_string($v) ? trim($v) : ''; }
    private static function list(mixed $v): array
    {
        return is_array($v) ? array_values(array_filter(array_map([self::class, 'str'], $v), static fn($s) => $s !== '')) : [];
    }
    private static function sec(mixed $v): float
    {
        if ((is_int($v) || is_float($v)) && is_finite((float)$v)) return max(0, round((float)$v, 3));
        if (!is_string($v)) return 0;
        $v = trim($v);
        if (preg_match('/^\d+(\.\d+)?$/D', $v)) return max(0, round((float)$v, 3));
        $parts = explode(':', $v);
        if (count($parts) !== 2 && count($parts) !== 3) return 0;
        foreach ($parts as $part) if (!is_numeric($part) || (float)$part < 0 || !is_finite((float)$part)) return 0;
        $parts = array_map('floatval', $parts);
        return round(count($parts) === 3 ? $parts[0]*3600+$parts[1]*60+$parts[2] : $parts[0]*60+$parts[1], 3);
    }
    private static function hasTime(mixed $v): bool
    {
        if (is_int($v) || is_float($v)) return is_finite((float)$v) && $v >= 0;
        return is_string($v) && preg_match('/^\d+(?:\.\d+)?(?::\d+(?:\.\d+)?){0,2}$/D', trim($v)) === 1;
    }
    private static function category(mixed $v): string
    {
        $v = strtolower(self::str($v));
        $aliases = ['emocion'=>'emotion','no_verbal'=>'non_verbal','enfasis'=>'emphasis','interrupcion'=>'interruption','nota'=>'note'];
        return in_array($v, self::CATEGORIES, true) ? $v : ($aliases[$v] ?? 'note');
    }
    public static function normalize(array $raw, array $meta): array
    {
        $speakers = [];
        foreach (is_array($raw['speakers'] ?? null) ? $raw['speakers'] : [] as $i => $sp) {
            if (!is_array($sp)) continue;
            $id = self::str($sp['id'] ?? null) ?: 'SPEAKER_'.($i+1);
            $entry = ['id'=>$id, 'label'=>self::str($sp['label'] ?? null) ?: 'Speaker '.($i+1),
                'color'=>self::COLORS[count($speakers) % count(self::COLORS)]];
            if (($role = self::str($sp['role'] ?? null)) !== '') $entry['role'] = $role;
            $speakers[$id] = $entry;
        }
        $segments = [];
        foreach (is_array($raw['segments'] ?? null) ? $raw['segments'] : [] as $i => $s) {
            if (!is_array($s) || ($text = self::str($s['text'] ?? null)) === '') continue;
            if (!self::hasTime($s['start'] ?? null) || !self::hasTime($s['end'] ?? null)) continue;
            $start = self::sec($s['start']);
            $end = self::sec($s['end'] ?? null);
            if ($end < $start) continue;
            $sid = self::str($s['speaker_id'] ?? null) ?: 'SPEAKER_1';
            if (!isset($speakers[$sid])) {
                $speakers[$sid] = ['id'=>$sid, 'label'=>'Speaker '.(count($speakers)+1),
                    'color'=>self::COLORS[count($speakers) % count(self::COLORS)]];
            }
            $anns = [];
            foreach (is_array($s['annotations'] ?? null) ? $s['annotations'] : [] as $j => $a) {
                if (is_string($a)) $a = ['label'=>$a, 'category'=>'note'];
                if (!is_array($a) || ($label = self::str($a['label'] ?? null)) === '') continue;
                $ann = ['id'=>'ann-'.($i+1).'-'.($j+1), 'label'=>$label, 'category'=>self::category($a['category'] ?? null)];
                if (isset($a['at_seconds'])) $ann['at_seconds'] = self::sec($a['at_seconds']);
                if (($note = self::str($a['note'] ?? null)) !== '') $ann['note'] = $note;
                $anns[] = $ann;
            }
            $seg = ['id'=>self::str($s['id'] ?? null) ?: 'seg-'.($i+1), 'speaker_id'=>$sid,
                'start'=>$start, 'end'=>$end, 'text'=>$text, 'annotations'=>$anns];
            if (($jt = self::str($s['jefferson_text'] ?? null)) !== '') $seg['jefferson_text'] = $jt;
            if ((is_int($s['confidence'] ?? null) || is_float($s['confidence'] ?? null)) && is_finite((float)$s['confidence']))
                $seg['confidence'] = min(1, max(0, round((float)$s['confidence'], 2)));
            $segments[] = $seg;
        }
        usort($segments, static fn($a,$b) => ($a['start'] <=> $b['start']) ?: (($a['end'] <=> $b['end']) ?: strcmp($a['id'], $b['id'])));
        $ctx = is_array($raw['video_context'] ?? null) ? $raw['video_context'] : [];
        $actions = [];
        foreach (is_array($ctx['key_actions'] ?? null) ? $ctx['key_actions'] : [] as $i => $a) {
            if (!is_array($a) || !self::hasTime($a['at_seconds'] ?? null) || ($description = self::str($a['description'] ?? null)) === '') continue;
            $actions[] = ['id'=>'ctx-act-'.($i+1), 'at_seconds'=>self::sec($a['at_seconds'] ?? null), 'description'=>$description];
        }
        usort($actions, static fn($a,$b) => $a['at_seconds'] <=> $b['at_seconds']);
        $setting = self::str($ctx['setting'] ?? null) ?: self::str($raw['summary'] ?? null);
        $topics = self::list($ctx['topics'] ?? null);
        $screen = self::list($ctx['on_screen_text'] ?? null);
        $overlaps = [];
        foreach (is_array($raw['overlaps'] ?? null) ? $raw['overlaps'] : [] as $i => $o) {
            if (!is_array($o)) continue;
            $start = self::sec($o['start'] ?? null);
            $end = self::sec($o['end'] ?? null);
            $ms = (int)round(($end-$start)*1000);
            if ($ms < 80) continue;
            $ids = self::list($o['speaker_ids'] ?? null);
            $overlaps[] = ['id'=>'ov-model-'.($i+1), 'start'=>$start, 'end'=>$end, 'duration_ms'=>$ms,
                'speaker_ids'=>$ids,
                'segment_ids'=>self::list($o['segment_ids'] ?? null), 'excerpt'=>self::str($o['excerpt'] ?? null), 'source'=>'detected'];
        }
        $duration = max(self::sec($raw['duration_seconds'] ?? null), ...array_merge([0], array_column($segments, 'end')));
        $metadata = ['source_filename'=>$meta['source_filename'], 'mime_type'=>$meta['mime_type'],
            'file_size_bytes'=>(int)$meta['file_size_bytes'], 'duration_seconds'=>$duration,
            'language'=>self::str($raw['detected_language'] ?? null) ?: $meta['language'],
            'created_at'=>gmdate('Y-m-d\TH:i:s.000\Z'), 'model'=>$meta['model'],
            'pause_threshold_ms'=>(int)$meta['pause_threshold_ms']];
        if (($summary = self::str($raw['summary'] ?? null)) !== '') $metadata['summary'] = $summary;
        $doc = ['schema_version'=>'1.0', 'metadata'=>$metadata];
        if ($setting !== '' || $topics || $screen || $actions)
            $doc['video_context'] = ['setting'=>$setting, 'topics'=>$topics, 'on_screen_text'=>$screen, 'key_actions'=>$actions];
        $doc['speakers'] = array_values($speakers);
        $doc['segments'] = $segments;
        $doc['model_overlaps'] = $overlaps;
        return $doc;
    }
}
