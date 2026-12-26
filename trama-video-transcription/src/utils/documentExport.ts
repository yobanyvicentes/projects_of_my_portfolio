import {
  type JeffersonLine,
  type TranscriptAnnotation,
  type TranscriptDocument,
  type TranscriptSegment,
  type VideoContext,
} from '../types/transcript';
import { buildJeffersonLines, JEFFERSON_REFERENCE_URL, JEFFERSON_SYMBOLS } from './jefferson';
import { formatTimestamp } from './transcript';

export interface DocumentExportOptions {
  includeVideoContext: boolean;
  includeAnnotations: boolean;
  includeTimestamps: boolean;
  includeLineNumbers: boolean;
  includeSymbolLegend: boolean;
}

export type JeffersonTokenKind =
  | 'plain'
  | 'comment'
  | 'overlap'
  | 'underline'
  | 'quiet'
  | 'pitch';

export interface JeffersonToken {
  kind: JeffersonTokenKind;
  text: string;
}

export interface JeffersonSpan {
  text: string;
  underline?: boolean;
  overlap?: boolean;
  comment?: boolean;
  quiet?: boolean;
  pitch?: boolean;
  tempo?: boolean;
  latch?: boolean;
}

/**
 * Splits a Jefferson-notated utterance into nested, style-aware inline spans.
 * Handles combined notation such as `[°North?°]`, `[_North_]`, `_Well_ington`,
 * `=↑Huh?`, `<Hamilton.>`, `>fast<`, and inline `((multimodal comments))`
 * without relying on raw HTML injection.
 */
export function parseJeffersonSpans(input: string): JeffersonSpan[] {
  const spans: JeffersonSpan[] = [];

  function pushSpan(text: string, flags: Omit<JeffersonSpan, 'text'>) {
    if (!text) return;
    const prev = spans[spans.length - 1];
    if (
      prev &&
      prev.underline === flags.underline &&
      prev.overlap === flags.overlap &&
      prev.comment === flags.comment &&
      prev.quiet === flags.quiet &&
      prev.pitch === flags.pitch &&
      prev.tempo === flags.tempo &&
      prev.latch === flags.latch
    ) {
      prev.text += text;
      return;
    }
    spans.push({ text, ...flags });
  }

  function walk(text: string, flags: Omit<JeffersonSpan, 'text'>) {
    const pattern =
      /(\(\([\s\S]*?\)\)|\[[^\]]*\]|°[^°]+°|_[^_\s][^_]*_|<[^>]+>|>[^<]+<|[↑↓]|=)/g;
    let lastIndex = 0;
    let match: RegExpExecArray | null;

    while ((match = pattern.exec(text)) !== null) {
      if (match.index > lastIndex) {
        pushSpan(text.slice(lastIndex, match.index), flags);
      }
      const raw = match[0];

      if (raw.startsWith('((') && raw.endsWith('))')) {
        pushSpan(raw, { ...flags, comment: true });
      } else if (raw.startsWith('[') && raw.endsWith(']')) {
        const innerFlags = { ...flags, overlap: true };
        pushSpan('[', innerFlags);
        walk(raw.slice(1, -1), innerFlags);
        pushSpan(']', innerFlags);
      } else if (raw.startsWith('°') && raw.endsWith('°')) {
        const innerFlags = { ...flags, quiet: true };
        pushSpan('°', innerFlags);
        walk(raw.slice(1, -1), innerFlags);
        pushSpan('°', innerFlags);
      } else if (raw.startsWith('_') && raw.endsWith('_') && raw.length > 2) {
        walk(raw.slice(1, -1), { ...flags, underline: true });
      } else if (
        (raw.startsWith('<') && raw.endsWith('>')) ||
        (raw.startsWith('>') && raw.endsWith('<'))
      ) {
        const innerFlags = { ...flags, tempo: true };
        pushSpan(raw[0], innerFlags);
        walk(raw.slice(1, -1), innerFlags);
        pushSpan(raw[raw.length - 1], innerFlags);
      } else if (raw === '↑' || raw === '↓') {
        pushSpan(raw, { ...flags, pitch: true });
      } else if (raw === '=') {
        pushSpan(raw, { ...flags, latch: true });
      } else {
        pushSpan(raw, flags);
      }

      lastIndex = pattern.lastIndex;
    }

    if (lastIndex < text.length) {
      pushSpan(text.slice(lastIndex), flags);
    }
  }

  walk(input, {});
  return spans;
}

/**
 * Legacy flat tokenizer kept for simple consumers and existing tests.
 */
export function tokenizeJeffersonText(input: string): JeffersonToken[] {
  return parseJeffersonSpans(input).map((span) => {
    let kind: JeffersonTokenKind = 'plain';
    if (span.comment) kind = 'comment';
    else if (span.overlap) kind = 'overlap';
    else if (span.underline) kind = 'underline';
    else if (span.quiet) kind = 'quiet';
    else if (span.pitch) kind = 'pitch';
    return { kind, text: span.text };
  });
}

export function formatTimeRangeMs(startSeconds: number, endSeconds: number): string {
  return `${formatTimestamp(startSeconds, true)}-${formatTimestamp(endSeconds, true)}`;
}

export function formatDocumentTitle(doc: TranscriptDocument): string {
  const base = doc.metadata.source_filename.replace(/\.[^.]+$/, '').trim() || 'Transcript';
  const durationRange = `00:00-${formatTimestamp(doc.metadata.duration_seconds, false)}`;
  return `${base} (${durationRange})`;
}

export function formatAnnotationLine(annotations: TranscriptAnnotation[]): string {
  if (!annotations || annotations.length === 0) return '';
  return annotations.map((ann) => ann.label.trim()).filter(Boolean).join('; ');
}

function normalizePhrase(input: string): string {
  return input
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[.;,]+$/g, '')
    .trim();
}

/**
 * Merges a turn's Jefferson utterance text with structured segment annotations
 * into a single integrated multimodal turn: speechText + optional trailing ((comment)).
 * Existing inline `((...))` comments are deduplicated so notes never repeat.
 */
export function buildIntegratedUtterance(
  rawJeffersonText: string,
  annotations: TranscriptAnnotation[]
): { speechText: string; inlineComment: string } {
  const existingComments: string[] = [];
  const trailingMatch = rawJeffersonText.match(
    /(?:\s*\(\((?:(?!\)\))[\s\S])*\)\))+\s*$/
  );

  let speechText = rawJeffersonText.trim();
  if (trailingMatch && trailingMatch.index !== undefined) {
    const candidateSpeech = rawJeffersonText.slice(0, trailingMatch.index).trim();
    if (candidateSpeech.length > 0) {
      speechText = candidateSpeech;
      const block = trailingMatch[0];
      const commentRegex = /\(\(((?:(?!\)\))[\s\S])*)\)\)/g;
      let m: RegExpExecArray | null;
      while ((m = commentRegex.exec(block)) !== null) {
        const cleaned = m[1].trim();
        if (cleaned) existingComments.push(cleaned);
      }
    }
  }

  // Also collect mid-utterance comments for deduplication while keeping them inline.
  const allSeen = new Set<string>();
  const inlineRegex = /\(\(((?:(?!\)\))[\s\S])*)\)\)/g;
  let im: RegExpExecArray | null;
  while ((im = inlineRegex.exec(speechText)) !== null) {
    const norm = normalizePhrase(im[1]);
    if (norm) allSeen.add(norm);
  }

  const mergedParts: string[] = [];
  for (const part of existingComments) {
    const norm = normalizePhrase(part);
    if (norm && !allSeen.has(norm)) {
      allSeen.add(norm);
      mergedParts.push(part);
    }
  }

  for (const ann of annotations) {
    const label = ann.label.trim();
    if (!label) continue;
    const norm = normalizePhrase(label);
    if (!norm) continue;

    // Avoid duplicating labels already covered by an existing comment phrase
    // (or upgrade a shorter trailing comment with the richer annotation label).
    let handled = false;
    for (let i = 0; i < mergedParts.length; i++) {
      const existingNorm = normalizePhrase(mergedParts[i]);
      if (existingNorm === norm || existingNorm.includes(norm)) {
        handled = true;
        break;
      }
      if (norm.includes(existingNorm)) {
        allSeen.delete(existingNorm);
        allSeen.add(norm);
        mergedParts[i] = label;
        handled = true;
        break;
      }
    }
    if (!handled) {
      for (const seen of allSeen) {
        if (seen === norm || seen.includes(norm)) {
          handled = true;
          break;
        }
      }
    }
    if (!handled) {
      allSeen.add(norm);
      mergedParts.push(label);
    }
  }

  return {
    speechText,
    inlineComment: mergedParts.length > 0 ? `((${mergedParts.join('; ')}))` : '',
  };
}

function buildPauseComment(
  startSeconds: number,
  endSeconds: number,
  keyActions: VideoContext['key_actions']
): string {
  const matched = keyActions.filter(
    (action) => action.at_seconds >= startSeconds && action.at_seconds <= endSeconds
  );
  if (matched.length === 0) return '';
  const parts = matched.map(
    (action) => `${formatTimestamp(action.at_seconds, true)} ${action.description.trim()}`
  );
  return `((${parts.join('; ')}))`;
}

export function buildExportBaseSlug(sourceFilename: string): string {
  const base = sourceFilename
    .replace(/\.[^.]+$/, '')
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return base || 'transcript';
}

export function buildFormattedTxtFilename(sourceFilename: string): string {
  return `${buildExportBaseSlug(sourceFilename)}-trama-jefferson.txt`;
}

export function buildFormattedDocxFilename(sourceFilename: string): string {
  return `${buildExportBaseSlug(sourceFilename)}-trama-jefferson.docx`;
}

export interface AnnotatedJeffersonEntry {
  line: JeffersonLine;
  segment?: TranscriptSegment;
  annotations: TranscriptAnnotation[];
  speakerColor: string;
  timeRangeLabel: string;
  speechText: string;
  inlineComment: string;
}

export function buildAnnotatedJeffersonEntries(
  doc: TranscriptDocument,
  pauseThresholdMs: number
): AnnotatedJeffersonEntry[] {
  const lines = buildJeffersonLines(doc, pauseThresholdMs);
  const segMap = new Map(doc.segments.map((s) => [s.id, s]));
  const speakerColorMap = new Map(doc.speakers.map((s) => [s.id, s.color]));
  const keyActions = doc.video_context?.key_actions ?? [];

  return lines.map((line) => {
    const segment = line.segment_id ? segMap.get(line.segment_id) : undefined;
    const annotations = segment?.annotations ?? [];
    const timeRangeLabel = formatTimeRangeMs(line.start, line.end);

    if (line.type === 'pause') {
      return {
        line,
        segment,
        annotations: [],
        speakerColor: '#4A515A',
        timeRangeLabel,
        speechText: line.text,
        inlineComment: buildPauseComment(line.start, line.end, keyActions),
      };
    }

    const integrated = buildIntegratedUtterance(line.text, annotations);
    return {
      line,
      segment,
      annotations,
      speakerColor: (line.speaker_id && speakerColorMap.get(line.speaker_id)) || '#14171A',
      timeRangeLabel,
      speechText: integrated.speechText,
      inlineComment: integrated.inlineComment,
    };
  });
}

export function buildAnnotatedJeffersonTxt(
  doc: TranscriptDocument,
  pauseThresholdMs: number,
  options: DocumentExportOptions
): string {
  const entries = buildAnnotatedJeffersonEntries(doc, pauseThresholdMs);
  const out: string[] = [];

  out.push(formatDocumentTitle(doc));
  if (options.includeVideoContext && doc.video_context?.setting) {
    out.push(`00:00.000 ((${doc.video_context.setting}))`);
  }
  out.push('');

  const maxLabelLen = entries.reduce(
    (max, item) => Math.max(max, (item.line.speaker_label ?? '').length),
    8
  );
  const labelColWidth = Math.min(20, maxLabelLen + 2);
  const lineWidth = Math.max(2, String(entries.length).length);

  for (const item of entries) {
    const { line, timeRangeLabel, speechText, inlineComment } = item;
    const numPrefix = options.includeLineNumbers
      ? `${String(line.line_number).padStart(lineWidth, '0')}  `
      : '';
    const timePrefix = options.includeTimestamps ? `${timeRangeLabel}  ` : '';

    const suffix =
      options.includeAnnotations && inlineComment ? `  ${inlineComment}` : '';

    if (line.type === 'pause') {
      const blankSpeaker = ' '.repeat(labelColWidth + 1);
      out.push(`${numPrefix}${timePrefix}${blankSpeaker}        ${speechText}${suffix}`);
      continue;
    }

    const rawLabel = `${line.speaker_label ?? 'Speaker'}:`;
    const paddedLabel =
      rawLabel.length >= labelColWidth
        ? `${rawLabel} `
        : rawLabel.padEnd(labelColWidth + 1, ' ');

    out.push(`${numPrefix}${timePrefix}${paddedLabel}${speechText}${suffix}`);
  }

  if (options.includeVideoContext && doc.video_context) {
    const ctx = doc.video_context;
    const hasDetails =
      ctx.topics.length > 0 || ctx.on_screen_text.length > 0 || ctx.key_actions.length > 0;
    if (hasDetails) {
      out.push('');
      out.push('VIDEO CONTEXT');
      out.push('-'.repeat(64));
      if (ctx.topics.length > 0) {
        out.push('Topics covered:');
        for (const topic of ctx.topics) {
          out.push(`  - ${topic}`);
        }
      }
      if (ctx.on_screen_text.length > 0) {
        out.push('');
        out.push('On-screen & board text:');
        for (const entry of ctx.on_screen_text) {
          out.push(`  * ${entry}`);
        }
      }
      if (ctx.key_actions.length > 0) {
        out.push('');
        out.push('Key visual actions:');
        for (const action of ctx.key_actions) {
          out.push(`  [${formatTimestamp(action.at_seconds, true)}] ${action.description}`);
        }
      }
    }
  }

  if (options.includeSymbolLegend) {
    out.push('');
    out.push('JEFFERSON SYMBOL LEGEND');
    out.push('-'.repeat(64));
    out.push(`Reference: ${JEFFERSON_REFERENCE_URL}`);
    out.push('');
    for (const sym of JEFFERSON_SYMBOLS) {
      const paddedSym = sym.symbol.padEnd(12, ' ');
      out.push(`${paddedSym} ${sym.name} — ${sym.meaning}`);
    }
  }

  return out.join('\n');
}
