export type AnnotationCategory =
  | 'vocal'
  | 'emotion'
  | 'non_verbal'
  | 'emphasis'
  | 'interruption'
  | 'visual'
  | 'note';

export type PauseType = 'short' | 'medium' | 'long';

export interface TranscriptAnnotation {
  id: string;
  label: string;
  category: AnnotationCategory;
  at_seconds?: number;
  note?: string;
}

export interface SpeakerProfile {
  id: string;
  label: string;
  role?: string;
  color: string;
}

export interface TranscriptSegment {
  id: string;
  speaker_id: string;
  start: number;
  end: number;
  text: string;
  jefferson_text?: string;
  confidence?: number;
  annotations: TranscriptAnnotation[];
}

export interface JeffersonLine {
  line_number: number;
  type: 'utterance' | 'pause';
  id: string;
  segment_id?: string;
  speaker_id?: string;
  speaker_label?: string;
  start: number;
  end: number;
  duration_ms?: number;
  text: string;
  has_overlap?: boolean;
  is_latched?: boolean;
}

export interface TranscriptPause {
  id: string;
  start: number;
  end: number;
  duration_ms: number;
  type: PauseType;
  after_segment_id: string;
  before_segment_id: string;
  after_speaker_id: string;
  before_speaker_id: string;
}

export interface TranscriptOverlap {
  id: string;
  start: number;
  end: number;
  duration_ms: number;
  speaker_ids: string[];
  segment_ids: string[];
  excerpt: string;
  source: 'computed' | 'detected';
}

export interface TranscriptMetadata {
  source_filename: string;
  mime_type: string;
  file_size_bytes: number;
  duration_seconds: number;
  language: string;
  created_at: string;
  model: string;
  pause_threshold_ms: number;
  is_sample?: boolean;
  summary?: string;
}

export interface VideoContextEvent {
  id: string;
  at_seconds: number;
  description: string;
}

export interface VideoContext {
  setting: string;
  topics: string[];
  on_screen_text: string[];
  key_actions: VideoContextEvent[];
}

export interface TranscriptDocument {
  schema_version: string;
  metadata: TranscriptMetadata;
  video_context?: VideoContext;
  speakers: SpeakerProfile[];
  segments: TranscriptSegment[];
  model_overlaps?: TranscriptOverlap[];
}

export interface SpeakerStats {
  speaker_id: string;
  label: string;
  color: string;
  speaking_seconds: number;
  percentage: number;
  segment_count: number;
  word_count: number;
}

export interface TranscriptStats {
  duration_seconds: number;
  speaker_count: number;
  segment_count: number;
  word_count: number;
  pause_count: number;
  total_pause_ms: number;
  overlap_count: number;
  total_overlap_ms: number;
  annotation_count: number;
  speakers: SpeakerStats[];
}

export interface ExportOptions {
  includeVideoContext: boolean;
  includeAnnotations: boolean;
  includePauses: boolean;
  includeOverlaps: boolean;
  includeStats: boolean;
  includeJefferson: boolean;
  prettyPrint: boolean;
}

export interface TranscriptionRequestOptions {
  language: string;
  expectedSpeakers: number;
  pauseThresholdMs: number;
  includeVisualAnnotations: boolean;
}

export interface SegmentFilters {
  query: string;
  speakerId: string;
  mode: 'all' | 'overlaps' | 'annotated';
}

export const SPEAKER_COLORS: readonly string[] = [
  '#0F5C6E', // Deep teal
  '#B45309', // Dark amber
  '#5B21B6', // Deep violet
  '#047857', // Forest green
  '#BE123C', // Crimson
  '#1D4ED8', // Cobalt blue
  '#9A3412', // Burnt sienna
  '#334155', // Slate
];

export const ANNOTATION_CATEGORY_LABELS: Record<AnnotationCategory, string> = {
  vocal: 'Vocal',
  emotion: 'Tone',
  non_verbal: 'Non-verbal',
  emphasis: 'Emphasis',
  interruption: 'Interruption',
  visual: 'Visual',
  note: 'Note',
};

export const PAUSE_TYPE_LABELS: Record<PauseType, string> = {
  short: 'Short pause',
  medium: 'Medium pause',
  long: 'Long pause',
};

export const SUPPORTED_MEDIA_EXTENSIONS = [
  '.mp4',
  '.webm',
  '.mov',
  '.m4v',
  '.mkv',
  '.mp3',
  '.wav',
  '.m4a',
  '.ogg',
];

export const SUPPORTED_MIME_TYPES = new Set<string>([
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'video/x-m4v',
  'video/x-matroska',
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/x-wav',
  'audio/webm',
  'audio/ogg',
  'audio/mp4',
  'audio/x-m4a',
  'audio/aac',
]);

export const MAX_UPLOAD_BYTES = 100 * 1024 * 1024; // 100 MB
