import { keyHeaders } from '../types/ai';
import { readTranscriptionResponse } from './transcriptionResponse';

export type BackgroundJob = {
  id: string;
  file?: string;
  model: string;
  metadata: { source_filename: string; mime_type: string; file_size_bytes: number;
    language: string; pause_threshold_ms: number; visual: boolean };
};
const storageKey = 'trama-gemini-background-v1';
export function readBackgroundJob(): BackgroundJob | null {
  try {
    const job = JSON.parse(sessionStorage.getItem(storageKey) ?? 'null') as BackgroundJob | null;
    return job && /^[A-Za-z0-9_-]{1,200}$/.test(job.id) && job.model && job.metadata ? job : null;
  } catch { return null; }
}
export function saveBackgroundJob(job: BackgroundJob | null): void {
  try {
    if (job) sessionStorage.setItem(storageKey, JSON.stringify(job));
    else sessionStorage.removeItem(storageKey);
  } catch { /* The current page can still poll without session storage. */ }
}
async function request(job: BackgroundJob, key: string, action: 'poll' | 'delete', signal?: AbortSignal, base = '') {
  return fetch(base+'/api/gemini-background.php', {
    credentials: 'omit', redirect: 'error',
    method: 'POST', cache: 'no-store', signal,
    headers: { ...keyHeaders(key), 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, ...job })
  });
}
function wait(signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(new DOMException('Aborted', 'AbortError')); return; }
    const abort = () => { clearTimeout(timer); reject(new DOMException('Aborted', 'AbortError')); };
    const timer = window.setTimeout(() => { signal.removeEventListener('abort', abort); resolve(); }, 5000);
    signal.addEventListener('abort', abort, { once: true });
  });
}
export async function pollBackgroundJob(job: BackgroundJob, key: string, signal: AbortSignal, base = '') {
  let failures = 0;
  while (!signal.aborted) {
    let response: Response;
    try { response = await request(job, key, 'poll', signal, base); }
    catch (error) {
      if (signal.aborted || ++failures > 3) throw error;
      await wait(signal);
      continue;
    }
    if (response.status === 202) { failures = 0; await wait(signal); continue; }
    return readTranscriptionResponse(response);
  }
  throw new DOMException('Aborted', 'AbortError');
}
export async function deleteBackgroundJob(job: BackgroundJob, key: string, base = ''): Promise<void> {
  const response = await request(job, key, 'delete', undefined, base);
  if (!response.ok) throw new Error('Could not delete the stored Google interaction. Check Google AI Studio.');
}
