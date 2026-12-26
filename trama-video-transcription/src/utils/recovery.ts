import { AnalysisTransportError } from './transcriptionResponse';

const STORAGE_KEY = 'trama-recovery-v1';
const TOKEN_LIFETIME = 20 * 60 * 1000;
type StoredRecovery = { token: string; created: number };

export function readRecoveryToken(): string | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as StoredRecovery;
    if (/^[a-f0-9]{64}$/.test(value.token) && Number.isFinite(value.created) &&
        Date.now() - value.created < TOKEN_LIFETIME && Date.now() >= value.created) return value.token;
    sessionStorage.removeItem(STORAGE_KEY);
  } catch { /* Storage may be unavailable in a sandbox. */ }
  return null;
}

export function createRecoveryToken(): string | null {
  if (!globalThis.crypto?.getRandomValues) return null;
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const token = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
  try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ token, created: Date.now() })); } catch {}
  return token;
}

export function forgetRecoveryToken(token: string): void {
  try {
    const current = readRecoveryToken();
    if (current === token) sessionStorage.removeItem(STORAGE_KEY);
  } catch {}
}

export async function acknowledgeRecovery(token: string, endpoint = '/api/recover'): Promise<void> {
  forgetRecoveryToken(token);
  try {
    await fetch(endpoint, { method: 'POST', cache: 'no-store', keepalive: true,
      headers: { 'Content-Type': 'application/json', 'X-Trama-Recovery-Token': token },
      body: JSON.stringify({ action: 'delete' }), credentials: 'omit' });
  } catch { /* The server expires the encrypted result automatically. */ }
}

function delay(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(new DOMException('Aborted', 'AbortError')); return; }
    const abort = () => { window.clearTimeout(timer); reject(new DOMException('Aborted', 'AbortError')); };
    const timer = window.setTimeout(() => { signal.removeEventListener('abort', abort); resolve(); }, ms);
    signal.addEventListener('abort', abort, { once: true });
  });
}

/** Poll only for a saved result. This endpoint never invokes an AI provider. */
export async function recoverResponse(token: string, signal: AbortSignal, endpoint = '/api/recover',
  maxWaitMs = 320000): Promise<Response> {
  const deadline = Date.now() + maxWaitMs;
  while (Date.now() < deadline) {
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
    try {
      const response = await fetch(endpoint, { method: 'POST', cache: 'no-store', signal,
        headers: { 'Content-Type': 'application/json', 'X-Trama-Recovery-Token': token },
        body: JSON.stringify({ action: 'read' }), credentials: 'omit' });
      if (response.ok && response.status !== 202) {
        const data = await response.json() as { status?: number; payload?: unknown };
        if (Number.isInteger(data.status) && data.status! >= 200 && data.status! <= 599 && data.payload) {
          return new Response(JSON.stringify(data.payload), { status: data.status, headers: { 'Content-Type': 'application/json' } });
        }
      }
    } catch (error) {
      if (signal.aborted) throw error;
      // A temporary network failure is safe to retry on this read-only endpoint.
    }
    await delay(Math.min(5000, Math.max(1, deadline - Date.now())), signal);
  }
  throw new AnalysisTransportError('No saved result is available yet. Check again without starting a new analysis.');
}
