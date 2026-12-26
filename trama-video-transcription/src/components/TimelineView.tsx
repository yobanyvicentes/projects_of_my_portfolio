import { useMemo, useState } from 'react';
import {
  PAUSE_TYPE_LABELS,
  type TranscriptDocument,
  type TranscriptOverlap,
  type TranscriptPause,
  type TranscriptStats,
} from '../types/transcript';
import { formatDurationMs, formatTimestamp } from '../utils/transcript';
import { SpeakerTimeline } from './SpeakerTimeline';

interface TimelineViewProps {
  doc: TranscriptDocument;
  pauses: TranscriptPause[];
  overlaps: TranscriptOverlap[];
  stats: TranscriptStats;
  pauseThresholdMs: number;
  currentTime: number;
  onSeekAndOpenTranscript: (seconds: number) => void;
  onChangePauseThreshold: (ms: number) => void;
}

export function TimelineView({
  doc,
  pauses,
  overlaps,
  stats,
  pauseThresholdMs,
  currentTime,
  onSeekAndOpenTranscript,
  onChangePauseThreshold,
}: TimelineViewProps) {
  const [zoom, setZoom] = useState<number>(1);
  const speakerLookup = useMemo(
    () => new Map(doc.speakers.map((s) => [s.id, s.label])),
    [doc.speakers]
  );

  return (
    <div className="mx-auto max-w-[1440px] space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#14171A]">
            Conversation timeline
          </h1>
          <p className="mt-1 text-sm text-[#4A515A]">
            Inspect speaking time distribution, simultaneous overlaps, and every detected silence.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2">
            <label
              htmlFor="timeline-pause-slider"
              className="whitespace-nowrap text-xs font-medium text-[#4A515A]"
            >
              Pause threshold
            </label>
            <input
              id="timeline-pause-slider"
              type="range"
              min={200}
              max={3000}
              step={50}
              value={pauseThresholdMs}
              onChange={(e) => onChangePauseThreshold(Number(e.target.value))}
              className="w-28 accent-[#0F5C6E]"
            />
            <span className="w-14 text-right font-mono text-xs font-medium tabular-nums text-[#0F5C6E]">
              {pauseThresholdMs} ms
            </span>
          </div>

          <div
            role="group"
            aria-label="Timeline zoom"
            className="inline-flex items-center rounded-md bg-[#EFEFED] p-0.5"
          >
            {[1, 2, 4].map((value) => (
              <button
                key={value}
                type="button"
                onClick={() => setZoom(value)}
                className={`rounded-[5px] px-2.5 py-1 text-xs font-mono font-medium transition-colors ${
                  zoom === value
                    ? 'bg-white text-[#14171A] shadow-xs'
                    : 'text-[#4A515A] hover:text-[#14171A]'
                }`}
              >
                {value}×
              </button>
            ))}
          </div>
        </div>
      </div>

      <SpeakerTimeline
        speakers={doc.speakers}
        segments={doc.segments}
        pauses={pauses}
        overlaps={overlaps}
        durationSeconds={stats.duration_seconds}
        currentTime={currentTime}
        zoom={zoom}
        onSeek={onSeekAndOpenTranscript}
      />

      {/* Speaker talk-time distribution */}
      <section className="rounded-lg border border-[#E2E4E7] bg-white p-5 sm:p-6">
        <h2 className="text-sm font-semibold text-[#14171A]">
          Speaking share by speaker
        </h2>
        <div className="mt-4 space-y-3.5">
          {stats.speakers.map((sp) => (
            <div key={sp.speaker_id} className="space-y-1.5">
              <div className="flex items-baseline justify-between gap-4 text-xs">
                <span className="font-medium text-[#14171A]">{sp.label}</span>
                <span className="font-mono tabular-nums text-[#4A515A]">
                  {sp.speaking_seconds.toFixed(1)} s · {sp.percentage.toFixed(1)}% · {sp.word_count} words
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-[#EFEFED]">
                <div
                  className="h-full rounded-full transition-transform origin-left"
                  style={{
                    width: `${Math.min(100, sp.percentage)}%`,
                    backgroundColor: sp.color,
                  }}
                />
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Tables: Overlaps and Pauses */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="overflow-hidden rounded-lg border border-[#E2E4E7] bg-white">
          <div className="flex items-center justify-between border-b border-[#E2E4E7] px-5 py-3.5">
            <h2 className="text-sm font-semibold text-[#14171A]">
              Detected overlaps
            </h2>
            <span className="font-mono text-xs tabular-nums text-[#6C7480]">
              {overlaps.length} events · {formatDurationMs(stats.total_overlap_ms)}
            </span>
          </div>
          {overlaps.length === 0 ? (
            <p className="px-5 py-8 text-center text-xs text-[#6C7480]">
              No overlapping speech detected in this recording.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#E2E4E7] bg-[#FAFAFA] text-[#6C7480]">
                  <tr>
                    <th className="px-5 py-2.5 font-medium">Interval</th>
                    <th className="px-3 py-2.5 font-medium">Speakers</th>
                    <th className="px-5 py-2.5 text-right font-medium">Duration</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E4E7]">
                  {overlaps.map((ov) => (
                    <tr
                      key={ov.id}
                      className="hover:bg-[#FAFAFA] transition-colors"
                    >
                      <td className="px-5 py-2.5 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onSeekAndOpenTranscript(ov.start)}
                          className="font-mono tabular-nums text-[#0F5C6E] hover:underline"
                        >
                          {formatTimestamp(ov.start, false)} – {formatTimestamp(ov.end, false)}
                        </button>
                      </td>
                      <td className="px-3 py-2.5 text-[#14171A]">
                        {ov.speaker_ids
                          .map((id) => speakerLookup.get(id) ?? id)
                          .join(' & ')}
                      </td>
                      <td className="px-5 py-2.5 text-right font-mono tabular-nums text-[#92400E]">
                        {formatDurationMs(ov.duration_ms)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="overflow-hidden rounded-lg border border-[#E2E4E7] bg-white">
          <div className="flex items-center justify-between border-b border-[#E2E4E7] px-5 py-3.5">
            <h2 className="text-sm font-semibold text-[#14171A]">
              Recorded pauses
            </h2>
            <span className="font-mono text-xs tabular-nums text-[#6C7480]">
              {pauses.length} silences · {formatDurationMs(stats.total_pause_ms)}
            </span>
          </div>
          {pauses.length === 0 ? (
            <p className="px-5 py-8 text-center text-xs text-[#6C7480]">
              No silences at or above {pauseThresholdMs} ms.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#E2E4E7] bg-[#FAFAFA] text-[#6C7480]">
                  <tr>
                    <th className="px-5 py-2.5 font-medium">Interval</th>
                    <th className="px-3 py-2.5 font-medium">Type</th>
                    <th className="px-3 py-2.5 font-medium">Transition</th>
                    <th className="px-5 py-2.5 text-right font-medium">Duration</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E4E7]">
                  {pauses.map((pause) => (
                    <tr
                      key={pause.id}
                      className="hover:bg-[#FAFAFA] transition-colors"
                    >
                      <td className="px-5 py-2.5 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onSeekAndOpenTranscript(pause.start)}
                          className="font-mono tabular-nums text-[#0F5C6E] hover:underline"
                        >
                          {formatTimestamp(pause.start, false)} – {formatTimestamp(pause.end, false)}
                        </button>
                      </td>
                      <td className="px-3 py-2.5 text-[#14171A]">
                        {PAUSE_TYPE_LABELS[pause.type]}
                      </td>
                      <td className="px-3 py-2.5 text-[#4A515A]">
                        {speakerLookup.get(pause.after_speaker_id) ?? pause.after_speaker_id}
                        {' → '}
                        {speakerLookup.get(pause.before_speaker_id) ?? pause.before_speaker_id}
                      </td>
                      <td className="px-5 py-2.5 text-right font-mono tabular-nums text-[#14171A]">
                        {formatDurationMs(pause.duration_ms)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
