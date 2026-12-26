export const TRAMA_SITE = 'https://trama.example';
export type DriveEnvelope = { wrapped: string; iv: string; ciphertext: string };
export function validFlow(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
}
export function toBase64(bytes: ArrayBuffer | Uint8Array): string {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = '';
  for (const b of view) s += String.fromCharCode(b);
  return btoa(s);
}
export function fromBase64(value: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(value), c => c.charCodeAt(0));
}
export async function fingerprint(spki: Uint8Array<ArrayBuffer>): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', spki);
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
}
export async function createRelayKey() {
  const pair = await crypto.subtle.generateKey({ name: 'RSA-OAEP', modulusLength: 2048,
    publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, false, ['encrypt', 'decrypt']);
  const spki = new Uint8Array(await crypto.subtle.exportKey('spki', pair.publicKey));
  return { privateKey: pair.privateKey, spki: toBase64(spki), flow: await fingerprint(spki) };
}
export async function importRelayKey(spki: string, flow: string): Promise<CryptoKey> {
  const bytes = fromBase64(spki);
  if (!validFlow(flow) || await fingerprint(bytes) !== flow) throw new Error('Drive relay key mismatch.');
  return crypto.subtle.importKey('spki', bytes, { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['encrypt']);
}
export async function sealSelection(key: CryptoKey, value: unknown): Promise<DriveEnvelope> {
  const aes = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aes, new TextEncoder().encode(JSON.stringify(value)));
  const wrapped = await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, key, await crypto.subtle.exportKey('raw', aes));
  return { wrapped: toBase64(wrapped), iv: toBase64(iv), ciphertext: toBase64(ciphertext) };
}
export async function openSelection(key: CryptoKey, envelope: DriveEnvelope): Promise<unknown> {
  const raw = await crypto.subtle.decrypt({ name: 'RSA-OAEP' }, key, fromBase64(envelope.wrapped));
  const aes = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
  const text = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64(envelope.iv) }, aes, fromBase64(envelope.ciphertext));
  return JSON.parse(new TextDecoder().decode(text));
}
export async function relay(action: string, flow: string, extra: object = {}, signal?: AbortSignal) {
  const response = await fetch(TRAMA_SITE+'/api/drive-relay.php', { method: 'POST', credentials: 'omit',
    redirect: 'error', cache: 'no-store', signal, headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, flow, ...extra }) });
  const data = await response.json() as { spki?: string; envelope?: DriveEnvelope | null; error?: string };
  if (!response.ok) throw new Error(data.error || 'Drive relay unavailable.');
  return data;
}
