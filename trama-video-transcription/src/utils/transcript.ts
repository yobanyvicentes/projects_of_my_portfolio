import {
  MAX_UPLOAD_BYTES,
  SPEAKER_COLORS,
  SUPPORTED_MEDIA_EXTENSIONS,
  SUPPORTED_MIME_TYPES,
  type AnnotationCategory,
  type ExportOptions,
  type PauseType,
  type SegmentFilters,
  type SpeakerProfile,
  type SpeakerStats,
  type TranscriptAnnotation,
  type TranscriptDocument,
  type TranscriptOverlap,
  type TranscriptPause,
  type TranscriptSegment,
  type TranscriptStats,
  type VideoContext,
  type VideoContextEvent,
} from '../types/transcript';
import {
  buildJeffersonLines,
  buildJeffersonPlainText,
  JEFFERSON_REFERENCE_URL,
} from './jefferson';

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

export function formatTimestamp(seconds: number, includeMs = true): string {
  const safe = Number.isFinite(seconds) && seconds >= 0 ? seconds : 0;
  const totalMs = Math.round(safe * 1000);
  const hours = Math.floor(totalMs / 3_600_000);
  const minutes = Math.floor((totalMs % 3_600_000) / 60_000);
  const secs = Math.floor((totalMs % 60_000) / 1000);
  const ms = totalMs % 1000;

  const base =
    hours > 0
      ? `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
      : `${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

  return includeMs ? `${base}.${String(ms).padStart(3, '0')}` : base;
}

export function formatDurationMs(ms: number): string {
  const safe = Number.isFinite(ms) && ms >= 0 ? ms : 0;
  if (safe < 1000) {
    return `${Math.round(safe)} ms`;
  }
  return `${roundTo(safe / 1000, 1).toFixed(1)} s`;
}

export function parseTimestampToSeconds(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.max(0, roundTo(value, 3));
  }
  if (typeof value !== 'string') {
    return 0;
  }
  const trimmed = value.trim();
  if (!trimmed) return 0;

  // Plain numeric string
  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    return Math.max(0, roundTo(Number(trimmed), 3));
  }

  // MM:SS(.mmm) or HH:MM:SS(.mmm)
  const parts = trimmed.split(':').map((part) => Number(part));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) {
    return 0;
  }
  if (parts.length === 2) {
    return roundTo(parts[0] * 60 + parts[1], 3);
  }
  if (parts.length === 3) {
    return roundTo(parts[0] * 3600 + parts[1] * 60 + parts[2], 3);
  }
  return 0;
}

export function classifyPause(durationMs: number): PauseType {
  if (durationMs < 1000) return 'short';
  if (durationMs <= 2500) return 'medium';
  return 'long';
}

export function sortSegments(segments: TranscriptSegment[]): TranscriptSegment[] {
  return [...segments].sort((a, b) => {
    if (a.start !== b.start) return a.start - b.start;
    if (a.end !== b.end) return a.end - b.end;
    return a.id.localeCompare(b.id);
  });
}

export function detectPauses(
  segments: TranscriptSegment[],
  thresholdMs = 500
): TranscriptPause[] {
  const safeThreshold = Math.max(100, thresholdMs);
  const sorted = sortSegments(segments);
  const pauses: TranscriptPause[] = [];

  if (sorted.length < 2) return pauses;

  // Track the furthest spoken end seen so far so pauses are only emitted during true silence.
  let maxEnd = sorted[0].end;
  let maxEndSegment = sorted[0];

  for (let i = 1; i < sorted.length; i++) {
    const current = sorted[i];
    const gapSeconds = current.start - maxEnd;
    const gapMs = Math.round(gapSeconds * 1000);

    if (gapMs >= safeThreshold) {
      pauses.push({
        id: `pause-${i}-${Math.round(maxEnd * 1000)}`,
        start: roundTo(maxEnd, 3),
        end: roundTo(current.start, 3),
        duration_ms: gapMs,
        type: classifyPause(gapMs),
        after_segment_id: maxEndSegment.id,
        before_segment_id: current.id,
        after_speaker_id: maxEndSegment.speaker_id,
        before_speaker_id: current.speaker_id,
      });
    }

    if (current.end >= maxEnd) {
      maxEnd = current.end;
      maxEndSegment = current;
    }
  }

  return pauses;
}

export function detectOverlaps(
  segments: TranscriptSegment[],
  minOverlapMs = 80
): TranscriptOverlap[] {
  const sorted = sortSegments(segments);
  const overlaps: TranscriptOverlap[] = [];

  for (let i = 0; i < sorted.length; i++) {
    const first = sorted[i];
    for (let j = i + 1; j < sorted.length; j++) {
      const second = sorted[j];
      if (second.start >= first.end) {
        break;
      }
      if (second.speaker_id === first.speaker_id) {
        continue;
      }
      const overlapStart = Math.max(first.start, second.start);
      const overlapEnd = Math.min(first.end, second.end);
      const durationMs = Math.round((overlapEnd - overlapStart) * 1000);

      if (durationMs >= minOverlapMs) {
        const excerptFirst = first.text.trim().slice(0, 48);
        const excerptSecond = second.text.trim().slice(0, 48);
        overlaps.push({
          id: `overlap-${first.id}-${second.id}`,
          start: roundTo(overlapStart, 3),
          end: roundTo(overlapEnd, 3),
          duration_ms: durationMs,
          speaker_ids: [first.speaker_id, second.speaker_id],
          segment_ids: [first.id, second.id],
          excerpt: `${excerptFirst} / ${excerptSecond}`,
          source: 'computed',
        });
      }
    }
  }

  return overlaps.sort((a, b) => a.start - b.start);
}

export function mergeOverlaps(
  computed: TranscriptOverlap[],
  modelOverlaps?: TranscriptOverlap[]
): TranscriptOverlap[] {
  const merged = [...computed];
  if (!modelOverlaps || modelOverlaps.length === 0) return merged;

  for (const candidate of modelOverlaps) {
    const isDuplicate = merged.some(
      (existing) =>
        Math.abs(existing.start - candidate.start) < 0.6 &&
        Math.abs(existing.end - candidate.end) < 0.6
    );
    if (!isDuplicate && candidate.duration_ms >= 80) {
      merged.push(candidate);
    }
  }

  return merged.sort((a, b) => a.start - b.start);
}

export function countWords(text: string): number {
  const cleaned = text.trim();
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).filter(Boolean).length;
}

export function computeTranscriptStats(
  doc: TranscriptDocument,
  pauseThresholdMs: number
): TranscriptStats {
  const sorted = sortSegments(doc.segments);
  const pauses = detectPauses(sorted, pauseThresholdMs);
  const overlaps = mergeOverlaps(detectOverlaps(sorted), doc.model_overlaps);

  const maxSegmentEnd = sorted.reduce((acc, s) => Math.max(acc, s.end), 0);
  const durationSeconds = roundTo(
    Math.max(doc.metadata.duration_seconds || 0, maxSegmentEnd),
    3
  );

  const speakerMap = new Map<string, SpeakerStats>();
  for (const sp of doc.speakers) {
    speakerMap.set(sp.id, {
      speaker_id: sp.id,
      label: sp.label,
      color: sp.color,
      speaking_seconds: 0,
      percentage: 0,
      segment_count: 0,
      word_count: 0,
    });
  }

  let totalWords = 0;
  let totalAnnotations = 0;
  let totalSpeakingSeconds = 0;

  for (const seg of sorted) {
    const words = countWords(seg.text);
    const segDur = Math.max(0, seg.end - seg.start);
    totalWords += words;
    totalAnnotations += seg.annotations.length;
    totalSpeakingSeconds += segDur;

    const existing = speakerMap.get(seg.speaker_id);
    if (existing) {
      existing.speaking_seconds = roundTo(existing.speaking_seconds + segDur, 3);
      existing.segment_count += 1;
      existing.word_count += words;
    } else {
      speakerMap.set(seg.speaker_id, {
        speaker_id: seg.speaker_id,
        label: seg.speaker_id,
        color: SPEAKER_COLORS[speakerMap.size % SPEAKER_COLORS.length],
        speaking_seconds: roundTo(segDur, 3),
        percentage: 0,
        segment_count: 1,
        word_count: words,
      });
    }
  }

  const speakers = Array.from(speakerMap.values()).map((stat) => ({
    ...stat,
    percentage:
      totalSpeakingSeconds > 0
        ? roundTo((stat.speaking_seconds / totalSpeakingSeconds) * 100, 1)
        : 0,
  }));

  return {
    duration_seconds: durationSeconds,
    speaker_count: speakers.length,
    segment_count: sorted.length,
    word_count: totalWords,
    pause_count: pauses.length,
    total_pause_ms: pauses.reduce((acc, p) => acc + p.duration_ms, 0),
    overlap_count: overlaps.length,
    total_overlap_ms: overlaps.reduce((acc, o) => acc + o.duration_ms, 0),
    annotation_count: totalAnnotations,
    speakers: speakers.sort((a, b) => b.speaking_seconds - a.speaking_seconds),
  };
}

export function getSegmentOverlaps(
  segmentId: string,
  overlaps: TranscriptOverlap[]
): TranscriptOverlap[] {
  return overlaps.filter((ov) => ov.segment_ids.includes(segmentId));
}

export function filterSegments(
  segments: TranscriptSegment[],
  overlaps: TranscriptOverlap[],
  filters: SegmentFilters
): TranscriptSegment[] {
  const query = filters.query.trim().toLowerCase();
  const overlappingSegmentIds = new Set<string>();
  for (const ov of overlaps) {
    for (const segId of ov.segment_ids) {
      overlappingSegmentIds.add(segId);
    }
  }

  return sortSegments(segments).filter((seg) => {
    if (filters.speakerId !== 'all' && seg.speaker_id !== filters.speakerId) {
      return false;
    }
    if (filters.mode === 'overlaps' && !overlappingSegmentIds.has(seg.id)) {
      return false;
    }
    if (filters.mode === 'annotated' && seg.annotations.length === 0) {
      return false;
    }
    if (query) {
      const inText = seg.text.toLowerCase().includes(query);
      const inAnnotations = seg.annotations.some(
        (ann) =>
          ann.label.toLowerCase().includes(query) ||
          (ann.note ?? '').toLowerCase().includes(query)
      );
      if (!inText && !inAnnotations) return false;
    }
    return true;
  });
}

export function buildExportObject(
  doc: TranscriptDocument,
  pauseThresholdMs: number,
  options: ExportOptions
): Record<string, unknown> {
  const sorted = sortSegments(doc.segments);
  const pauses = detectPauses(sorted, pauseThresholdMs);
  const overlaps = mergeOverlaps(detectOverlaps(sorted), doc.model_overlaps);
  const stats = computeTranscriptStats(doc, pauseThresholdMs);
  const speakerLookup = new Map(doc.speakers.map((s) => [s.id, s.label]));

  const payload: Record<string, unknown> = {
    schema_version: doc.schema_version,
    metadata: {
      ...doc.metadata,
      duration_seconds: stats.duration_seconds,
      pause_threshold_ms: pauseThresholdMs,
    },
    ...(options.includeVideoContext && doc.video_context
      ? {
          video_context: {
            setting: doc.video_context.setting,
            topics: doc.video_context.topics,
            on_screen_text: doc.video_context.on_screen_text,
            key_actions: doc.video_context.key_actions.map((ev) => ({
              at_seconds: ev.at_seconds,
              timecode: formatTimestamp(ev.at_seconds),
              description: ev.description,
            })),
          },
        }
      : {}),
    speakers: doc.speakers.map((sp) => ({
      id: sp.id,
      label: sp.label,
      ...(sp.role ? { role: sp.role } : {}),
    })),
    segments: sorted.map((seg) => ({
      id: seg.id,
      speaker_id: seg.speaker_id,
      speaker_label: speakerLookup.get(seg.speaker_id) ?? seg.speaker_id,
      start: seg.start,
      end: seg.end,
      start_tc: formatTimestamp(seg.start),
      end_tc: formatTimestamp(seg.end),
      text: seg.text,
      ...(options.includeJefferson && seg.jefferson_text
        ? { jefferson_text: seg.jefferson_text }
        : {}),
      ...(typeof seg.confidence === 'number' ? { confidence: seg.confidence } : {}),
      ...(options.includeAnnotations
        ? {
            annotations: seg.annotations.map((ann) => ({
              label: ann.label,
              category: ann.category,
              ...(typeof ann.at_seconds === 'number'
                ? { at_seconds: ann.at_seconds }
                : {}),
              ...(ann.note ? { note: ann.note } : {}),
            })),
          }
        : {}),
    })),
  };

  if (options.includePauses) {
    payload.pauses = pauses.map((p) => ({
      id: p.id,
      start: p.start,
      end: p.end,
      start_tc: formatTimestamp(p.start),
      end_tc: formatTimestamp(p.end),
      duration_ms: p.duration_ms,
      type: p.type,
      after_speaker_id: p.after_speaker_id,
      before_speaker_id: p.before_speaker_id,
    }));
  }

  if (options.includeOverlaps) {
    payload.overlaps = overlaps.map((ov) => ({
      id: ov.id,
      start: ov.start,
      end: ov.end,
      start_tc: formatTimestamp(ov.start),
      end_tc: formatTimestamp(ov.end),
      duration_ms: ov.duration_ms,
      speakers: ov.speaker_ids.map((id) => ({
        id,
        label: speakerLookup.get(id) ?? id,
      })),
      segment_ids: ov.segment_ids,
      excerpt: ov.excerpt,
    }));
  }

  if (options.includeStats) {
    payload.statistics = {
      duration_seconds: stats.duration_seconds,
      speaker_count: stats.speaker_count,
      segment_count: stats.segment_count,
      word_count: stats.word_count,
      pause_count: stats.pause_count,
      total_pause_ms: stats.total_pause_ms,
      overlap_count: stats.overlap_count,
      total_overlap_ms: stats.total_overlap_ms,
      annotation_count: stats.annotation_count,
      speaker_breakdown: stats.speakers.map((sp) => ({
        speaker_id: sp.speaker_id,
        label: sp.label,
        speaking_seconds: sp.speaking_seconds,
        percentage: sp.percentage,
        segment_count: sp.segment_count,
        word_count: sp.word_count,
      })),
    };
  }

  if (options.includeJefferson) {
    const jeffersonLines = buildJeffersonLines(doc, pauseThresholdMs);
    payload.jefferson_transcript = {
      system: 'Jefferson Transcription System',
      reference_url: JEFFERSON_REFERENCE_URL,
      lines: jeffersonLines,
      plain_text: buildJeffersonPlainText(jeffersonLines, {
        includeLineNumbers: true,
      }),
    };
  }

  return payload;
}

export function buildExportJson(
  doc: TranscriptDocument,
  pauseThresholdMs: number,
  options: ExportOptions
): string {
  const payload = buildExportObject(doc, pauseThresholdMs, options);
  return options.prettyPrint
    ? JSON.stringify(payload, null, 2)
    : JSON.stringify(payload);
}

const VALID_CATEGORIES = new Set<AnnotationCategory>([
  'vocal',
  'emotion',
  'non_verbal',
  'emphasis',
  'interruption',
  'visual',
  'note',
]);

export function normalizeAnnotationCategory(value: unknown): AnnotationCategory {
  if (typeof value === 'string') {
    const lower = value.toLowerCase();
    if (VALID_CATEGORIES.has(lower as AnnotationCategory)) {
      return lower as AnnotationCategory;
    }
    const aliasMap: Record<string, AnnotationCategory> = {
      emocion: 'emotion',
      no_verbal: 'non_verbal',
      enfasis: 'emphasis',
      interrupcion: 'interruption',
      nota: 'note',
    };
    if (aliasMap[lower]) return aliasMap[lower];
  }
  return 'note';
}

export function validateMediaFile(file: {
  name: string;
  type: string;
  size: number;
}): { ok: true } | { ok: false; error: string } {
  if (!file || file.size <= 0) {
    return { ok: false, error: 'The selected file is empty.' };
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    const mb = roundTo(file.size / (1024 * 1024), 1);
    return {
      ok: false,
      error: `This file is ${mb} MB and exceeds the 100 MB limit. Trim or compress it before uploading.`,
    };
  }
  const lowerName = file.name.toLowerCase();
  const hasValidExt = SUPPORTED_MEDIA_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
  const hasValidMime =
    Boolean(file.type) &&
    (SUPPORTED_MIME_TYPES.has(file.type.toLowerCase()) ||
      file.type.toLowerCase().startsWith('video/') ||
      file.type.toLowerCase().startsWith('audio/'));

  if (!hasValidMime && !hasValidExt) {
    return {
      ok: false,
      error:
        'Unsupported format. Please upload a video (MP4, WebM, MOV) or audio file (MP3, WAV, M4A, OGG).',
    };
  }
  return { ok: true };
}

export function buildDownloadFilename(sourceFilename: string): string {
  const base = sourceFilename
    .replace(/\.[^.]+$/, '')
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return `${base || 'transcript'}-trama.json`;
}

export function normalizeServerTranscript(
  raw: Record<string, unknown>,
  meta: {
    source_filename: string;
    mime_type: string;
    file_size_bytes: number;
    language: string;
    model: string;
    pause_threshold_ms: number;
  }
): TranscriptDocument {
  const rawSpeakers = Array.isArray(raw.speakers) ? raw.speakers : [];
  const rawSegments = Array.isArray(raw.segments) ? raw.segments : [];
  const rawOverlaps = Array.isArray(raw.overlaps) ? raw.overlaps : [];

  const speakerMap = new Map<string, SpeakerProfile>();
  rawSpeakers.forEach((item, index) => {
    if (!item || typeof item !== 'object') return;
    const rec = item as Record<string, unknown>;
    const id =
      typeof rec.id === 'string' && rec.id.trim()
        ? rec.id.trim()
        : `SPEAKER_${index + 1}`;
    const label =
      typeof rec.label === 'string' && rec.label.trim()
        ? rec.label.trim()
        : `Speaker ${index + 1}`;
    const role =
      typeof rec.role === 'string' && rec.role.trim() ? rec.role.trim() : undefined;
    speakerMap.set(id, {
      id,
      label,
      role,
      color: SPEAKER_COLORS[speakerMap.size % SPEAKER_COLORS.length],
    });
  });

  const segments: TranscriptSegment[] = rawSegments
    .map((item, idx): TranscriptSegment | null => {
      if (!item || typeof item !== 'object') return null;
      const rec = item as Record<string, unknown>;
      const text = typeof rec.text === 'string' ? rec.text.trim() : '';
      if (!text) return null;

      const start = parseTimestampToSeconds(rec.start);
      let end = parseTimestampToSeconds(rec.end);
      if (end < start) {
        end = roundTo(start + 1.2, 3);
      }
      if (end === start) {
        end = roundTo(start + 0.6, 3);
      }

      const speakerId =
        typeof rec.speaker_id === 'string' && rec.speaker_id.trim()
          ? rec.speaker_id.trim()
          : 'SPEAKER_1';

      if (!speakerMap.has(speakerId)) {
        speakerMap.set(speakerId, {
          id: speakerId,
          label: `Speaker ${speakerMap.size + 1}`,
          color: SPEAKER_COLORS[speakerMap.size % SPEAKER_COLORS.length],
        });
      }

      const rawAnns = Array.isArray(rec.annotations) ? rec.annotations : [];
      const annotations: TranscriptAnnotation[] = rawAnns
        .map((ann, annIdx): TranscriptAnnotation | null => {
          if (typeof ann === 'string' && ann.trim()) {
            return {
              id: `ann-${idx + 1}-${annIdx + 1}`,
              label: ann.trim(),
              category: 'note',
            };
          }
          if (!ann || typeof ann !== 'object') return null;
          const aRec = ann as Record<string, unknown>;
          const label =
            typeof aRec.label === 'string' && aRec.label.trim()
              ? aRec.label.trim()
              : '';
          if (!label) return null;
          return {
            id: `ann-${idx + 1}-${annIdx + 1}`,
            label,
            category: normalizeAnnotationCategory(aRec.category),
            ...(aRec.at_seconds !== undefined
              ? { at_seconds: parseTimestampToSeconds(aRec.at_seconds) }
              : {}),
            ...(typeof aRec.note === 'string' && aRec.note.trim()
              ? { note: aRec.note.trim() }
              : {}),
          };
        })
        .filter((a): a is TranscriptAnnotation => a !== null);

      const confidence =
        typeof rec.confidence === 'number' && Number.isFinite(rec.confidence)
          ? Math.min(1, Math.max(0, roundTo(rec.confidence, 2)))
          : undefined;

      return {
        id:
          typeof rec.id === 'string' && rec.id.trim()
            ? rec.id.trim()
            : `seg-${idx + 1}`,
        speaker_id: speakerId,
        start,
        end,
        text,
        ...(typeof rec.jefferson_text === 'string' && rec.jefferson_text.trim()
          ? { jefferson_text: rec.jefferson_text.trim() }
          : {}),
        confidence,
        annotations,
      };
    })
    .filter((s): s is TranscriptSegment => s !== null);

  const sortedSegments = sortSegments(segments);
  const maxEnd = sortedSegments.reduce((acc, s) => Math.max(acc, s.end), 0);
  const rawDuration = parseTimestampToSeconds(raw.duration_seconds);

  const modelOverlaps: TranscriptOverlap[] = rawOverlaps
    .map((item, idx): TranscriptOverlap | null => {
      if (!item || typeof item !== 'object') return null;
      const rec = item as Record<string, unknown>;
      const start = parseTimestampToSeconds(rec.start);
      const end = parseTimestampToSeconds(rec.end);
      const durationMs = Math.round((end - start) * 1000);
      if (durationMs < 80) return null;

      const spIds = Array.isArray(rec.speaker_ids)
        ? rec.speaker_ids.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
        : [];
      const segIds = Array.isArray(rec.segment_ids)
        ? rec.segment_ids.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
        : [];

      return {
        id: `ov-model-${idx + 1}`,
        start,
        end,
        duration_ms: durationMs,
        speaker_ids: spIds.length > 0 ? spIds : Array.from(speakerMap.keys()).slice(0, 2),
        segment_ids: segIds,
        excerpt: typeof rec.excerpt === 'string' ? rec.excerpt.trim() : '',
        source: 'detected',
      };
    })
    .filter((o): o is TranscriptOverlap => o !== null);

  const rawCtx =
    raw.video_context && typeof raw.video_context === 'object'
      ? (raw.video_context as Record<string, unknown>)
      : null;

  const normalizeStringList = (value: unknown): string[] =>
    Array.isArray(value)
      ? value
          .map((item) => (typeof item === 'string' ? item.trim() : ''))
          .filter((item) => item.length > 0)
      : [];

  const rawKeyActions = rawCtx && Array.isArray(rawCtx.key_actions) ? rawCtx.key_actions : [];
  const keyActions: VideoContextEvent[] = rawKeyActions
    .map((item, idx): VideoContextEvent | null => {
      if (typeof item === 'string' && item.trim()) {
        return {
          id: `ctx-act-${idx + 1}`,
          at_seconds: 0,
          description: item.trim(),
        };
      }
      if (!item || typeof item !== 'object') return null;
      const rec = item as Record<string, unknown>;
      const description =
        typeof rec.description === 'string' && rec.description.trim()
          ? rec.description.trim()
          : '';
      if (!description) return null;
      return {
        id: `ctx-act-${idx + 1}`,
        at_seconds: parseTimestampToSeconds(rec.at_seconds),
        description,
      };
    })
    .filter((ev): ev is VideoContextEvent => ev !== null)
    .sort((a, b) => a.at_seconds - b.at_seconds);

  const setting =
    rawCtx && typeof rawCtx.setting === 'string' && rawCtx.setting.trim()
      ? rawCtx.setting.trim()
      : typeof raw.summary === 'string' && raw.summary.trim()
        ? raw.summary.trim()
        : '';

  const videoContext: VideoContext | undefined =
    setting ||
    normalizeStringList(rawCtx?.topics).length > 0 ||
    normalizeStringList(rawCtx?.on_screen_text).length > 0 ||
    keyActions.length > 0
      ? {
          setting,
          topics: normalizeStringList(rawCtx?.topics),
          on_screen_text: normalizeStringList(rawCtx?.on_screen_text),
          key_actions: keyActions,
        }
      : undefined;

  return {
    schema_version: '1.0',
    metadata: {
      source_filename: meta.source_filename,
      mime_type: meta.mime_type,
      file_size_bytes: meta.file_size_bytes,
      duration_seconds: roundTo(Math.max(rawDuration, maxEnd), 3),
      language:
        typeof raw.detected_language === 'string' && raw.detected_language.trim()
          ? raw.detected_language.trim()
          : meta.language,
      created_at: new Date().toISOString(),
      model: meta.model,
      pause_threshold_ms: meta.pause_threshold_ms,
      summary:
        typeof raw.summary === 'string' && raw.summary.trim()
          ? raw.summary.trim()
          : undefined,
    },
    ...(videoContext ? { video_context: videoContext } : {}),
    speakers: Array.from(speakerMap.values()),
    segments: sortedSegments,
    model_overlaps: modelOverlaps,
  };
}
