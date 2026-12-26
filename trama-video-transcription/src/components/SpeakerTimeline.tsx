import { useMemo } from 'react';
import type {
  SpeakerProfile,
  TranscriptOverlap,
  TranscriptPause,
  TranscriptSegment,
} from '../types/transcript';
import { formatDurationMs, formatTimestamp } from '../utils/transcript';

interface SpeakerTimelineProps {
  speakers: SpeakerProfile[];
  segments: TranscriptSegment[];
  pauses: TranscriptPause[];
  overlaps: TranscriptOverlap[];
  durationSeconds: number;
  currentTime: number;
  zoom?: number;
  compact?: boolean;
  onSeek: (seconds: number) => void;
}

export function SpeakerTimeline({
  speakers,
  segments,
  pauses,
  overlaps,
  durationSeconds,
  currentTime,
  zoom = 1,
  compact = false,
  onSeek,
}: SpeakerTimelineProps) {
  const safeDuration = Math.max(1, durationSeconds);
  const trackWidthPercent = Math.max(100, zoom * 100);

  const ticks = useMemo(() => {
    const count = zoom >= 4 ? 16 : zoom >= 2 ? 10 : 6;
    const step = safeDuration / count;
    return Array.from({ length: count + 1 }, (_, i) => Math.min(safeDuration, i * step));
  }, [safeDuration, zoom]);

  const playheadPercent = Math.min(100, Math.max(0, (currentTime / safeDuration) * 100));

  function handleTrackClick(e: React.MouseEvent<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    onSeek(Math.round(ratio * safeDuration * 100) / 100);
  }

  return (
    <div className="rounded-lg border border-[#E2E4E7] bg-white">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E4E7] px-4 py-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[#4A515A]">
          <span className="font-semibold text-[#14171A]">Speaker tracks</span>
          <span aria-hidden="true" className="hidden sm:inline text-[#C8CDD5]">·</span>
          <span className="whitespace-nowrap">
            <span className="inline-block h-2.5 w-3 align-middle mr-1.5 rounded-[2px] border border-[#B45309]/60 overlap-hatch" />
            Overlaps ({overlaps.length})
          </span>
          <span className="whitespace-nowrap">
            <span className="inline-block h-2.5 w-3 align-middle mr-1.5 rounded-[2px] bg-[#EFEFED] border border-[#CBD5E1]" />
            Pauses ({pauses.length})
          </span>
        </div>
        <span className="font-mono tabular-nums text-[#6C7480] whitespace-nowrap">
          {formatTimestamp(currentTime, false)} / {formatTimestamp(safeDuration, false)}
        </span>
      </div>

      <div className="overflow-x-auto">
        <div
          className="relative"
          style={{ width: `${trackWidthPercent}%`, minWidth: '100%' }}
        >
          {/* Ruler */}
          <div className="flex border-b border-[#E2E4E7] bg-[#FAFAFA]">
            <div className="w-36 shrink-0 border-r border-[#E2E4E7] px-3 py-1.5 text-[11px] font-medium text-[#6C7480]">
              Time
            </div>
            <div
              onClick={handleTrackClick}
              role="presentation"
              className="relative h-7 flex-1 cursor-pointer select-none"
            >
              {ticks.map((tick, idx) => {
                const left = (tick / safeDuration) * 100;
                return (
                  <span
                    key={`${tick}-${idx}`}
                    style={{ left: `${left}%` }}
                    className={`absolute top-1.5 font-mono text-[10px] tabular-nums text-[#6C7480] ${
                      idx === ticks.length - 1
                        ? '-translate-x-full pr-1'
                        : idx === 0
                          ? 'pl-1'
                          : '-translate-x-1/2'
                    }`}
                  >
                    {formatTimestamp(tick, false)}
                  </span>
                );
              })}
            </div>
          </div>

          {/* Speaker lanes */}
          <div className="divide-y divide-[#E2E4E7]">
            {speakers.map((speaker) => {
              const spSegments = segments.filter((s) => s.speaker_id === speaker.id);
              return (
                <div key={speaker.id} className="flex">
                  <div className="flex w-36 shrink-0 items-center gap-2 border-r border-[#E2E4E7] px-3 py-2">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-[2px]"
                      style={{ backgroundColor: speaker.color }}
                      aria-hidden="true"
                    />
                    <span className="truncate text-xs font-medium text-[#14171A]">
                      {speaker.label}
                    </span>
                  </div>
                  <div
                    onClick={handleTrackClick}
                    role="presentation"
                    className={`relative flex-1 cursor-pointer ${compact ? 'h-9' : 'h-12'}`}
                  >
                    {/* Pause intervals behind speech blocks */}
                    {pauses.map((pause) => {
                      const left = (pause.start / safeDuration) * 100;
                      const width = ((pause.end - pause.start) / safeDuration) * 100;
                      return (
                        <div
                          key={`${speaker.id}-${pause.id}`}
                          title={`${pause.type} pause: ${formatDurationMs(pause.duration_ms)}`}
                          style={{ left: `${left}%`, width: `${Math.max(0.3, width)}%` }}
                          className="pointer-events-none absolute inset-y-1 bg-[#F1F2F4]"
                        />
                      );
                    })}

                    {/* Overlap bands */}
                    {overlaps.map((ov) => {
                      const left = (ov.start / safeDuration) * 100;
                      const width = ((ov.end - ov.start) / safeDuration) * 100;
                      const involvesSpeaker = ov.speaker_ids.includes(speaker.id);
                      if (!involvesSpeaker) return null;
                      return (
                        <div
                          key={`${speaker.id}-${ov.id}`}
                          style={{ left: `${left}%`, width: `${Math.max(0.4, width)}%` }}
                          className="pointer-events-none absolute inset-y-0 z-10 border-x border-[#B45309]/40 overlap-hatch"
                        />
                      );
                    })}

                    {/* Speech blocks */}
                    {spSegments.map((seg) => {
                      const left = (seg.start / safeDuration) * 100;
                      const width = ((seg.end - seg.start) / safeDuration) * 100;
                      const isActive =
                        currentTime >= seg.start && currentTime <= seg.end;
                      return (
                        <button
                          key={seg.id}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSeek(seg.start);
                          }}
                          title={`${speaker.label} (${formatTimestamp(seg.start, false)} – ${formatTimestamp(seg.end, false)}): ${seg.text}`}
                          aria-label={`Jump to ${speaker.label} at ${formatTimestamp(seg.start, false)}`}
                          style={{
                            left: `${left}%`,
                            width: `${Math.max(0.6, width)}%`,
                            backgroundColor: speaker.color,
                            opacity: isActive ? 1 : 0.78,
                          }}
                          className={`absolute top-1.5 bottom-1.5 z-20 rounded-[3px] text-left transition-opacity hover:opacity-100 ${
                            isActive ? 'ring-2 ring-[#14171A] ring-offset-1' : ''
                          }`}
                        >
                          {!compact && width > 6 && (
                            <span className="block truncate px-1.5 text-[10px] font-medium leading-[34px] text-white">
                              {seg.text}
                            </span>
                          )}
                        </button>
                      );
                    })}

                    {/* Playhead */}
                    <div
                      style={{ left: `${playheadPercent}%` }}
                      className="pointer-events-none absolute inset-y-0 z-30 w-[1.5px] bg-[#14171A]"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
