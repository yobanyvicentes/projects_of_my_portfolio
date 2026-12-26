import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAnnotatedJeffersonTxt,
  buildFormattedDocxFilename,
  buildFormattedTxtFilename,
  buildIntegratedUtterance,
  formatTimeRangeMs,
  parseJeffersonSpans,
  tokenizeJeffersonText,
} from './documentExport';
import { SAMPLE_TRANSCRIPT } from '../data/sampleTranscript';

test('parseJeffersonSpans handles nested quiet overlaps, partial-word underline, latching, and tempo', () => {
  const spans = parseJeffersonSpans('=↑[°_North_?°] _Well_ington <slow> >fast< ((nods))');
  assert.ok(spans.some((s) => s.text === '=' && s.latch));
  assert.ok(spans.some((s) => s.text === '↑' && s.pitch));
  assert.ok(spans.some((s) => s.text === 'North' && s.overlap && s.quiet && s.underline));
  assert.ok(spans.some((s) => s.text === 'Well' && s.underline));
  assert.ok(spans.some((s) => s.text.startsWith('ington') && !s.underline));
  assert.ok(spans.some((s) => s.text.includes('slow') && s.tempo));
  assert.ok(spans.some((s) => s.text.includes('fast') && s.tempo));
  assert.ok(spans.some((s) => s.text === '((nods))' && s.comment));
});

test('tokenizeJeffersonText splits core markers accurately', () => {
  const tokens = tokenizeJeffersonText('↑Welcome _beta_ [as fast.] °quiet° ((nods))');
  assert.deepEqual(tokens, [
    { kind: 'pitch', text: '↑' },
    { kind: 'plain', text: 'Welcome ' },
    { kind: 'underline', text: 'beta' },
    { kind: 'plain', text: ' ' },
    { kind: 'overlap', text: '[as fast.]' },
    { kind: 'plain', text: ' ' },
    { kind: 'quiet', text: '°quiet°' },
    { kind: 'plain', text: ' ' },
    { kind: 'comment', text: '((nods))' },
  ]);
});

test('buildIntegratedUtterance merges annotations into ((...)) and deduplicates existing comments', () => {
  const merged = buildIntegratedUtterance('Good. ((nods to camera))', [
    { id: '1', category: 'emotion', label: 'approving tone' },
    { id: '2', category: 'visual', label: 'nods to camera' },
    { id: '3', category: 'visual', label: 'watches older man point to the map' },
  ]);
  assert.equal(merged.speechText, 'Good.');
  assert.equal(
    merged.inlineComment,
    '((nods to camera; approving tone; watches older man point to the map))'
  );
  assert.equal(formatTimeRangeMs(1.3, 1.9), '00:01.300-00:01.900');

  const dualComment = buildIntegratedUtterance(
    '((throat clear)) First batch [tracks cleanly.] ((points to chart))',
    [
      { id: 'a1', category: 'vocal', label: 'throat clear' },
      { id: 'a2', category: 'visual', label: 'points to chart on screen' },
    ]
  );
  assert.equal(dualComment.speechText, '((throat clear)) First batch [tracks cleanly.]');
  assert.equal(dualComment.inlineComment, '((points to chart on screen))');
});

test('buildAnnotatedJeffersonTxt emits integrated multimodal format with full millisecond ranges', () => {
  const txt = buildAnnotatedJeffersonTxt(SAMPLE_TRANSCRIPT, 500, {
    includeVideoContext: true,
    includeAnnotations: true,
    includeTimestamps: true,
    includeLineNumbers: true,
    includeSymbolLegend: true,
  });

  assert.ok(txt.includes('product-review-roundtable-2026 (00:00-01:26)'));
  assert.ok(txt.includes('00:00.000 ((Bright product studio conference room'));
  assert.ok(txt.includes('00:00.400-00:07.800'));
  assert.ok(txt.includes('((nods to camera; warm tone))'));
  assert.ok(txt.includes('[°Totally agree.°]'));
  assert.ok(txt.includes('_es_sential'));
  assert.ok(txt.includes('(1.8)'));
  assert.ok(txt.includes('VIDEO CONTEXT'));
  assert.ok(txt.includes('JEFFERSON SYMBOL LEGEND'));

  const minimal = buildAnnotatedJeffersonTxt(SAMPLE_TRANSCRIPT, 500, {
    includeVideoContext: false,
    includeAnnotations: false,
    includeTimestamps: false,
    includeLineNumbers: false,
    includeSymbolLegend: false,
  });
  assert.equal(minimal.includes('00:00.000 (('), false);
  assert.equal(minimal.includes('00:00.400-00:07.800'), false);
  assert.equal(minimal.includes('((nods to camera; warm tone))'), false);
  assert.equal(minimal.includes('VIDEO CONTEXT'), false);
  assert.equal(minimal.includes('JEFFERSON SYMBOL LEGEND'), false);
  assert.equal(
    buildFormattedTxtFilename('Classroom Episode 5.mp4'),
    'classroom-episode-5-trama-jefferson.txt'
  );
  assert.equal(
    buildFormattedDocxFilename('Classroom Episode 5.mp4'),
    'classroom-episode-5-trama-jefferson.docx'
  );
});
