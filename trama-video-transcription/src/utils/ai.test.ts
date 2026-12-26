import test from 'node:test';
import assert from 'node:assert/strict';
import { isSecureConnection, keyHeaders, selectProvider, type AICatalog } from '../types/ai';

const catalog: AICatalog = {
  gemini: { label: 'Gemini', models: { g: { label: 'G', audio: true, video: true } } },
  openai: { label: 'OpenAI', models: { o: { label: 'O', audio: true, video: true } } },
};

test('changing provider resets the key and selects an authorized model', () => {
  assert.deepEqual(selectProvider(catalog, 'openai'), { provider: 'openai', model: 'o', apiKey: '' });
  assert.equal(selectProvider(catalog, 'unknown').model, '');
});

test('keys use request headers and require HTTPS outside local development', () => {
  assert.deepEqual(keyHeaders('example-key'), { 'X-Trama-Api-Key': 'example-key' });
  assert.equal(isSecureConnection({ protocol: 'http:', hostname: 'example.org' }), false);
  assert.equal(isSecureConnection({ protocol: 'https:', hostname: 'example.org' }), true);
  assert.equal(isSecureConnection({ protocol: 'http:', hostname: 'localhost' }), true);
});

test('Gemini defaults to Interactions', () => {
  assert.deepEqual(selectProvider(catalog, 'gemini'), {
    provider: 'gemini', model: 'g', apiKey: '', geminiApi: 'interactions',
  });
});
