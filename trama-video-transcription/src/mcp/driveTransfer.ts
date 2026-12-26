import { downloadGoogleDriveFile, type DrivePickedFile } from '../services/googleDrive';
import { createRelayKey, openSelection, relay, TRAMA_SITE } from './driveRelayCrypto';

export interface DriveSelection {
  url: string;
  expiresAt: number;
  waitForFile: (signal: AbortSignal, progress?: (message: string) => void) => Promise<File>;
  dispose: () => void;
}

/** Prepare before the click so the host can open a real link with a user gesture. */
export async function prepareDriveSelection(): Promise<DriveSelection> {
  if (!globalThis.crypto?.subtle) throw new Error('Secure browser cryptography is unavailable.');
  const { privateKey, spki, flow } = await createRelayKey();
  await relay('create', flow, { spki });
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    void relay('delete', flow).catch(() => {});
  };
  return {
    url: TRAMA_SITE + '/drive-picker.html?flow=' + flow,
    expiresAt: Date.now() + 14 * 60 * 1000,
    dispose,
    async waitForFile(signal, progress) {
      try {
        for (let attempt = 0; attempt < 280; attempt++) {
          if (signal.aborted || disposed) throw new DOMException('Aborted', 'AbortError');
          const result = await relay('poll', flow, {}, signal);
          if (result.envelope) {
            const data = await openSelection(privateKey, result.envelope) as { token?: unknown; picked?: Partial<DrivePickedFile> };
            const p = data.picked;
            if (typeof data.token !== 'string' || data.token.length < 20 || data.token.length > 4096 ||
                !p || typeof p.id !== 'string' || !/^[A-Za-z0-9_-]{1,200}$/.test(p.id) ||
                typeof p.name !== 'string' || p.name.length > 255 || typeof p.mimeType !== 'string' ||
                typeof p.sizeBytes !== 'number' || !Number.isFinite(p.sizeBytes) || p.sizeBytes < 0)
              throw new Error('Invalid Drive selection.');
            progress?.('Downloading your selected file from Drive…');
            return await downloadGoogleDriveFile(p as DrivePickedFile, data.token, { signal });
          }
          await new Promise<void>((resolve, reject) => {
            if (signal.aborted) { reject(new DOMException('Aborted', 'AbortError')); return; }
            const abort = () => { clearTimeout(timer); reject(new DOMException('Aborted', 'AbortError')); };
            const timer = window.setTimeout(() => { signal.removeEventListener('abort', abort); resolve(); }, 3000);
            signal.addEventListener('abort', abort, { once: true });
          });
        }
        throw new Error('Drive selection expired. Please choose the file again.');
      } finally { dispose(); }
    },
  };
}
