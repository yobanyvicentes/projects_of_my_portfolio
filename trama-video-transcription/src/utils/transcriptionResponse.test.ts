import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readTranscriptionResponse } from './transcriptionResponse';
import { SAMPLE_TRANSCRIPT } from '../data/sampleTranscript';

function stream(lines: string[], status = 200) {
  const encoder = new TextEncoder();
  return new Response(new ReadableStream({
    start(controller) {
      lines.forEach(line => controller.enqueue(encoder.encode(line)));
      controller.close();
    },
  }), { status, headers: { 'Content-Type': 'application/x-ndjson' } });
}

test('accepts legacy JSON result', async () => {
  const response = Response.json({ transcript: SAMPLE_TRANSCRIPT, warnings: ['cleanup warning'] });
  const result = await readTranscriptionResponse(response);
  assert.deepEqual(result.transcript, SAMPLE_TRANSCRIPT);
  assert.deepEqual(result.warnings, ['cleanup warning']);
});

test('parses split NDJSON records and padded heartbeat events', async () => {
  let beats = 0;
  const heartbeat = JSON.stringify({ type: 'heartbeat' }) + ' '.repeat(4096) + '\n';
  const final = JSON.stringify({ type: 'result', status: 200, payload: { transcript: SAMPLE_TRANSCRIPT } }) + '\n';
  const result = await readTranscriptionResponse(stream([heartbeat.slice(0, 11), heartbeat.slice(11), heartbeat, final.slice(0, 17), final.slice(17)]), () => beats++);
  assert.equal(beats, 2);
  assert.deepEqual(result.transcript, SAMPLE_TRANSCRIPT);
});

test('a streamed provider failure preserves safe status and diagnostic id', async () => {
  await assert.rejects(readTranscriptionResponse(stream([
    '{"type":"heartbeat"}\n',
    '{"type":"result","status":429,"payload":{"error":"Quota reached.","request_id":"abcdef1234567890"}}\n',
  ])), /Quota reached.*abcdef1234567890/);
});

test('HTML gateway errors report exact status and warn about possible provider usage', async () => {
  await assert.rejects(readTranscriptionResponse(new Response('<html>private server response</html>', {
    status: 504, headers: { 'Content-Type': 'text/html' },
  })), err => err instanceof Error && /HTTP 504/.test(err.message) &&
    /API usage/.test(err.message) && !err.message.includes('private server response'));
});

test('truncated stream is not treated as success or retried', async () => {
  await assert.rejects(readTranscriptionResponse(stream(['{"type":"heartbeat"}\n'])), /closed the analysis stream.*API usage/);
});

test('complete terminal result is returned without waiting for EOF', async () => {
  let cancelled = false;
  const terminal = JSON.stringify({ type: 'result', status: 200, payload: { transcript: SAMPLE_TRANSCRIPT } }) + '\n';
  const response = new Response(new ReadableStream({
    start(controller) { controller.enqueue(new TextEncoder().encode(terminal)); },
    cancel() { cancelled = true; },
  }), { headers: { 'Content-Type': 'application/x-ndjson' } });
  const result = await readTranscriptionResponse(response);
  assert.deepEqual(result.transcript, SAMPLE_TRANSCRIPT);
  assert.equal(cancelled, true);
});

test('interrupted analysis preserves the request ID', async () => {
  const response = new Response(new ReadableStream({
    start(controller) { controller.error(new TypeError('network error')); },
  }), { headers: { 'Content-Type': 'application/x-ndjson', 'X-Trama-Request-Id': 'abcdef1234567890' } });
  await assert.rejects(readTranscriptionResponse(response), /connection was interrupted.*abcdef1234567890/);
});

test('preserves generated output for a local download on a parse failure', async () => {
  const response = stream([JSON.stringify({ type: 'result', status: 502,
    payload: { error: 'Invalid transcript', raw_output: '{"segments":[' } }) + '\n']);
  await assert.rejects(readTranscriptionResponse(response), (error: unknown) =>
    error instanceof Error && error.name === 'AnalysisOutputError' &&
    'rawOutput' in error && error.rawOutput === '{"segments":[');
});
