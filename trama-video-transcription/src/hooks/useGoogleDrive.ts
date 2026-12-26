import { useCallback, useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  clearAccessToken,
  getAccessToken,
  googleSignIn,
  initAuth,
  logout,
} from '../services/googleAuth';
import {
  downloadGoogleDriveFile,
  DriveAuthError,
  openGoogleDriveFolderPicker,
  openGoogleDrivePicker,
  uploadDocxAsGoogleDoc,
  type DriveFolder,
  type DriveSavedDoc,
} from '../services/googleDrive';

export interface DriveDownloadState {
  fileName: string;
  loadedBytes: number;
  totalBytes: number;
}

export interface UseGoogleDriveResult {
  driveUser: User | null;
  isDriveConnected: boolean;
  isCheckingDriveAuth: boolean;
  isSigningInDrive: boolean;
  isOpeningPicker: boolean;
  isPickingFolder: boolean;
  isSavingDoc: boolean;
  selectedFolder: DriveFolder | null;
  driveDownload: DriveDownloadState | null;
  driveError: string | null;
  driveNeedsReconnect: boolean;
  signInAndPick: () => Promise<void>;
  openPicker: () => Promise<void>;
  chooseSaveFolder: () => Promise<DriveFolder | null>;
  clearSaveFolder: () => void;
  saveDocToDrive: (
    docxBlob: Blob,
    title: string,
    folderId?: string
  ) => Promise<DriveSavedDoc>;
  cancelDownload: () => void;
  disconnectDrive: () => Promise<void>;
  clearDriveError: () => void;
}

export function useGoogleDrive(
  onFileAttached: (file: File) => void
): UseGoogleDriveResult {
  const [driveUser, setDriveUser] = useState<User | null>(null);
  const [driveToken, setDriveToken] = useState<string | null>(null);
  const [isCheckingDriveAuth, setIsCheckingDriveAuth] = useState(true);
  const [isSigningInDrive, setIsSigningInDrive] = useState(false);
  const [isOpeningPicker, setIsOpeningPicker] = useState(false);
  const [isPickingFolder, setIsPickingFolder] = useState(false);
  const [isSavingDoc, setIsSavingDoc] = useState(false);
  const [selectedFolder, setSelectedFolder] = useState<DriveFolder | null>(null);
  const [driveDownload, setDriveDownload] = useState<DriveDownloadState | null>(null);
  const [driveError, setDriveError] = useState<string | null>(null);
  const [driveNeedsReconnect, setDriveNeedsReconnect] = useState(false);

  const downloadAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const unsubscribe = initAuth(
      (signedInUser, token) => {
        setDriveUser(signedInUser);
        setDriveToken(token);
        setDriveNeedsReconnect(false);
        setIsCheckingDriveAuth(false);
      },
      () => {
        setDriveUser(null);
        setDriveToken(null);
        setIsCheckingDriveAuth(false);
      }
    );
    return unsubscribe;
  }, []);

  const pickWithToken = useCallback(
    async (token: string) => {
      setDriveError(null);
      setDriveNeedsReconnect(false);
      setIsOpeningPicker(true);

      let picked = null;
      try {
        picked = await openGoogleDrivePicker(token);
      } catch (err) {
        if (err instanceof DriveAuthError) {
          clearAccessToken();
          setDriveToken(null);
          setDriveUser(null);
          setDriveNeedsReconnect(true);
        }
        setDriveError(
          err instanceof Error
            ? err.message
            : 'Could not open the Google Drive file picker.'
        );
        return;
      } finally {
        setIsOpeningPicker(false);
      }

      if (!picked) {
        return;
      }

      const controller = new AbortController();
      downloadAbortRef.current = controller;
      setDriveDownload({
        fileName: picked.name,
        loadedBytes: 0,
        totalBytes: picked.sizeBytes,
      });

      try {
        const file = await downloadGoogleDriveFile(picked, token, {
          signal: controller.signal,
          onProgress: (loadedBytes, totalBytes) => {
            setDriveDownload({
              fileName: picked.name,
              loadedBytes,
              totalBytes,
            });
          },
        });
        onFileAttached(file);
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') {
          setDriveError('Google Drive download canceled.');
        } else if (err instanceof DriveAuthError) {
          clearAccessToken();
          setDriveToken(null);
          setDriveUser(null);
          setDriveNeedsReconnect(true);
          setDriveError(err.message);
        } else {
          setDriveError(
            err instanceof Error
              ? err.message
              : 'Could not download the selected file from Google Drive.'
          );
        }
      } finally {
        downloadAbortRef.current = null;
        setDriveDownload(null);
      }
    },
    [onFileAttached]
  );

  const openPicker = useCallback(async () => {
    const activeToken = driveToken || getAccessToken();
    if (!activeToken) {
      setDriveNeedsReconnect(true);
      setDriveError('Please sign in with Google to browse your Google Drive.');
      return;
    }
    await pickWithToken(activeToken);
  }, [driveToken, pickWithToken]);

  const signInAndPick = useCallback(async () => {
    setDriveError(null);
    setDriveNeedsReconnect(false);
    setIsSigningInDrive(true);
    try {
      const result = await googleSignIn();
      if (result) {
        setDriveUser(result.user);
        setDriveToken(result.accessToken);
        setIsSigningInDrive(false);
        await pickWithToken(result.accessToken);
      }
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === 'auth/popup-closed-by-user') {
        setDriveError('Sign-in was canceled before completing.');
      } else if (code === 'auth/popup-blocked') {
        setDriveError(
          'Pop-up was blocked by your browser. Please allow pop-ups and try again.'
        );
      } else {
        setDriveError(
          'Could not connect to Google Drive. Please allow pop-ups and try again.'
        );
      }
    } finally {
      setIsSigningInDrive(false);
    }
  }, [pickWithToken]);

  const cancelDownload = useCallback(() => {
    downloadAbortRef.current?.abort();
  }, []);

  const disconnectDrive = useCallback(async () => {
    downloadAbortRef.current?.abort();
    await logout();
    setDriveUser(null);
    setDriveToken(null);
    setSelectedFolder(null);
    setDriveError(null);
    setDriveNeedsReconnect(false);
  }, []);

  const ensureDriveToken = useCallback(async (): Promise<string> => {
    const existing = driveToken || getAccessToken();
    if (existing) {
      return existing;
    }

    setIsSigningInDrive(true);
    try {
      const result = await googleSignIn();
      if (!result) {
        throw new Error('Sign-in was canceled before completing.');
      }
      setDriveUser(result.user);
      setDriveToken(result.accessToken);
      return result.accessToken;
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === 'auth/popup-closed-by-user') {
        throw new Error('Sign-in was canceled before completing.');
      }
      if (code === 'auth/popup-blocked') {
        throw new Error(
          'Pop-up was blocked by your browser. Please allow pop-ups and try again.'
        );
      }
      throw err instanceof Error
        ? err
        : new Error('Could not connect to Google Drive. Please try again.');
    } finally {
      setIsSigningInDrive(false);
    }
  }, [driveToken]);

  const chooseSaveFolder = useCallback(async (): Promise<DriveFolder | null> => {
    setDriveError(null);
    setDriveNeedsReconnect(false);
    const activeToken = await ensureDriveToken();

    setIsPickingFolder(true);
    try {
      const folder = await openGoogleDriveFolderPicker(activeToken);
      if (folder) {
        setSelectedFolder(folder);
      }
      return folder;
    } catch (err) {
      if (err instanceof DriveAuthError) {
        clearAccessToken();
        setDriveToken(null);
        setDriveUser(null);
        setSelectedFolder(null);
        setDriveNeedsReconnect(true);
      }
      throw err;
    } finally {
      setIsPickingFolder(false);
    }
  }, [ensureDriveToken]);

  const clearSaveFolder = useCallback(() => {
    setSelectedFolder(null);
  }, []);

  const saveDocToDrive = useCallback(
    async (
      docxBlob: Blob,
      title: string,
      folderId?: string
    ): Promise<DriveSavedDoc> => {
      setDriveError(null);
      setDriveNeedsReconnect(false);
      const activeToken = await ensureDriveToken();

      setIsSavingDoc(true);
      try {
        return await uploadDocxAsGoogleDoc(
          docxBlob,
          title,
          activeToken,
          folderId ?? selectedFolder?.id
        );
      } catch (err) {
        if (err instanceof DriveAuthError) {
          clearAccessToken();
          setDriveToken(null);
          setDriveUser(null);
          setSelectedFolder(null);
          setDriveNeedsReconnect(true);
        }
        throw err;
      } finally {
        setIsSavingDoc(false);
      }
    },
    [ensureDriveToken, selectedFolder?.id]
  );

  const clearDriveError = useCallback(() => {
    setDriveError(null);
  }, []);

  return {
    driveUser,
    isDriveConnected: Boolean(driveUser && driveToken),
    isCheckingDriveAuth,
    isSigningInDrive,
    isOpeningPicker,
    isPickingFolder,
    isSavingDoc,
    selectedFolder,
    driveDownload,
    driveError,
    driveNeedsReconnect,
    signInAndPick,
    openPicker,
    chooseSaveFolder,
    clearSaveFolder,
    saveDocToDrive,
    cancelDownload,
    disconnectDrive,
    clearDriveError,
  };
}
