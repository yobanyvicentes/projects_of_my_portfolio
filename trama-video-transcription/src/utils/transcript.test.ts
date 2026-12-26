import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDownloadFilename,
  buildExportObject,
  classifyPause,
  computeTranscriptStats,
  detectOverlaps,
  detectPauses,
  filterSegments,
  formatDurationMs,
  formatTimestamp,
  normalizeServerTranscript,
  parseTimestampToSeconds,
  validateMediaFile,
} from './transcript';
import { SAMPLE_TRANSCRIPT } from '../data/sampleTranscript';

test('formatTimestamp formats MM:SS.mmm and HH:MM:SS.mmm accurately', () => {
  assert.equal(formatTimestamp(0), '00:00.000');
  assert.equal(formatTimestamp(65.432), '01:05.432');
  assert.equal(formatTimestamp(3661.5), '01:01:01.500');
  assert.equal(formatTimestamp(12.2, false), '00:12');
});

test('parseTimestampToSeconds parses numbers, MM:SS and HH:MM:SS strings', () => {
  assert.equal(parseTimestampToSeconds(14.5), 14.5);
  assert.equal(parseTimestampToSeconds('14.25'), 14.25);
  assert.equal(parseTimestampToSeconds('01:30.500'), 90.5);
  assert.equal(parseTimestampToSeconds('01:02:03'), 3723);
  assert.equal(parseTimestampToSeconds('invalid'), 0);
});

test('formatDurationMs displays ms under 1s and seconds above 1s', () => {
  assert.equal(formatDurationMs(450), '450 ms');
  assert.equal(formatDurationMs(1250), '1.3 s');
});

test('classifyPause distinguishes short, medium and long pauses', () => {
  assert.equal(classifyPause(600), 'short');
  assert.equal(classifyPause(1500), 'medium');
  assert.equal(classifyPause(2800), 'long');
});

test('detectPauses finds silences above threshold and ignores overlapping speech', () => {
  const segments = [
    { id: 'a', speaker_id: 'S1', start: 0, end: 5, text: 'one', annotations: [] },
    { id: 'b', speaker_id: 'S2', start: 4, end: 8, text: 'two', annotations: [] },
    { id: 'c', speaker_id: 'S1', start: 9.2, end: 11, text: 'three', annotations: [] },
    { id: 'd', speaker_id: 'S2', start: 11.3, end: 13, text: 'four', annotations: [] },
  ];

  const pauses500 = detectPauses(segments, 500);
  assert.equal(pauses500.length, 1);
  assert.equal(pauses500[0].duration_ms, 1200);
  assert.equal(pauses500[0].type, 'medium');

  const pauses200 = detectPauses(segments, 200);
  assert.equal(pauses200.length, 2);
  assert.equal(pauses200[1].duration_ms, 300);
});

test('detectOverlaps computes overlaps only between distinct speakers', () => {
  const segments = [
    { id: '1', speaker_id: 'S1', start: 0, end: 5, text: 'Hello world', annotations: [] },
    { id: '2', speaker_id: 'S2', start: 3.5, end: 6, text: 'Yes sure', annotations: [] },
    { id: '3', speaker_id: 'S2', start: 5.5, end: 7, text: 'Same speaker', annotations: [] },
  ];

  const overlaps = detectOverlaps(segments);
  assert.equal(overlaps.length, 1);
  assert.equal(overlaps[0].duration_ms, 1500);
  assert.deepEqual(overlaps[0].speaker_ids, ['S1', 'S2']);
});

test('sample transcript statistics and filters behave deterministically', () => {
  const stats = computeTranscriptStats(SAMPLE_TRANSCRIPT, 500);
  assert.equal(stats.speaker_count, 3);
  assert.equal(stats.overlap_count, 3);
  assert.ok(stats.pause_count >= 5);
  assert.ok(stats.annotation_count >= 10);

  const overlaps = detectOverlaps(SAMPLE_TRANSCRIPT.segments);
  const onlyOverlaps = filterSegments(SAMPLE_TRANSCRIPT.segments, overlaps, {
    query: '',
    speakerId: 'all',
    mode: 'overlaps',
  });
  assert.equal(onlyOverlaps.length, 6);

  const searchLaughter = filterSegments(SAMPLE_TRANSCRIPT.segments, overlaps, {
    query: 'laughter',
    speakerId: 'all',
    mode: 'all',
  });
  assert.equal(searchLaughter.length, 1);
  assert.equal(searchLaughter[0].id, 'seg-6');
});

test('buildExportObject respects include toggles', () => {
  const minimal = buildExportObject(SAMPLE_TRANSCRIPT, 500, {
    includeVideoContext: false,
    includeAnnotations: false,
    includePauses: false,
    includeOverlaps: false,
    includeStats: false,
    includeJefferson: false,
    prettyPrint: true,
  });

  assert.equal('video_context' in minimal, false);
  assert.equal('pauses' in minimal, false);
  assert.equal('overlaps' in minimal, false);
  assert.equal('statistics' in minimal, false);
  assert.equal('jefferson_transcript' in minimal, false);
  const firstSegment = (minimal.segments as Array<Record<string, unknown>>)[0];
  assert.equal('annotations' in firstSegment, false);
  assert.equal('jefferson_text' in firstSegment, false);

  const full = buildExportObject(SAMPLE_TRANSCRIPT, 500, {
    includeVideoContext: true,
    includeAnnotations: true,
    includePauses: true,
    includeOverlaps: true,
    includeStats: true,
    includeJefferson: true,
    prettyPrint: true,
  });
  assert.equal(typeof full.video_context, 'object');
  assert.equal(Array.isArray(full.pauses), true);
  assert.equal(Array.isArray(full.overlaps), true);
  assert.equal(typeof full.statistics, 'object');
  assert.equal(typeof full.jefferson_transcript, 'object');
});

test('validateMediaFile enforces supported formats and 100 MB size cap', () => {
  assert.deepEqual(
    validateMediaFile({ name: 'interview.mp4', type: 'video/mp4', size: 1024 }),
    { ok: true }
  );
  assert.equal(
    validateMediaFile({ name: 'document.pdf', type: 'application/pdf', size: 1024 }).ok,
    false
  );
  assert.deepEqual(validateMediaFile({ name: 'limit.mp4', type: 'video/mp4', size: 100 * 1024 * 1024 }), { ok: true });
  assert.equal(
    validateMediaFile({
      name: 'huge.mp4',
      type: 'video/mp4',
      size: 101 * 1024 * 1024,
    }).ok,
    false
  );
  assert.equal(
    validateMediaFile({ name: 'empty.mp4', type: 'video/mp4', size: 0 }).ok,
    false
  );
});

test('normalizeServerTranscript handles missing speakers and string timestamps safely', () => {
  const normalized = normalizeServerTranscript(
    {
      duration_seconds: '00:12.500',
      summary: 'Normalization test',
      video_context: {
        setting: 'English classroom with whiteboard.',
        topics: ['Weather vocabulary'],
        on_screen_text: ['Weather: sunny, rainy'],
        key_actions: [{ at_seconds: '00:02.500', description: 'Teacher writes weather on the board.' }],
      },
      segments: [
        {
          speaker_id: 'SPEAKER_1',
          start: '00:00.500',
          end: '00:04.000',
          text: 'Good morning everyone.',
          annotations: [{ label: 'warm tone', category: 'emotion' }],
        },
        {
          speaker_id: 'SPEAKER_2',
          start: '00:06.200',
          end: '00:09.000',
          text: 'Hi, thanks for having me.',
          annotations: ['brief pause'],
        },
      ],
    },
    {
      source_filename: 'sample.mp4',
      mime_type: 'video/mp4',
      file_size_bytes: 5000,
      language: 'en',
      model: 'gemini-helium',
      pause_threshold_ms: 500,
    }
  );

  assert.equal(normalized.speakers.length, 2);
  assert.equal(normalized.segments.length, 2);
  assert.equal(normalized.segments[0].start, 0.5);
  assert.equal(normalized.segments[1].annotations[0].label, 'brief pause');
  assert.equal(normalized.video_context?.setting, 'English classroom with whiteboard.');
  assert.equal(normalized.video_context?.on_screen_text[0], 'Weather: sunny, rainy');
  assert.equal(normalized.video_context?.key_actions[0].at_seconds, 2.5);
  assert.equal(buildDownloadFilename('My Video (Final).MP4'), 'my-video-final-trama.json');
});
