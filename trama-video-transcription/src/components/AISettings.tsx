import { useState } from 'react';
import { Eye, EyeOff, KeyRound } from 'lucide-react';
import { type AICatalog, type AISettingsValue, type GeminiApi, isSecureConnection, keyHeaders, selectProvider } from '../types/ai';

interface Props {
  catalog: AICatalog | null;
  catalogError: string | null;
  value: AISettingsValue;
  onChange: (value: AISettingsValue) => void;
  onRetry: () => void;
  onUpload: () => void;
}

export function AISettings({ catalog, catalogError, value, onChange, onRetry, onUpload }: Props) {
  const [visible, setVisible] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const secure = isSecureConnection(window.location);
  function change(next: AISettingsValue) {
    setResult(null);
    setVisible(false);
    onChange(next);
  }
  async function testConnection() {
    if (!secure || !value.apiKey || !value.model) return;
    setTesting(true);
    setResult(null);
    try {
      const response = await fetch('/api/test-connection', {
        method: 'POST', cache: 'no-store',
        headers: { ...keyHeaders(value.apiKey), 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider: value.provider, model: value.model, geminiApi: value.geminiApi ?? 'interactions' }),
      });
      const data = await response.json().catch(() => ({})) as { ok?: boolean; error?: string };
      setResult(response.ok && data.ok
        ? 'Model access confirmed. Media analysis has not been tested.'
        : data.error || 'Connection test failed.');
    } catch {
      setResult('Could not connect to the server.');
    } finally {
      setTesting(false);
    }
  }
  return (
    <section className="mx-auto max-w-2xl px-4 py-10 sm:px-6">
      <div className="rounded-xl border border-[#E2E4E7] bg-white p-6 sm:p-8">
        <div className="mb-6 flex items-center gap-3">
          <KeyRound className="h-5 w-5 text-[#0F5C6E]" />
          <h1 className="text-2xl font-semibold">AI Settings</h1>
        </div>
        <p className="mb-6 text-sm text-[#4A515A]">Use your own provider key. Your provider bills your account. The key stays in this page’s memory and disappears on reload.</p>
        {!secure && <p role="alert" className="mb-4 text-red-700">HTTPS is required to enter or send an API key.</p>}
        {catalogError && <p role="alert" className="mb-4 text-red-700">{catalogError} <button className="underline" onClick={onRetry}>Retry</button></p>}
        {!catalog && !catalogError && <p>Loading providers…</p>}
        {catalog && (
          <div className="space-y-5">
            <label className="block text-sm font-medium">Provider
              <select className="mt-2 block w-full rounded-md border border-[#CCD1D6] bg-white p-2.5"
                disabled={testing} value={value.provider}
                onChange={e => change(selectProvider(catalog, e.target.value))}>
                {Object.entries(catalog).map(([id, provider]) => <option key={id} value={id}>{provider.label}</option>)}
              </select>
            </label>
            <label className="block text-sm font-medium">Model
              <select className="mt-2 block w-full rounded-md border border-[#CCD1D6] bg-white p-2.5"
                disabled={testing} value={value.model}
                onChange={e => change({ ...value, model: e.target.value })}>
                {Object.entries(catalog[value.provider]?.models ?? {}).map(([id, model]) =>
                  <option key={id} value={id}>{model.label}</option>)}
              </select>
            </label>
            {value.provider === 'gemini' && (
              <label className="block text-sm font-medium">Gemini API
                <select className="mt-2 block w-full rounded-md border border-[#CCD1D6] bg-white p-2.5"
                  disabled={testing} value={value.geminiApi ?? 'interactions'}
                  onChange={e => change({ ...value, geminiApi: e.target.value as GeminiApi })}>
                  <option value="interactions">Interactions (default)</option>
                  <option value="generateContent">GenerateContent</option>
                </select>
              </label>
            )}
            {value.provider === 'gemini' && (value.geminiApi ?? 'interactions') === 'interactions' && (
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" checked={value.geminiBackgroundConsent ?? false} disabled={testing}
                  onChange={e => change({ ...value, geminiBackgroundConsent: e.target.checked })} />
                <span>Use Gemini background execution. I consent to Google storing the interaction
                  (including input and output) under its retention policy. Trama will request deletion
                  after retrieving the transcript. Google may retain data for 1 day on free tier or
                  7–55 days on paid tier if deletion does not succeed.</span>
              </label>
            )}
            {value.provider === 'gemini' && (
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" checked={value.retryGeminiCapacity ?? false} disabled={testing}
                  onChange={e => change({ ...value, retryGeminiCapacity: e.target.checked })} />
                <span>Allow one retry after a capacity 503 when Google supplies a short wait.
                  This sends the media again and may incur an additional charge.</span>
              </label>
            )}
            <label className="block text-sm font-medium">API key
              <span className="mt-2 flex rounded-md border border-[#CCD1D6]">
                <input className="min-w-0 flex-1 rounded-md p-2.5" type={visible ? 'text' : 'password'}
                  autoComplete="off" spellCheck={false} autoCapitalize="none" disabled={!secure || testing}
                  value={value.apiKey} onChange={e => { setResult(null); onChange({ ...value, apiKey: e.target.value.trim() }); }} />
                <button type="button" className="px-3" aria-label={visible ? 'Hide key' : 'Show key'}
                  onClick={() => setVisible(!visible)}>{visible ? <EyeOff size={18} /> : <Eye size={18} />}</button>
              </span>
            </label>
            <div className="flex flex-wrap gap-3">
              <button className="rounded-md bg-[#0F5C6E] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                disabled={!secure || !value.apiKey || testing} onClick={testConnection}>{testing ? 'Testing…' : 'Test connection'}</button>
              <button className="rounded-md border px-4 py-2 text-sm disabled:opacity-50" disabled={!value.apiKey || testing}
                onClick={() => change({ ...value, apiKey: '' })}>Remove key</button>
              <button className="rounded-md border px-4 py-2 text-sm" onClick={onUpload}>Go to upload</button>
            </div>
            {result && <p role="status" className="text-sm text-[#4A515A]">{result}</p>}
            <p className="text-xs text-[#59636E]">Media is sent through this server to the selected provider. Provider retention and billing rules apply. OpenAI video requires access to GPT-6.3 Astra and video_read.</p>
          </div>
        )}
      </div>
    </section>
  );
}
