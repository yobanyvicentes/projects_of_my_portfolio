/** The ChatGPT panel uses the tested Gemini configuration without exposing settings. */
export function createTranscriptionForm(file: File): FormData {
  const body = new FormData();
  body.append('file', file);
  body.append('provider', 'gemini');
  body.append('model', 'gemini-helium');
  body.append('geminiApi', 'interactions');
  body.append('language', 'auto');
  body.append('expectedSpeakers', '0');
  body.append('pauseThresholdMs', '500');
  body.append('includeVisualAnnotations', 'true');
  return body;
}
