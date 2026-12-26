import test from 'node:test';
import assert from 'node:assert/strict';
import { createTranscriptionForm } from '../mcp/transcriptionPreset';

test('ChatGPT uses the fixed Helium Interactions preset without background or retry consent', () => {
  const file = new File(['test'], 'lesson.mp4', { type: 'video/mp4' });
  const form = createTranscriptionForm(file);
  assert.equal(form.get('file'), file);
  assert.deepEqual(Object.fromEntries([...form.entries()].filter(([key]) => key !== 'file')), {
    provider: 'gemini', model: 'gemini-helium', geminiApi: 'interactions',
    language: 'auto', expectedSpeakers: '0', pauseThresholdMs: '500', includeVisualAnnotations: 'true',
  });
  assert.equal(form.has('geminiBackgroundConsent'), false);
  assert.equal(form.has('retryGeminiCapacity'), false);
  assert.equal(form.has('apiKey'), false);
});
