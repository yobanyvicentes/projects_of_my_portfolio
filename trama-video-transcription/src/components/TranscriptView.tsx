import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  MessageSquarePlus,
  Pause,
  Pencil,
  Play,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  ANNOTATION_CATEGORY_LABELS,
  PAUSE_TYPE_LABELS,
  type AnnotationCategory,
  type SegmentFilters,
  type TranscriptDocument,
  type TranscriptOverlap,
  type TranscriptPause,
  type TranscriptSegment,
  type TranscriptStats,
  type VideoContext,
} from '../types/transcript';
import {
  filterSegments,
  formatDurationMs,
  formatTimestamp,
  getSegmentOverlaps,
} from '../utils/transcript';
import { SpeakerTimeline } from './SpeakerTimeline';
import { VideoContextCard } from './VideoContextCard';

interface TranscriptViewProps {
  doc: TranscriptDocument;
  mediaUrl: string | null;
  pauses: TranscriptPause[];
  overlaps: TranscriptOverlap[];
  stats: TranscriptStats;
  pauseThresholdMs: number;
  currentTime: number;
  onSeek: (seconds: number) => void;
  onChangePauseThreshold: (ms: number) => void;
  onRenameSpeaker: (speakerId: string, newLabel: string) => void;
  onAddSpeaker: (label: string, assignToSegmentId?: string) => void;
  onUpdateVideoContext: (next: VideoContext) => void;
  onUpdateSegmentText: (segmentId: string, text: string) => void;
  onUpdateSegmentSpeaker: (segmentId: string, speakerId: string) => void;
  onAddAnnotation: (
    segmentId: string,
    label: string,
    category: AnnotationCategory
  ) => void;
  onRemoveAnnotation: (segmentId: string, annotationId: string) => void;
  onDeleteSegment: (segmentId: string) => void;
}

export function TranscriptView({
  doc,
  mediaUrl,
  pauses,
  overlaps,
  stats,
  pauseThresholdMs,
  currentTime,
  onSeek,
  onChangePauseThreshold,
  onRenameSpeaker,
  onAddSpeaker,
  onUpdateVideoContext,
  onUpdateSegmentText,
  onUpdateSegmentSpeaker,
  onAddAnnotation,
  onRemoveAnnotation,
  onDeleteSegment,
}: TranscriptViewProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [isPlayingDemo, setIsPlayingDemo] = useState(false);
  const [filters, setFilters] = useState<SegmentFilters>({
    query: '',
    speakerId: 'all',
    mode: 'all',
  });
  const [editingSegmentId, setEditingSegmentId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const [annotatingSegmentId, setAnnotatingSegmentId] = useState<string | null>(null);
  const [newAnnLabel, setNewAnnLabel] = useState('');
  const [newAnnCategory, setNewAnnCategory] = useState<AnnotationCategory>('vocal');
  const [editingSpeakerId, setEditingSpeakerId] = useState<string | null>(null);
  const [editingSpeakerName, setEditingSpeakerName] = useState('');
  const [isAddingRosterSpeaker, setIsAddingRosterSpeaker] = useState(false);
  const [newRosterSpeakerName, setNewRosterSpeakerName] = useState('');
  const [segmentSpeakerEditor, setSegmentSpeakerEditor] = useState<{
    segmentId: string;
    mode: 'rename' | 'new';
    speakerId: string;
    value: string;
  } | null>(null);

  const videoContext: VideoContext = doc.video_context ?? {
    setting: doc.metadata.summary ?? '',
    topics: [],
    on_screen_text: [],
    key_actions: [],
  };

  const isRealVideo = Boolean(mediaUrl) && doc.metadata.mime_type.startsWith('video/');
  const isRealAudio = Boolean(mediaUrl) && doc.metadata.mime_type.startsWith('audio/');

  const speakerMap = useMemo(
    () => new Map(doc.speakers.map((s) => [s.id, s])),
    [doc.speakers]
  );

  const visibleSegments = useMemo(
    () => filterSegments(doc.segments, overlaps, filters),
    [doc.segments, overlaps, filters]
  );

  const pauseBeforeSegment = useMemo(() => {
    const map = new Map<string, TranscriptPause>();
    for (const p of pauses) {
      map.set(p.before_segment_id, p);
    }
    return map;
  }, [pauses]);

  function handleSeekAndSync(seconds: number) {
    onSeek(seconds);
    const el = videoRef.current;
    if (el && Math.abs(el.currentTime - seconds) > 0.25) {
      el.currentTime = seconds;
    }
  }

  useEffect(() => {
    if (mediaUrl || !isPlayingDemo) return;
    const timer = window.setInterval(() => {
      onSeek(currentTime + 0.25 >= stats.duration_seconds ? 0 : currentTime + 0.25);
    }, 250);
    return () => window.clearInterval(timer);
  }, [isPlayingDemo, mediaUrl, currentTime, stats.duration_seconds, onSeek]);

  function startEditSegment(seg: TranscriptSegment) {
    setEditingSegmentId(seg.id);
    setEditingText(seg.text);
  }

  function saveEditSegment(segmentId: string) {
    const trimmed = editingText.trim();
    if (trimmed) {
      onUpdateSegmentText(segmentId, trimmed);
    }
    setEditingSegmentId(null);
    setEditingText('');
  }

  function submitAnnotation(segmentId: string) {
    const trimmed = newAnnLabel.trim();
    if (!trimmed) return;
    onAddAnnotation(segmentId, trimmed, newAnnCategory);
    setNewAnnLabel('');
    setAnnotatingSegmentId(null);
  }

  function commitSpeakerRename(speakerId: string) {
    const trimmed = editingSpeakerName.trim();
    if (trimmed) {
      onRenameSpeaker(speakerId, trimmed);
    }
    setEditingSpeakerId(null);
    setEditingSpeakerName('');
  }

  function submitRosterSpeaker() {
    const trimmed = newRosterSpeakerName.trim();
    if (trimmed) {
      onAddSpeaker(trimmed);
    }
    setNewRosterSpeakerName('');
    setIsAddingRosterSpeaker(false);
  }

  function submitSegmentSpeakerEditor() {
    if (!segmentSpeakerEditor) return;
    const trimmed = segmentSpeakerEditor.value.trim();
    if (trimmed) {
      if (segmentSpeakerEditor.mode === 'rename') {
        onRenameSpeaker(segmentSpeakerEditor.speakerId, trimmed);
      } else {
        onAddSpeaker(trimmed, segmentSpeakerEditor.segmentId);
      }
    }
    setSegmentSpeakerEditor(null);
  }

  return (
    <div className="mx-auto max-w-[1440px] space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      {/* Top context & player row */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        <div className="lg:col-span-5">
          <div className="overflow-hidden rounded-lg border border-[#E2E4E7] bg-white">
            {isRealVideo && mediaUrl ? (
              <video
                ref={videoRef}
                src={mediaUrl}
                controls
                onTimeUpdate={(e) => onSeek(e.currentTarget.currentTime)}
                className="aspect-video w-full bg-[#14171A] object-contain"
              />
            ) : isRealAudio && mediaUrl ? (
              <div className="p-5">
                <p className="text-sm font-semibold text-[#14171A] truncate">
                  {doc.metadata.source_filename}
                </p>
                <p className="mt-0.5 text-xs text-[#6C7480]">
                  Synchronized audio track
                </p>
                <audio
                  ref={videoRef as React.RefObject<HTMLAudioElement>}
                  src={mediaUrl}
                  controls
                  onTimeUpdate={(e) => onSeek(e.currentTarget.currentTime)}
                  className="mt-4 w-full"
                />
              </div>
            ) : (
              <div className="p-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-[#14171A]">
                      {doc.metadata.source_filename}
                    </p>
                    <p className="mt-0.5 text-xs text-[#6C7480]">
                      Interactive sample · Simulated timestamp playback
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label={isPlayingDemo ? 'Pause walkthrough' : 'Play walkthrough'}
                    onClick={() => setIsPlayingDemo((p) => !p)}
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-[#0F5C6E] text-white hover:bg-[#0B4755] transition-colors"
                  >
                    {isPlayingDemo ? (
                      <Pause className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Play className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                </div>

                <div className="mt-5">
                  <input
                    type="range"
                    aria-label="Timeline position"
                    min={0}
                    max={stats.duration_seconds}
                    step={0.1}
                    value={Math.min(currentTime, stats.duration_seconds)}
                    onChange={(e) => onSeek(Number(e.target.value))}
                    className="w-full accent-[#0F5C6E]"
                  />
                  <div className="mt-1 flex justify-between font-mono text-[11px] tabular-nums text-[#6C7480]">
                    <span>{formatTimestamp(currentTime)}</span>
                    <span>{formatTimestamp(stats.duration_seconds)}</span>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Summary & KPI Strip */}
        <div className="flex flex-col justify-between space-y-5 lg:col-span-7">
          <div>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h1 className="text-xl font-bold tracking-tight text-[#14171A]">
                {doc.metadata.source_filename}
              </h1>
              <span className="text-xs text-[#6C7480] font-mono tabular-nums">
                {doc.metadata.language.toUpperCase()} · {formatTimestamp(stats.duration_seconds, false)}
              </span>
            </div>
            {doc.metadata.summary && (
              <p className="mt-2 max-w-[70ch] text-sm leading-relaxed text-[#4A515A]">
                {doc.metadata.summary}
              </p>
            )}
          </div>

          <dl className="grid grid-cols-2 divide-y divide-[#E2E4E7] border-t border-b border-[#E2E4E7] sm:grid-cols-3 lg:grid-cols-6 lg:divide-y-0 lg:divide-x">
            {[
              { label: 'Speakers', value: String(stats.speaker_count) },
              { label: 'Words', value: String(stats.word_count) },
              { label: 'Pauses', value: String(stats.pause_count) },
              { label: 'Overlaps', value: String(stats.overlap_count) },
              { label: 'Annotations', value: String(stats.annotation_count) },
              { label: 'Duration', value: formatTimestamp(stats.duration_seconds, false) },
            ].map((item) => (
              <div key={item.label} className="py-3 pr-3 lg:px-3.5 first:lg:pl-0 last:lg:pr-0">
                <dt className="text-xs text-[#6C7480]">{item.label}</dt>
                <dd className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#14171A]">
                  {item.value}
                </dd>
              </div>
            ))}
          </dl>

          {/* Editable speaker roster */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
            <span className="text-xs font-medium text-[#6C7480]">Speakers:</span>
            {doc.speakers.map((sp) => (
              <div key={sp.id} className="inline-flex items-center gap-1.5">
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-[2px]"
                  style={{ backgroundColor: sp.color }}
                  aria-hidden="true"
                />
                {editingSpeakerId === sp.id ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      commitSpeakerRename(sp.id);
                    }}
                    className="inline-flex items-center gap-1"
                  >
                    <input
                      autoFocus
                      type="text"
                      aria-label={`New name for ${sp.label}`}
                      value={editingSpeakerName}
                      onChange={(e) => setEditingSpeakerName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          setEditingSpeakerId(null);
                          setEditingSpeakerName('');
                        }
                      }}
                      onBlur={() => commitSpeakerRename(sp.id)}
                      className="w-36 rounded border border-[#0F5C6E] bg-white px-2 py-0.5 text-xs text-[#14171A]"
                    />
                  </form>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingSpeakerId(sp.id);
                      setEditingSpeakerName(sp.label);
                    }}
                    title={`Rename "${sp.label}" across the entire transcript`}
                    className="group inline-flex items-center gap-1 text-xs font-medium text-[#14171A] hover:text-[#0F5C6E] transition-colors"
                  >
                    <span>{sp.label}</span>
                    <Pencil
                      className="h-3 w-3 text-[#8A929E] group-hover:text-[#0F5C6E] transition-colors"
                      aria-hidden="true"
                    />
                  </button>
                )}
              </div>
            ))}

            {isAddingRosterSpeaker ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  submitRosterSpeaker();
                }}
                className="inline-flex items-center gap-1.5"
              >
                <input
                  autoFocus
                  type="text"
                  aria-label="New speaker name"
                  placeholder="e.g., Camila"
                  value={newRosterSpeakerName}
                  onChange={(e) => setNewRosterSpeakerName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      setIsAddingRosterSpeaker(false);
                      setNewRosterSpeakerName('');
                    }
                  }}
                  className="w-32 rounded border border-[#0F5C6E] bg-white px-2 py-0.5 text-xs text-[#14171A]"
                />
                <button
                  type="submit"
                  aria-label="Save new speaker"
                  className="rounded bg-[#0F5C6E] p-1 text-white hover:bg-[#0B4755]"
                >
                  <Check className="h-3 w-3" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-label="Cancel new speaker"
                  onClick={() => {
                    setIsAddingRosterSpeaker(false);
                    setNewRosterSpeakerName('');
                  }}
                  className="rounded p-1 text-[#6C7480] hover:bg-[#EFEFED]"
                >
                  <X className="h-3 w-3" aria-hidden="true" />
                </button>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setIsAddingRosterSpeaker(true);
                  setNewRosterSpeakerName('');
                }}
                className="inline-flex items-center gap-1 rounded border border-dashed border-[#C8CDD5] px-2 py-0.5 text-xs font-medium text-[#4A515A] hover:border-[#0F5C6E] hover:text-[#0F5C6E] transition-colors"
              >
                <Plus className="h-3 w-3" aria-hidden="true" />
                <span>Add speaker</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* General video context overview */}
      <VideoContextCard
        context={videoContext}
        currentTime={currentTime}
        onSeek={handleSeekAndSync}
        onUpdateContext={onUpdateVideoContext}
      />

      {/* Compact multi-track speaker timeline */}
      <SpeakerTimeline
        speakers={doc.speakers}
        segments={doc.segments}
        pauses={pauses}
        overlaps={overlaps}
        durationSeconds={stats.duration_seconds}
        currentTime={currentTime}
        compact
        onSeek={handleSeekAndSync}
      />

      {/* Filter & pause threshold toolbar */}
      <div className="flex flex-col gap-4 border-b border-[#E2E4E7] pb-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative w-full sm:w-64">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6C7480]"
              aria-hidden="true"
            />
            <input
              type="search"
              aria-label="Search transcript or annotations"
              placeholder="Search text or annotations..."
              value={filters.query}
              onChange={(e) => setFilters({ ...filters, query: e.target.value })}
              className="w-full rounded-md border border-[#E2E4E7] bg-white py-2 pl-9 pr-3 text-xs text-[#14171A] placeholder:text-[#8A929E] hover:border-[#C8CDD5]"
            />
          </div>

          <select
            aria-label="Filter by speaker"
            value={filters.speakerId}
            onChange={(e) => setFilters({ ...filters, speakerId: e.target.value })}
            className="rounded-md border border-[#E2E4E7] bg-white px-3 py-2 text-xs font-medium text-[#14171A] hover:border-[#C8CDD5]"
          >
            <option value="all">All speakers</option>
            {doc.speakers.map((sp) => (
              <option key={sp.id} value={sp.id}>
                {sp.label}
              </option>
            ))}
          </select>

          <div
            role="group"
            aria-label="Quick segment filter"
            className="inline-flex items-center rounded-md bg-[#EFEFED] p-0.5"
          >
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'overlaps', label: 'Overlaps' },
                { id: 'annotated', label: 'Annotated' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFilters({ ...filters, mode: opt.id })}
                className={`whitespace-nowrap rounded-[5px] px-3 py-1.5 text-xs font-medium transition-colors ${
                  filters.mode === opt.id
                    ? 'bg-white text-[#14171A] shadow-xs'
                    : 'text-[#4A515A] hover:text-[#14171A]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-3">
          <label
            htmlFor="live-pause-slider"
            className="whitespace-nowrap text-xs font-medium text-[#4A515A]"
          >
            Pause threshold
          </label>
          <input
            id="live-pause-slider"
            type="range"
            min={200}
            max={3000}
            step={50}
            value={pauseThresholdMs}
            onChange={(e) => onChangePauseThreshold(Number(e.target.value))}
            className="w-28 accent-[#0F5C6E] sm:w-36"
          />
          <span className="w-16 text-right font-mono text-xs font-medium tabular-nums text-[#0F5C6E]">
            {pauseThresholdMs} ms
          </span>
        </div>
      </div>

      {/* Transcript stream */}
      <div className="overflow-hidden rounded-lg border border-[#E2E4E7] bg-white">
        {visibleSegments.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-medium text-[#14171A]">
              No segments match your current filter.
            </p>
            <button
              type="button"
              onClick={() =>
                setFilters({ query: '', speakerId: 'all', mode: 'all' })
              }
              className="mt-3 text-xs font-medium text-[#0F5C6E] hover:underline"
            >
              Clear filters
            </button>
          </div>
        ) : (
          <div className="divide-y divide-[#E2E4E7]">
            {visibleSegments.map((seg) => {
              const speaker = speakerMap.get(seg.speaker_id);
              const segOverlaps = getSegmentOverlaps(seg.id, overlaps);
              const pauseBefore =
                filters.mode === 'all' && filters.speakerId === 'all' && !filters.query
                  ? pauseBeforeSegment.get(seg.id)
                  : undefined;
              const isCurrent =
                currentTime >= seg.start && currentTime <= seg.end;
              const isEditing = editingSegmentId === seg.id;
              const isAnnotating = annotatingSegmentId === seg.id;

              return (
                <div key={seg.id}>
                  {pauseBefore && (
                    <div className="flex items-center justify-between gap-4 border-b border-[#E2E4E7] bg-[#FAFAFA] px-4 py-1.5 sm:px-6">
                      <button
                        type="button"
                        onClick={() => handleSeekAndSync(pauseBefore.start)}
                        className="inline-flex items-center gap-2 text-xs text-[#6C7480] hover:text-[#14171A] transition-colors"
                      >
                        <span className="font-mono tabular-nums">
                          {formatTimestamp(pauseBefore.start)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-medium text-[#4A515A]">
                          {PAUSE_TYPE_LABELS[pauseBefore.type]}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          {formatDurationMs(pauseBefore.duration_ms)}
                        </span>
                      </button>
                      <span className="hidden h-px flex-1 bg-[#E2E4E7] sm:block" aria-hidden="true" />
                      <span className="hidden text-[11px] text-[#8A929E] sm:inline">
                        Detected silence
                      </span>
                    </div>
                  )}

                  <article
                    className={`group px-4 py-4 transition-colors sm:px-6 ${
                      isCurrent ? 'bg-[#E9F2F4]/60' : 'hover:bg-[#FAFAFA]'
                    }`}
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:gap-6">
                      {/* Left column: Timestamp + Speaker */}
                      <div className="flex shrink-0 items-center justify-between gap-3 sm:w-48 sm:flex-col sm:items-start sm:gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleSeekAndSync(seg.start)}
                          className="font-mono text-xs font-medium tabular-nums text-[#0F5C6E] hover:underline"
                        >
                          {formatTimestamp(seg.start)} – {formatTimestamp(seg.end)}
                        </button>
                        {segmentSpeakerEditor?.segmentId === seg.id ? (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              submitSegmentSpeakerEditor();
                            }}
                            className="w-full space-y-1.5"
                          >
                            <input
                              autoFocus
                              type="text"
                              aria-label={
                                segmentSpeakerEditor.mode === 'rename'
                                  ? `Rename speaker ${speaker?.label ?? seg.speaker_id}`
                                  : `Custom speaker name for segment ${seg.id}`
                              }
                              placeholder={
                                segmentSpeakerEditor.mode === 'rename'
                                  ? 'New name (e.g., Camila)'
                                  : 'e.g., Camila'
                              }
                              value={segmentSpeakerEditor.value}
                              onChange={(e) =>
                                setSegmentSpeakerEditor({
                                  ...segmentSpeakerEditor,
                                  value: e.target.value,
                                })
                              }
                              onKeyDown={(e) => {
                                if (e.key === 'Escape') setSegmentSpeakerEditor(null);
                              }}
                              className="w-full rounded border border-[#0F5C6E] bg-white px-2 py-1 text-xs font-medium text-[#14171A]"
                            />
                            <div className="flex items-center gap-1.5">
                              <button
                                type="submit"
                                className="rounded bg-[#0F5C6E] px-2 py-0.5 text-[11px] font-medium text-white hover:bg-[#0B4755]"
                              >
                                {segmentSpeakerEditor.mode === 'rename'
                                  ? 'Rename all'
                                  : 'Assign'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setSegmentSpeakerEditor(null)}
                                className="text-[11px] text-[#6C7480] hover:text-[#14171A]"
                              >
                                Cancel
                              </button>
                            </div>
                          </form>
                        ) : (
                          <div className="flex items-center gap-1.5 min-w-0 w-full">
                            <span
                              className="h-2.5 w-2.5 shrink-0 rounded-[2px]"
                              style={{ backgroundColor: speaker?.color ?? '#6C7480' }}
                              aria-hidden="true"
                            />
                            <select
                              aria-label={`Speaker for segment ${seg.id}`}
                              value={seg.speaker_id}
                              onChange={(e) => {
                                const val = e.target.value;
                                if (val === '__rename__') {
                                  setSegmentSpeakerEditor({
                                    segmentId: seg.id,
                                    mode: 'rename',
                                    speakerId: seg.speaker_id,
                                    value: speaker?.label ?? '',
                                  });
                                } else if (val === '__new__') {
                                  setSegmentSpeakerEditor({
                                    segmentId: seg.id,
                                    mode: 'new',
                                    speakerId: seg.speaker_id,
                                    value: '',
                                  });
                                } else {
                                  onUpdateSegmentSpeaker(seg.id, val);
                                }
                              }}
                              className="max-w-[156px] truncate rounded border border-transparent bg-transparent py-0.5 pr-1 text-xs font-semibold text-[#14171A] hover:border-[#E2E4E7] hover:bg-white"
                            >
                              {doc.speakers.map((sp) => (
                                <option key={sp.id} value={sp.id}>
                                  {sp.label}
                                </option>
                              ))}
                              <option value="__rename__">
                                Rename &ldquo;{speaker?.label ?? seg.speaker_id}&rdquo;…
                              </option>
                              <option value="__new__">+ Custom name…</option>
                            </select>
                          </div>
                        )}
                      </div>

                      {/* Middle column: Text, Overlap notice, Annotations */}
                      <div className="min-w-0 flex-1">
                        {isEditing ? (
                          <div className="space-y-2">
                            <textarea
                              autoFocus
                              rows={3}
                              aria-label="Edit segment text"
                              value={editingText}
                              onChange={(e) => setEditingText(e.target.value)}
                              className="w-full rounded-md border border-[#0F5C6E] bg-white p-2.5 text-sm leading-relaxed text-[#14171A]"
                            />
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => saveEditSegment(seg.id)}
                                className="inline-flex items-center gap-1 rounded bg-[#0F5C6E] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#0B4755]"
                              >
                                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingSegmentId(null)}
                                className="rounded border border-[#E2E4E7] bg-white px-3 py-1.5 text-xs font-medium text-[#4A515A] hover:bg-[#F6F6F4]"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          <p className="max-w-[72ch] text-[15px] leading-[1.6] text-[#14171A]">
                            {seg.text}
                          </p>
                        )}

                        {/* Overlap inline metadata */}
                        {segOverlaps.length > 0 && (
                          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#92400E]">
                            {segOverlaps.map((ov) => {
                              const otherNames = ov.speaker_ids
                                .filter((id) => id !== seg.speaker_id)
                                .map((id) => speakerMap.get(id)?.label ?? id)
                                .join(', ');
                              return (
                                <button
                                  key={ov.id}
                                  type="button"
                                  onClick={() => handleSeekAndSync(ov.start)}
                                  className="inline-flex items-center gap-1.5 font-medium hover:underline"
                                >
                                  <span
                                    aria-hidden="true"
                                    className="inline-block h-2.5 w-2.5 rounded-[2px] border border-[#B45309]/50 overlap-hatch"
                                  />
                                  <span>
                                    Overlap with {otherNames || 'another speaker'}
                                  </span>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-mono tabular-nums">
                                    {formatDurationMs(ov.duration_ms)}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        )}

                        {/* Annotations inline unboxed metadata */}
                        {(seg.annotations.length > 0 || isAnnotating) && (
                          <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-[#4A515A]">
                            {seg.annotations.map((ann) => (
                              <span
                                key={ann.id}
                                className="inline-flex items-center gap-1"
                              >
                                <span className="text-[#6C7480]">
                                  {ANNOTATION_CATEGORY_LABELS[ann.category]}:
                                </span>
                                <span className="font-medium text-[#14171A]">
                                  [{ann.label}]
                                </span>
                                <button
                                  type="button"
                                  aria-label={`Remove annotation ${ann.label}`}
                                  onClick={() => onRemoveAnnotation(seg.id, ann.id)}
                                  className="ml-0.5 text-[#8A929E] hover:text-[#B91C1C]"
                                >
                                  <X className="h-3 w-3" aria-hidden="true" />
                                </button>
                              </span>
                            ))}
                          </div>
                        )}

                        {isAnnotating && (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              submitAnnotation(seg.id);
                            }}
                            className="mt-2.5 flex flex-wrap items-center gap-2"
                          >
                            <select
                              aria-label="Annotation category"
                              value={newAnnCategory}
                              onChange={(e) =>
                                setNewAnnCategory(e.target.value as AnnotationCategory)
                              }
                              className="rounded border border-[#E2E4E7] bg-white px-2 py-1 text-xs text-[#14171A]"
                            >
                              {Object.entries(ANNOTATION_CATEGORY_LABELS).map(
                                ([key, label]) => (
                                  <option key={key} value={key}>
                                    {label}
                                  </option>
                                )
                              )}
                            </select>
                            <input
                              autoFocus
                              type="text"
                              aria-label="New annotation text"
                              placeholder="e.g., laughter, emphasis, pause..."
                              value={newAnnLabel}
                              onChange={(e) => setNewAnnLabel(e.target.value)}
                              className="w-48 rounded border border-[#E2E4E7] bg-white px-2.5 py-1 text-xs text-[#14171A]"
                            />
                            <button
                              type="submit"
                              className="rounded bg-[#0F5C6E] px-2.5 py-1 text-xs font-medium text-white hover:bg-[#0B4755]"
                            >
                              Add
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setAnnotatingSegmentId(null);
                                setNewAnnLabel('');
                              }}
                              className="text-xs text-[#6C7480] hover:text-[#14171A]"
                            >
                              Cancel
                            </button>
                          </form>
                        )}
                      </div>

                      {/* Right column: Actions */}
                      <div className="flex shrink-0 items-center gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100 transition-opacity">
                        <button
                          type="button"
                          aria-label={`Edit text for segment ${seg.id}`}
                          onClick={() => startEditSegment(seg)}
                          className="rounded p-1.5 text-[#6C7480] hover:bg-[#EFEFED] hover:text-[#14171A]"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Add annotation to segment ${seg.id}`}
                          onClick={() => {
                            setAnnotatingSegmentId(seg.id);
                            setNewAnnLabel('');
                          }}
                          className="rounded p-1.5 text-[#6C7480] hover:bg-[#EFEFED] hover:text-[#0F5C6E]"
                        >
                          <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete segment ${seg.id}`}
                          onClick={() => onDeleteSegment(seg.id)}
                          className="rounded p-1.5 text-[#6C7480] hover:bg-[#FDF2F2] hover:text-[#B91C1C]"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  </article>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
