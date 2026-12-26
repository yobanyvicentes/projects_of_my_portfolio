import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildJeffersonLines,
  buildJeffersonPlainText,
  formatJeffersonPause,
  JEFFERSON_SYMBOLS,
  synthesizeJeffersonText,
} from './jefferson';
import { SAMPLE_TRANSCRIPT } from '../data/sampleTranscript';

test('formatJeffersonPause formats micropauses and timed pauses', () => {
  assert.equal(formatJeffersonPause(120), '(.)');
  assert.equal(formatJeffersonPause(600), '(0.6)');
  assert.equal(formatJeffersonPause(1840), '(1.8)');
  assert.equal(formatJeffersonPause(3200), '(3.2)');
});

test('synthesizeJeffersonText keeps explicit jefferson_text and synthesizes fallback markers', () => {
  const withExplicit = synthesizeJeffersonText(
    {
      id: 's1',
      speaker_id: 'S1',
      start: 0,
      end: 3,
      text: 'Hello world',
      jefferson_text: '↑He::llo _world_.',
      annotations: [],
    },
    false,
    true
  );
  assert.equal(withExplicit, '=↑He::llo _world_.');

  const fallback = synthesizeJeffersonText(
    {
      id: 's2',
      speaker_id: 'S2',
      start: 3,
      end: 7,
      text: 'I think we should review this clip',
      annotations: [{ id: 'a1', label: 'brief laughter', category: 'vocal' }],
    },
    true,
    false
  );
  assert.ok(fallback.includes('['));
  assert.ok(fallback.includes(']'));
  assert.ok(fallback.includes('((brief laughter))'));
});

test('buildJeffersonLines generates numbered pause lines and updates with threshold', () => {
  const lines500 = buildJeffersonLines(SAMPLE_TRANSCRIPT, 500);
  const pauses500 = lines500.filter((l) => l.type === 'pause');
  const utterances500 = lines500.filter((l) => l.type === 'utterance');

  assert.equal(utterances500.length, SAMPLE_TRANSCRIPT.segments.length);
  assert.ok(pauses500.length >= 5);
  assert.equal(lines500[0].line_number, 1);

  const lines1500 = buildJeffersonLines(SAMPLE_TRANSCRIPT, 1500);
  const pauses1500 = lines1500.filter((l) => l.type === 'pause');
  assert.equal(pauses1500.length, 3);
  assert.equal(pauses1500[0].text, '(1.8)');
  assert.equal(pauses1500[1].text, '(3.2)');
  assert.equal(pauses1500[2].text, '(2.7)');
});

test('buildJeffersonPlainText outputs aligned monospace lines and catalog includes core symbols', () => {
  const lines = buildJeffersonLines(SAMPLE_TRANSCRIPT, 500);
  const plain = buildJeffersonPlainText(lines, { headerTitle: 'roundtable.mp4' });
  assert.ok(plain.includes('Jefferson Transcription System'));
  assert.ok(plain.includes('01  Lucy Bennett:'));
  assert.ok(plain.includes('(3.2)'));
  assert.ok(JEFFERSON_SYMBOLS.some((s) => s.symbol === '[ ]'));
  assert.ok(JEFFERSON_SYMBOLS.some((s) => s.symbol === '.hhh / hhh'));
  assert.ok(JEFFERSON_SYMBOLS.some((s) => s.symbol === '°word°'));
});
