import type {
  JeffersonLine,
  TranscriptDocument,
  TranscriptOverlap,
  TranscriptSegment,
} from '../types/transcript';
import {
  detectOverlaps,
  detectPauses,
  mergeOverlaps,
  sortSegments,
} from './transcript';

export const JEFFERSON_REFERENCE_URL =
  'https://universitytranscriptions.co.uk/jefferson-transcription-system-a-guide-to-the-symbols/';

export interface JeffersonSymbolDef {
  symbol: string;
  name: string;
  meaning: string;
  example: string;
  category:
    | 'Overlap and turn-taking'
    | 'Pauses and timing'
    | 'Stress and volume'
    | 'Pitch and intonation'
    | 'Breathing and non-verbal';
}

export const JEFFERSON_SYMBOLS: readonly JeffersonSymbolDef[] = [
  {
    symbol: '[ ]',
    name: 'Overlap brackets',
    meaning: 'Mark the start and end points of simultaneous overlapping speech between speakers.',
    example: 'Matt: almost [twice as fast]',
    category: 'Overlap and turn-taking',
  },
  {
    symbol: '=',
    name: 'Latching',
    meaning: 'Marks immediate continuation between turns or lines with no perceptible gap.',
    example: 'Lucy: great= / Matt: =agreed',
    category: 'Overlap and turn-taking',
  },
  {
    symbol: '(.)',
    name: 'Micropause',
    meaning: 'Brief audible pause lasting less than 0.2 seconds.',
    example: 'well (.) let us begin',
    category: 'Pauses and timing',
  },
  {
    symbol: '(1.4)',
    name: 'Timed pause',
    meaning: 'Silence measured in absolute seconds to one decimal place.',
    example: '(1.8) That feels essential.',
    category: 'Pauses and timing',
  },
  {
    symbol: '>word<',
    name: 'Speeded-up talk',
    meaning: 'Speech delivered noticeably faster than the surrounding talk.',
    example: '>before we wrap up<',
    category: 'Pauses and timing',
  },
  {
    symbol: '<word>',
    name: 'Slowed-down talk',
    meaning: 'Speech delivered notably slower or more deliberately.',
    example: '<five hundred milliseconds>',
    category: 'Pauses and timing',
  },
  {
    symbol: 'wo-',
    name: 'Abrupt cut-off',
    meaning: 'Sharp interruption or glottal stop cutting off the preceding sound.',
    example: 'there was con- confusion',
    category: 'Pauses and timing',
  },
  {
    symbol: 'wo::rd',
    name: 'Sound prolongation',
    meaning: 'Stretching of the preceding sound; more colons indicate a longer stretch.',
    example: 'yea::h right',
    category: 'Stress and volume',
  },
  {
    symbol: 'word',
    name: 'Underlined emphasis',
    meaning: 'Indicates stress or emphasis on the underlined word or syllable.',
    example: 'almost _twice_ as fast',
    category: 'Stress and volume',
  },
  {
    symbol: 'WORD',
    name: 'Louder volume',
    meaning: 'Speech noticeably louder than the surrounding talk.',
    example: 'it is APPROVED',
    category: 'Stress and volume',
  },
  {
    symbol: '°word°',
    name: 'Quieter / whispered',
    meaning: 'Speech hearably softer or quieter than surrounding talk.',
    example: '°thank you both°',
    category: 'Stress and volume',
  },
  {
    symbol: '↑ / ↓',
    name: 'Pitch shift',
    meaning: 'Marked step into a higher (↑) or lower (↓) pitch register.',
    example: '↑Did we hit any issues?',
    category: 'Pitch and intonation',
  },
  {
    symbol: '.',
    name: 'Falling intonation',
    meaning: 'Final falling or stopping contour, regardless of grammar.',
    example: 'closing out the beta.',
    category: 'Pitch and intonation',
  },
  {
    symbol: ',',
    name: 'Continuing intonation',
    meaning: 'Slight rising or continuing contour, as in a list.',
    example: 'laughter, pauses,',
    category: 'Pitch and intonation',
  },
  {
    symbol: '?',
    name: 'Rising intonation',
    meaning: 'Stronger upward questioning intonation contour.',
    example: 'are we aligned?',
    category: 'Pitch and intonation',
  },
  {
    symbol: '¿ / _',
    name: 'Mid-rise / level contour',
    meaning: '¿ marks fall-rise intonation; _ marks level or flat boundary pitch.',
    example: 'okay¿ / well_',
    category: 'Pitch and intonation',
  },
  {
    symbol: '.hhh / hhh',
    name: 'In-breath / out-breath',
    meaning: '.hhh indicates audible inhalation; hhh indicates exhalation or sigh.',
    example: '.hhh right, hhh totally',
    category: 'Breathing and non-verbal',
  },
  {
    symbol: 'sto(h)p',
    name: 'Laughter within speech',
    meaning: 'Parenthesized (h) indicates laughter particles inside a word.',
    example: 're(h)ally helps',
    category: 'Breathing and non-verbal',
  },
  {
    symbol: '((note))',
    name: 'Transcriber comment',
    meaning: 'Physical actions, gestures, throat clears, or delivery descriptions.',
    example: '((throat clear)) ((nods))',
    category: 'Breathing and non-verbal',
  },
];

export const JEFFERSON_CATEGORIES = [
  'Overlap and turn-taking',
  'Pauses and timing',
  'Stress and volume',
  'Pitch and intonation',
  'Breathing and non-verbal',
] as const;

export function formatJeffersonPause(durationMs: number): string {
  const safe = Math.max(0, durationMs);
  if (safe < 200) {
    return '(.)';
  }
  const tenths = Math.max(0.2, Math.round(safe / 100) / 10);
  return `(${tenths.toFixed(1)})`;
}

/**
 * Deterministically converts a standard segment into Jefferson notation when
 * `segment.jefferson_text` has not been supplied directly by the model/user.
 */
export function synthesizeJeffersonText(
  segment: TranscriptSegment,
  hasOverlap: boolean,
  isLatched: boolean
): string {
  if (segment.jefferson_text && segment.jefferson_text.trim()) {
    const raw = segment.jefferson_text.trim();
    if (isLatched && !raw.startsWith('=')) {
      return `=${raw}`;
    }
    return raw;
  }

  let out = segment.text.trim();

  if (hasOverlap && !out.includes('[')) {
    const words = out.split(/\s+/);
    if (words.length >= 4) {
      const splitIndex = Math.max(1, words.length - 3);
      out = `${words.slice(0, splitIndex).join(' ')} [${words.slice(splitIndex).join(' ')}]`;
    } else {
      out = `[${out}]`;
    }
  }

  const comments: string[] = [];
  let breathPrefix = '';
  for (const ann of segment.annotations) {
    const lower = ann.label.toLowerCase();
    if (lower.includes('inhal') || lower.includes('in-breath')) {
      breathPrefix = '.hhh ';
    } else if (lower.includes('sigh') || lower.includes('exhal') || lower.includes('out-breath')) {
      comments.push('hhh');
    } else {
      comments.push(`((${ann.label}))`);
    }
  }

  const prefix = `${isLatched ? '=' : ''}${breathPrefix}`;
  const suffix = comments.length > 0 ? ` ${comments.join(' ')}` : '';
  return `${prefix}${out}${suffix}`.trim();
}

export function buildJeffersonLines(
  doc: TranscriptDocument,
  pauseThresholdMs = 500
): JeffersonLine[] {
  const sorted = sortSegments(doc.segments);
  const pauses = detectPauses(sorted, Math.max(100, pauseThresholdMs));
  const overlaps: TranscriptOverlap[] = mergeOverlaps(
    detectOverlaps(sorted),
    doc.model_overlaps
  );

  const speakerLookup = new Map(doc.speakers.map((s) => [s.id, s.label]));
  const pauseBefore = new Map(pauses.map((p) => [p.before_segment_id, p]));
  const overlappingSegIds = new Set<string>();
  for (const ov of overlaps) {
    for (const sid of ov.segment_ids) {
      overlappingSegIds.add(sid);
    }
  }

  const lines: JeffersonLine[] = [];
  let lineNumber = 1;

  for (let i = 0; i < sorted.length; i++) {
    const seg = sorted[i];
    const pause = pauseBefore.get(seg.id);

    if (pause) {
      lines.push({
        line_number: lineNumber++,
        type: 'pause',
        id: `jline-pause-${pause.id}`,
        start: pause.start,
        end: pause.end,
        duration_ms: pause.duration_ms,
        text: formatJeffersonPause(pause.duration_ms),
      });
    }

    const prev = i > 0 ? sorted[i - 1] : null;
    const gapMs = prev ? Math.round((seg.start - prev.end) * 1000) : Infinity;
    const isLatched =
      Boolean(prev) &&
      prev!.speaker_id !== seg.speaker_id &&
      gapMs >= 0 &&
      gapMs <= 80;

    const hasOverlap = overlappingSegIds.has(seg.id);
    const jText = synthesizeJeffersonText(seg, hasOverlap, isLatched);

    lines.push({
      line_number: lineNumber++,
      type: 'utterance',
      id: `jline-${seg.id}`,
      segment_id: seg.id,
      speaker_id: seg.speaker_id,
      speaker_label: speakerLookup.get(seg.speaker_id) ?? seg.speaker_id,
      start: seg.start,
      end: seg.end,
      text: jText,
      has_overlap: hasOverlap,
      is_latched: isLatched,
    });
  }

  return lines;
}

export function buildJeffersonPlainText(
  lines: JeffersonLine[],
  options?: { includeLineNumbers?: boolean; headerTitle?: string }
): string {
  const includeNumbers = options?.includeLineNumbers ?? true;
  const maxLabelLen = lines.reduce(
    (max, line) => Math.max(max, (line.speaker_label ?? '').length),
    8
  );
  const labelWidth = Math.min(20, maxLabelLen + 1);
  const lineWidth = String(lines.length).length < 2 ? 2 : String(lines.length).length;

  const formattedLines = lines.map((line) => {
    const numPrefix = includeNumbers
      ? `${String(line.line_number).padStart(lineWidth, '0')}  `
      : '';
    if (line.type === 'pause') {
      return `${numPrefix}${' '.repeat(labelWidth + 2)}${line.text}`;
    }
    const rawLabel = `${line.speaker_label ?? 'Speaker'}:`;
    const paddedLabel =
      rawLabel.length >= labelWidth + 1
        ? `${rawLabel} `
        : rawLabel.padEnd(labelWidth + 1, ' ');
    return `${numPrefix}${paddedLabel} ${line.text}`;
  });

  if (options?.headerTitle) {
    return [
      `# ${options.headerTitle}`,
      '# Jefferson Transcription System',
      `# Reference: ${JEFFERSON_REFERENCE_URL}`,
      '',
      ...formattedLines,
    ].join('\n');
  }

  return formattedLines.join('\n');
}
