export interface AIModel {
  label: string;
  audio: boolean;
  video: boolean;
}
export interface AIProvider {
  label: string;
  models: Record<string, AIModel>;
}
export type AICatalog = Record<string, AIProvider>;
export type GeminiApi = 'interactions' | 'generateContent';
export interface AISettingsValue {
  provider: string;
  model: string;
  apiKey: string;
  geminiApi?: GeminiApi;
  retryGeminiCapacity?: boolean;
  geminiBackgroundConsent?: boolean;
}

export function selectProvider(catalog: AICatalog, provider: string): AISettingsValue {
  const model = Object.keys(catalog[provider]?.models ?? {})[0] ?? '';
  return provider === 'gemini'
    ? { provider, model, apiKey: '', geminiApi: 'interactions' }
    : { provider, model, apiKey: '' };
}

export function isSecureConnection(location: Pick<Location, 'protocol' | 'hostname'>): boolean {
  return location.protocol === 'https:' ||
    (location.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname));
}

export function keyHeaders(apiKey: string): Record<string, string> {
  return { 'X-Trama-Api-Key': apiKey };
}
