import test from 'node:test';
import assert from 'node:assert/strict';
import { createRelayKey, importRelayKey, sealSelection, openSelection, validFlow } from '../mcp/driveRelayCrypto';
import { deleteBackgroundJob, type BackgroundJob } from './geminiBackground';

test('Drive relay binds the public key to the flow and encrypts selection', async () => {
  const { privateKey, spki, flow } = await createRelayKey();
  assert.equal(validFlow(flow), true);
  assert.equal(validFlow('bad'), false);
  await assert.rejects(importRelayKey(spki, 'a'.repeat(64)));
  const publicKey = await importRelayKey(spki, flow);
  const selection = { token: 'private-test-token', picked: { id: 'file_123', name: 'sample.mp4' } };
  const envelope = await sealSelection(publicKey, selection);
  assert.ok(!JSON.stringify(envelope).includes(selection.token));
  assert.deepEqual(await openSelection(privateKey, envelope), selection);
  await assert.rejects(openSelection(privateKey, { ...envelope, ciphertext: 'AAAA' }));
});

test('Background cleanup uses the selected site and never places the key in the URL', async (t) => {
  const job: BackgroundJob = { id: 'interaction_123', model: 'gemini-helium', metadata: {
    source_filename: 'sample.mp4', mime_type: 'video/mp4', file_size_bytes: 5,
    language: 'en', pause_threshold_ms: 500, visual: true } };
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  t.mock.method(globalThis, 'fetch', async (url: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    return new Response('{"ok":true}', { status: 200 });
  });
  await deleteBackgroundJob(job, 'private-test-key', 'https://trama.example');
  assert.equal(calls[0].url, 'https://trama.example/api/gemini-background.php');
  assert.equal((calls[0].init?.headers as Record<string, string>)['X-Trama-Api-Key'], 'private-test-key');
  assert.equal(JSON.parse(String(calls[0].init?.body)).action, 'delete');
});
