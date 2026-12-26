import { firebaseConfig } from '../config/firebase';
import { MAX_UPLOAD_BYTES } from '../types/transcript';
import { validateMediaFile } from '../utils/transcript';

export const DRIVE_SUPPORTED_MIME_TYPES = [
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'video/x-matroska',
  'video/x-m4v',
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/x-wav',
  'audio/mp4',
  'audio/x-m4a',
  'audio/ogg',
  'audio/webm',
];

export interface DrivePickedFile {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
}

export interface DriveFolder {
  id: string;
  name: string;
}

export class DriveAuthError extends Error {
  constructor(message = 'Your Google Drive session expired. Please sign in again.') {
    super(message);
    this.name = 'DriveAuthError';
  }
}

interface GooglePickerDocument {
  id?: string;
  name?: string;
  mimeType?: string;
  sizeBytes?: number;
}

interface GooglePickerResponse {
  action?: string;
  docs?: GooglePickerDocument[];
}

interface GooglePickerBuilderInstance {
  addView: (view: unknown) => GooglePickerBuilderInstance;
  setAppId: (appId: string) => GooglePickerBuilderInstance;
  setOAuthToken: (token: string) => GooglePickerBuilderInstance;
  setCallback: (cb: (data: GooglePickerResponse) => void) => GooglePickerBuilderInstance;
  setOrigin: (origin: string) => GooglePickerBuilderInstance;
  setTitle: (title: string) => GooglePickerBuilderInstance;
  enableFeature: (feature: unknown) => GooglePickerBuilderInstance;
  build: () => { setVisible: (visible: boolean) => void };
}

interface GoogleDocsViewInstance {
  setMimeTypes: (mimeTypes: string) => GoogleDocsViewInstance;
  setIncludeFolders: (include: boolean) => GoogleDocsViewInstance;
  setSelectFolderEnabled: (enabled: boolean) => GoogleDocsViewInstance;
}

interface GapiGlobal {
  load: (api: string, options: { callback: () => void; onerror?: () => void }) => void;
}

interface GoogleGlobal {
  picker: {
    PickerBuilder: new () => GooglePickerBuilderInstance;
    DocsView: new (viewId: unknown) => GoogleDocsViewInstance;
    ViewId: {
      DOCS: unknown;
      DOCS_VIDEOS: unknown;
      FOLDERS: unknown;
    };
    Action: {
      PICKED: string;
      CANCEL: string;
    };
    Feature: {
      NAV_HIDDEN: unknown;
    };
  };
}

declare global {
  interface Window {
    gapi?: GapiGlobal;
    google?: GoogleGlobal;
  }
}

let pickerLoaderPromise: Promise<void> | null = null;

function loadGapiScript(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Google Picker is only available in the browser.'));
  }

  if (window.gapi && window.google?.picker) {
    return Promise.resolve();
  }

  if (pickerLoaderPromise) {
    return pickerLoaderPromise;
  }

  pickerLoaderPromise = new Promise<void>((resolve, reject) => {
    const loadPickerModule = () => {
      if (!window.gapi) {
        reject(new Error('Google API client failed to initialize.'));
        return;
      }
      window.gapi.load('picker', {
        callback: () => {
          if (window.google?.picker) {
            resolve();
          } else {
            reject(new Error('Google Picker module did not become available.'));
          }
        },
        onerror: () => {
          reject(new Error('Could not load the Google Drive file picker.'));
        },
      });
    };

    const existingScript = document.querySelector<HTMLScriptElement>(
      'script[src="https://apis.google.com/js/api.js"]'
    );

    if (window.gapi) {
      loadPickerModule();
      return;
    }

    if (existingScript) {
      existingScript.addEventListener('load', loadPickerModule, { once: true });
      existingScript.addEventListener(
        'error',
        () => reject(new Error('Could not reach Google Drive picker service.')),
        { once: true }
      );
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://apis.google.com/js/api.js';
    script.async = true;
    script.defer = true;
    script.onload = loadPickerModule;
    script.onerror = () =>
      reject(new Error('Could not reach Google Drive picker service.'));
    document.head.appendChild(script);
  }).catch((error) => {
    pickerLoaderPromise = null;
    throw error;
  });

  return pickerLoaderPromise;
}

function resolvePickerOrigin(): string {
  if (
    typeof window !== 'undefined' &&
    window.location.ancestorOrigins &&
    window.location.ancestorOrigins.length > 0
  ) {
    return window.location.ancestorOrigins[window.location.ancestorOrigins.length - 1];
  }
  return window.location.origin;
}

export async function openGoogleDrivePicker(
  accessToken: string
): Promise<DrivePickedFile | null> {
  await loadGapiScript();

  if (!window.google?.picker) {
    throw new Error('Google Drive picker is unavailable.');
  }

  const pickerApi = window.google.picker;

  return new Promise<DrivePickedFile | null>((resolve) => {
    const mediaView = new pickerApi.DocsView(pickerApi.ViewId.DOCS)
      .setMimeTypes(DRIVE_SUPPORTED_MIME_TYPES.join(','))
      .setIncludeFolders(true)
      .setSelectFolderEnabled(false);

    const picker = new pickerApi.PickerBuilder()
      .addView(mediaView)
      .setAppId(String(firebaseConfig.messagingSenderId))
      .setOAuthToken(accessToken)
      .setOrigin(resolvePickerOrigin())
      .setTitle('Select a video or audio file')
      .setCallback((data: GooglePickerResponse) => {
        if (data.action === pickerApi.Action.PICKED) {
          const picked = data.docs?.[0];
          if (!picked?.id || !picked.name) {
            resolve(null);
            return;
          }
          resolve({
            id: picked.id,
            name: picked.name,
            mimeType: picked.mimeType || 'application/octet-stream',
            sizeBytes: typeof picked.sizeBytes === 'number' ? picked.sizeBytes : 0,
          });
          return;
        }

        if (data.action === pickerApi.Action.CANCEL) {
          resolve(null);
        }
      })
      .build();

    picker.setVisible(true);
  });
}

export async function openGoogleDriveFolderPicker(
  accessToken: string
): Promise<DriveFolder | null> {
  await loadGapiScript();

  if (!window.google?.picker) {
    throw new Error('Google Drive picker is unavailable.');
  }

  const pickerApi = window.google.picker;

  return new Promise<DriveFolder | null>((resolve) => {
    const folderView = new pickerApi.DocsView(pickerApi.ViewId.FOLDERS)
      .setIncludeFolders(true)
      .setSelectFolderEnabled(true)
      .setMimeTypes('application/vnd.google-apps.folder');

    const picker = new pickerApi.PickerBuilder()
      .addView(folderView)
      .setAppId(String(firebaseConfig.messagingSenderId))
      .setOAuthToken(accessToken)
      .setOrigin(resolvePickerOrigin())
      .setTitle('Select a destination folder in Google Drive')
      .setCallback((data: GooglePickerResponse) => {
        if (data.action === pickerApi.Action.PICKED) {
          const picked = data.docs?.[0];
          if (!picked?.id || !picked.name) {
            resolve(null);
            return;
          }
          resolve({
            id: picked.id,
            name: picked.name,
          });
          return;
        }

        if (data.action === pickerApi.Action.CANCEL) {
          resolve(null);
        }
      })
      .build();

    picker.setVisible(true);
  });
}

function inferMimeTypeFromName(fileName: string, fallback: string): string {
  if (
    fallback &&
    (fallback.startsWith('video/') || fallback.startsWith('audio/'))
  ) {
    return fallback;
  }

  const lower = fileName.toLowerCase();
  if (lower.endsWith('.mp4') || lower.endsWith('.m4v')) return 'video/mp4';
  if (lower.endsWith('.webm')) return 'video/webm';
  if (lower.endsWith('.mov')) return 'video/quicktime';
  if (lower.endsWith('.mkv')) return 'video/x-matroska';
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (lower.endsWith('.m4a')) return 'audio/mp4';
  if (lower.endsWith('.ogg')) return 'audio/ogg';
  return fallback || 'application/octet-stream';
}

export async function downloadGoogleDriveFile(
  picked: DrivePickedFile,
  accessToken: string,
  options?: {
    signal?: AbortSignal;
    onProgress?: (loadedBytes: number, totalBytes: number) => void;
  }
): Promise<File> {
  if (picked.sizeBytes > MAX_UPLOAD_BYTES) {
    const sizeMb = (picked.sizeBytes / (1024 * 1024)).toFixed(1);
    const maxMb = (MAX_UPLOAD_BYTES / (1024 * 1024)).toFixed(0);
    throw new Error(
      `This Google Drive file (${sizeMb} MB) exceeds the ${maxMb} MB limit.`
    );
  }

  const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
    picked.id
  )}?alt=media&supportsAllDrives=true`;

  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: options?.signal,
  });

  if (response.status === 401) {
    throw new DriveAuthError();
  }

  if (response.status === 403) {
    let reason = '';
    let detail = '';
    try {
      const errBody = (await response.json()) as {
        error?: {
          message?: string;
          errors?: Array<{ reason?: string; message?: string }>;
        };
      };
      reason = errBody?.error?.errors?.[0]?.reason ?? '';
      detail = errBody?.error?.message ?? '';
    } catch {
      // Ignore JSON parse failures on non-JSON error responses.
    }

    if (reason === 'cannotDownloadFile' || detail.toLowerCase().includes('download')) {
      throw new Error(
        `Downloading "${picked.name}" is disabled by the file owner or organization. Ask for download access or upload a local copy.`
      );
    }

    if (
      reason === 'appNotAuthorizedToFile' ||
      detail.toLowerCase().includes('not granted the app')
    ) {
      throw new DriveAuthError(
        'Google Drive did not authorize read access for this file. Please disconnect, reconnect, and pick the file again.'
      );
    }

    throw new Error(
      detail
        ? `Google Drive denied access (${reason || '403'}): ${detail}`
        : 'Permission denied for this Google Drive file. Make sure you can download it and try again.'
    );
  }

  if (!response.ok) {
    throw new Error(
      `Could not download "${picked.name}" from Google Drive (HTTP ${response.status}).`
    );
  }

  const headerLength = Number(response.headers.get('content-length') || '0');
  const totalBytes = headerLength > 0 ? headerLength : picked.sizeBytes;

  if (headerLength > MAX_UPLOAD_BYTES) {
    const sizeMb = (headerLength / (1024 * 1024)).toFixed(1);
    const maxMb = (MAX_UPLOAD_BYTES / (1024 * 1024)).toFixed(0);
    throw new Error(
      `This Google Drive file (${sizeMb} MB) exceeds the ${maxMb} MB limit.`
    );
  }

  let blob: Blob;
  const resolvedType = inferMimeTypeFromName(picked.name, picked.mimeType);

  if (response.body && typeof response.body.getReader === 'function') {
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let loadedBytes = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        loadedBytes += value.byteLength;
        if (loadedBytes > MAX_UPLOAD_BYTES) {
          await reader.cancel();
          const maxMb = (MAX_UPLOAD_BYTES / (1024 * 1024)).toFixed(0);
          throw new Error(
            `This Google Drive file exceeds the ${maxMb} MB limit.`
          );
        }
        chunks.push(value);
        options?.onProgress?.(loadedBytes, totalBytes);
      }
    }

    const bufferParts = chunks.map(
      (chunk) =>
        chunk.buffer.slice(chunk.byteOffset, chunk.byteOffset + chunk.byteLength) as ArrayBuffer
    );
    blob = new Blob(bufferParts, { type: resolvedType });
  } else {
    blob = await response.blob();
    if (blob.size > MAX_UPLOAD_BYTES) {
      const maxMb = (MAX_UPLOAD_BYTES / (1024 * 1024)).toFixed(0);
      throw new Error(`This Google Drive file exceeds the ${maxMb} MB limit.`);
    }
    options?.onProgress?.(blob.size, blob.size);
  }

  const file = new File([blob], picked.name, { type: resolvedType });
  const validation = validateMediaFile(file);
  if (!validation.ok) {
    throw new Error(validation.error);
  }

  return file;
}

export interface DriveSavedDoc {
  id: string;
  name: string;
  webViewLink: string;
}

/**
 * Uploads a generated Word (.docx) Blob to Google Drive using multipart/related
 * upload and requests automatic conversion to a native Google Doc.
 * Uses the already-authorized `https://www.googleapis.com/auth/drive.file` scope.
 */
export async function uploadDocxAsGoogleDoc(
  docxBlob: Blob,
  title: string,
  accessToken: string,
  folderId?: string
): Promise<DriveSavedDoc> {
  const safeName = title.trim() || 'Trama Jefferson Transcript';
  const metadata: {
    name: string;
    mimeType: string;
    parents?: string[];
  } = {
    name: safeName,
    mimeType: 'application/vnd.google-apps.document',
  };

  if (folderId) {
    metadata.parents = [folderId];
  }

  const boundary = `trama_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  const metadataPart =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n`;
  const fileHeaderPart =
    `--${boundary}\r\n` +
    `Content-Type: application/vnd.openxmlformats-officedocument.wordprocessingml.document\r\n\r\n`;
  const closingPart = `\r\n--${boundary}--`;

  const body = new Blob([metadataPart, fileHeaderPart, docxBlob, closingPart], {
    type: `multipart/related; boundary=${boundary}`,
  });

  const url =
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,name,webViewLink';

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body,
  });

  if (response.status === 401) {
    throw new DriveAuthError();
  }

  if (response.status === 403) {
    let detail = '';
    try {
      const errBody = (await response.json()) as {
        error?: { message?: string };
      };
      detail = errBody?.error?.message ?? '';
    } catch {
      // Ignore non-JSON error responses.
    }
    throw new Error(
      detail
        ? `Google Drive denied permission to save in that location: ${detail}`
        : 'Google Drive denied permission to save in that location. Choose another folder or reconnect and try again.'
    );
  }

  if (!response.ok) {
    let detail = '';
    try {
      const errBody = (await response.json()) as {
        error?: { message?: string };
      };
      detail = errBody?.error?.message ?? '';
    } catch {
      // Ignore non-JSON error responses.
    }
    throw new Error(
      detail
        ? `Could not save to Google Drive (${response.status}): ${detail}`
        : `Could not save to Google Drive (HTTP ${response.status}).`
    );
  }

  const created = (await response.json()) as {
    id?: string;
    name?: string;
    webViewLink?: string;
  };

  if (!created?.id) {
    throw new Error('Google Drive did not return the created file ID.');
  }

  return {
    id: created.id,
    name: created.name || safeName,
    webViewLink:
      created.webViewLink || `https://docs.google.com/document/d/${created.id}/edit`,
  };
}

