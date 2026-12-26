import { useRef, useState, type DragEvent } from 'react';
import {
  AlertCircle,
  ArrowRight,
  FileAudio,
  FileVideo,
  Loader2,
  Play,
  Upload,
  X,
} from 'lucide-react';
import type { TranscriptionRequestOptions } from '../types/transcript';
import { validateMediaFile } from '../utils/transcript';
import type { UseGoogleDriveResult } from '../hooks/useGoogleDrive';
import { GoogleSignInButton } from './GoogleSignInButton';
import { GoogleDriveIcon } from './GoogleDriveIcon';

interface UploadViewProps {
  selectedFile: File | null;
  previewUrl: string | null;
  options: TranscriptionRequestOptions;
  isProcessing: boolean;
  processingStage: number;
  elapsedSeconds: number;
  errorMessage: string | null;
  hasActiveTranscript: boolean;
  googleDrive: UseGoogleDriveResult;
  onSelectFile: (file: File | null) => void;
  onChangeOptions: (next: TranscriptionRequestOptions) => void;
  onStartTranscription: () => void;
  onCancelTranscription: () => void;
  onLoadSample: () => void;
  onResumeTranscript: () => void;
}

const PROCESSING_STAGES = [
  'Uploading media file to the server',
  'Analyzing media and preparing the transcript',
];

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(0)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function UploadView({
  selectedFile,
  previewUrl,
  options,
  isProcessing,
  processingStage,
  elapsedSeconds,
  errorMessage,
  hasActiveTranscript,
  googleDrive,
  onSelectFile,
  onChangeOptions,
  onStartTranscription,
  onCancelTranscription,
  onLoadSample,
  onResumeTranscript,
}: UploadViewProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const displayedError = localError || googleDrive.driveError || errorMessage;
  const isDriveBusy =
    googleDrive.isSigningInDrive ||
    googleDrive.isOpeningPicker ||
    Boolean(googleDrive.driveDownload);

  const driveProgressPercent =
    googleDrive.driveDownload && googleDrive.driveDownload.totalBytes > 0
      ? Math.min(
          100,
          Math.round(
            (googleDrive.driveDownload.loadedBytes /
              googleDrive.driveDownload.totalBytes) *
              100
          )
        )
      : null;

  function handleIncomingFile(file: File | undefined) {
    if (!file) return;
    const validation = validateMediaFile(file);
    if (!validation.ok) {
      setLocalError(validation.error);
      return;
    }
    setLocalError(null);
    googleDrive.clearDriveError();
    onSelectFile(file);
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    handleIncomingFile(file);
  }

  const isVideoFile =
    selectedFile?.type.startsWith('video/') ||
    /\.(mp4|webm|mov|m4v|mkv)$/i.test(selectedFile?.name ?? '');

  if (isProcessing && selectedFile) {
    return (
      <section className="mx-auto max-w-4xl px-4 py-12 sm:px-6 lg:px-8">
        <div className="border border-[#E2E4E7] bg-white p-6 sm:p-10 rounded-lg">
          <div className="flex flex-col gap-6 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-[#14171A] text-balance">
                Analyzing {selectedFile.name}
              </h1>
              <p className="mt-1.5 text-sm text-[#4A515A]">
                {formatBytes(selectedFile.size)} · Processing media track and building the multimodal transcript.
              </p>
            </div>
            <button
              type="button"
              onClick={onCancelTranscription}
              className="whitespace-nowrap shrink-0 self-start rounded-md border border-[#E2E4E7] px-4 py-2 text-xs font-medium text-[#4A515A] hover:bg-[#F6F6F4] hover:text-[#14171A] transition-colors"
            >
              Cancel analysis
            </button>
          </div>

          {isVideoFile && previewUrl && (
            <div className="mt-6 overflow-hidden rounded-md border border-[#E2E4E7] bg-[#14171A]">
              <video
                src={previewUrl}
                muted
                controls
                className="max-h-64 w-full object-contain"
              />
            </div>
          )}

          <ol className="mt-8 divide-y divide-[#E2E4E7] border-t border-b border-[#E2E4E7]">
            {PROCESSING_STAGES.map((label, index) => {
              const isDone = index < processingStage;
              const isCurrent = index === processingStage;
              return (
                <li
                  key={label}
                  className="flex items-center justify-between gap-4 py-3.5 text-sm"
                >
                  <div className="flex items-center gap-3">
                    <span className="font-mono text-xs tabular-nums text-[#6C7480]">
                      0{index + 1}.
                    </span>
                    <span
                      className={
                        isCurrent
                          ? 'font-semibold text-[#14171A]'
                          : isDone
                            ? 'text-[#0F5C6E]'
                            : 'text-[#6C7480]'
                      }
                    >
                      {label}
                    </span>
                  </div>
                  <span className="whitespace-nowrap text-xs font-medium">
                    {isDone ? (
                      <span className="text-[#0F5C6E]">Complete</span>
                    ) : isCurrent ? (
                      <span className="inline-flex items-center gap-1.5 text-[#0F5C6E]">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        In progress
                      </span>
                    ) : (
                      <span className="text-[#6C7480]">Pending</span>
                    )}
                  </span>
                </li>
              );
            })}
          </ol>

          <p className="mt-5 text-xs text-[#6C7480]">
            Elapsed: {Math.floor(elapsedSeconds / 60)}:{String(elapsedSeconds % 60).padStart(2, '0')}. Keep this screen open. Processing time depends on the recording and the selected model.
          </p>
        </div>
      </section>
    );
  }

  return (
    <section className="mx-auto max-w-[1440px] px-4 py-10 sm:px-6 lg:px-8 lg:py-14">
      <div className="grid grid-cols-1 items-stretch gap-8 lg:grid-cols-12">
        {/* Left: Editorial headline + dropzone */}
        <div className="flex flex-col justify-between lg:col-span-7">
          <div>
            <h1 className="text-[clamp(2rem,3.6vw,3.15rem)] font-bold leading-[1.08] tracking-[-0.025em] text-[#14171A] text-balance">
              Turn any video into a structured transcript.
            </h1>
            <p className="mt-4 max-w-[62ch] text-[15px] leading-relaxed text-[#4A515A]">
              Upload a multi-speaker video or audio file to extract speaker-diarized turns, non-verbal annotations, overlaps, timed pauses, and full Jefferson notation ready to save to Google Drive (as Google Docs) or download as Word (.docx).
            </p>
          </div>

          <div className="mt-8">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              className={`rounded-lg border border-dashed p-6 transition-colors sm:p-8 ${
                isDragging
                  ? 'border-[#0F5C6E] bg-[#E9F2F4]'
                  : 'border-[#C8CDD5] bg-white hover:border-[#0F5C6E]/60'
              }`}
            >
              <input
                ref={inputRef}
                id="video-upload-input"
                type="file"
                accept="video/*,audio/*,.mp4,.webm,.mov,.m4v,.mkv,.mp3,.wav,.m4a,.ogg"
                onChange={(e) => {
                  handleIncomingFile(e.target.files?.[0]);
                  e.target.value = '';
                }}
                className="sr-only"
              />

              {!selectedFile ? (
                <div className="flex flex-col items-center py-6 text-center">
                  <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#E9F2F4] text-[#0F5C6E]">
                    <Upload className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <p className="mt-4 text-base font-semibold text-[#14171A]">
                    Drag your video or audio file here
                  </p>
                  <p className="mt-1.5 text-xs text-[#6C7480]">
                    MP4, WebM, MOV, MP3, WAV, or M4A · Max 100 MB
                  </p>
                  <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                    <button
                      type="button"
                      onClick={() => inputRef.current?.click()}
                      className="inline-flex items-center gap-2 whitespace-nowrap rounded-md bg-[#14171A] px-4 py-2 text-sm font-medium text-white hover:bg-[#2A2F36] transition-colors"
                    >
                      Choose file
                    </button>
                    <button
                      type="button"
                      disabled={isDriveBusy}
                      onClick={() => {
                        setLocalError(null);
                        if (googleDrive.isDriveConnected) {
                          void googleDrive.openPicker();
                        } else {
                          void googleDrive.signInAndPick();
                        }
                      }}
                      className="inline-flex items-center gap-2 whitespace-nowrap rounded-md border border-[#E2E4E7] bg-white px-4 py-2 text-sm font-medium text-[#14171A] hover:bg-[#F6F6F4] disabled:cursor-not-allowed disabled:opacity-60 transition-colors"
                    >
                      {googleDrive.isSigningInDrive || googleDrive.isOpeningPicker ? (
                        <Loader2 className="h-4 w-4 animate-spin text-[#0F5C6E]" aria-hidden="true" />
                      ) : (
                        <GoogleDriveIcon />
                      )}
                      <span>From Google Drive</span>
                    </button>
                    <button
                      type="button"
                      onClick={onLoadSample}
                      className="inline-flex items-center gap-2 whitespace-nowrap rounded-md border border-[#E2E4E7] bg-white px-4 py-2 text-sm font-medium text-[#14171A] hover:bg-[#F6F6F4] transition-colors"
                    >
                      <Play className="h-3.5 w-3.5 text-[#0F5C6E]" aria-hidden="true" />
                      Try interactive sample
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-[#E9F2F4] text-[#0F5C6E]">
                        {isVideoFile ? (
                          <FileVideo className="h-5 w-5" aria-hidden="true" />
                        ) : (
                          <FileAudio className="h-5 w-5" aria-hidden="true" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-[#14171A]">
                          {selectedFile.name}
                        </p>
                        <p className="mt-0.5 text-xs text-[#6C7480] font-mono tabular-nums">
                          {formatBytes(selectedFile.size)} · {selectedFile.type || 'Media file'}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      aria-label="Remove selected file"
                      onClick={() => {
                        setLocalError(null);
                        onSelectFile(null);
                      }}
                      className="rounded-md p-1.5 text-[#6C7480] hover:bg-[#EFEFED] hover:text-[#14171A] transition-colors"
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>

                  {isVideoFile && previewUrl && (
                    <div className="overflow-hidden rounded-md border border-[#E2E4E7] bg-[#14171A]">
                      <video
                        src={previewUrl}
                        controls
                        className="max-h-56 w-full object-contain"
                      />
                    </div>
                  )}

                  {!isVideoFile && previewUrl && (
                    <audio src={previewUrl} controls className="w-full" />
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <div className="flex flex-wrap items-center gap-4">
                      <button
                        type="button"
                        onClick={() => inputRef.current?.click()}
                        className="text-xs font-medium text-[#0F5C6E] hover:underline"
                      >
                        Change local file
                      </button>
                      <button
                        type="button"
                        disabled={isDriveBusy}
                        onClick={() => {
                          setLocalError(null);
                          if (googleDrive.isDriveConnected) {
                            void googleDrive.openPicker();
                          } else {
                            void googleDrive.signInAndPick();
                          }
                        }}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0F5C6E] hover:underline disabled:opacity-60"
                      >
                        <GoogleDriveIcon />
                        <span>Pick from Google Drive</span>
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={onLoadSample}
                      className="text-xs font-medium text-[#4A515A] hover:text-[#14171A] hover:underline"
                    >
                      Or explore interactive sample
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Google Drive connection & download bar */}
            <div className="mt-4 rounded-lg border border-[#E2E4E7] bg-white px-4 py-3.5">
              {googleDrive.driveDownload ? (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Loader2
                        className="h-4 w-4 shrink-0 animate-spin text-[#0F5C6E]"
                        aria-hidden="true"
                      />
                      <span className="truncate text-sm font-medium text-[#14171A]">
                        Downloading {googleDrive.driveDownload.fileName} from Google Drive…
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={googleDrive.cancelDownload}
                      className="whitespace-nowrap shrink-0 text-xs font-medium text-[#4A515A] hover:text-[#14171A] hover:underline"
                    >
                      Cancel
                    </button>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#EFEFED]">
                    <div
                      className="h-full bg-[#0F5C6E] transition-all duration-150"
                      style={{
                        width:
                          driveProgressPercent !== null
                            ? `${driveProgressPercent}%`
                            : '35%',
                      }}
                    />
                  </div>
                  <p className="font-mono text-[11px] tabular-nums text-[#6C7480]">
                    {formatBytes(googleDrive.driveDownload.loadedBytes)}
                    {googleDrive.driveDownload.totalBytes > 0
                      ? ` / ${formatBytes(googleDrive.driveDownload.totalBytes)} (${driveProgressPercent ?? 0}%)`
                      : ''}
                  </p>
                </div>
              ) : googleDrive.isDriveConnected && googleDrive.driveUser ? (
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <GoogleDriveIcon />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#14171A]">
                        Google Drive connected
                      </p>
                      <p className="truncate text-xs text-[#6C7480]">
                        {googleDrive.driveUser.email || 'Signed in with Google'}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                    <button
                      type="button"
                      disabled={isDriveBusy}
                      onClick={() => {
                        setLocalError(null);
                        void googleDrive.openPicker();
                      }}
                      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-[#0F5C6E] bg-[#E9F2F4] px-3 py-1.5 text-xs font-medium text-[#0F5C6E] hover:bg-[#dcebef] disabled:opacity-60 transition-colors"
                    >
                      {googleDrive.isOpeningPicker && (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      )}
                      <span>Choose from Drive</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void googleDrive.disconnectDrive()}
                      className="whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs font-medium text-[#6C7480] hover:bg-[#F6F6F4] hover:text-[#14171A] transition-colors"
                    >
                      Disconnect
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-start gap-2.5">
                    <div className="mt-0.5">
                      <GoogleDriveIcon />
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-[#14171A]">
                        Import directly from Google Drive
                      </p>
                      <p className="text-xs text-[#6C7480]">
                        Connect your account to browse and attach only the video or audio file you select (read-only, max 100 MB).
                      </p>
                    </div>
                  </div>
                  <div className="shrink-0">
                    <GoogleSignInButton
                      onClick={() => {
                        setLocalError(null);
                        void googleDrive.signInAndPick();
                      }}
                      disabled={googleDrive.isSigningInDrive}
                      label={
                        googleDrive.isSigningInDrive
                          ? 'Connecting…'
                          : 'Sign in with Google'
                      }
                    />
                  </div>
                </div>
              )}
            </div>

            {displayedError && (
              <div
                role="alert"
                className="mt-4 flex flex-col gap-2 rounded-md border border-[#F3C5C5] bg-[#FDF2F2] px-4 py-3 text-sm text-[#991B1B] sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex items-start gap-2.5">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{displayedError}</span>
                </div>
                {googleDrive.driveNeedsReconnect && (
                  <button
                    type="button"
                    onClick={() => {
                      setLocalError(null);
                      void googleDrive.signInAndPick();
                    }}
                    className="whitespace-nowrap self-start shrink-0 rounded-md border border-[#DC2626]/30 bg-white px-3 py-1 text-xs font-medium text-[#991B1B] hover:bg-[#FEF2F2] sm:self-auto"
                  >
                    Reconnect
                  </button>
                )}
              </div>
            )}

            {hasActiveTranscript && (
              <div className="mt-5 flex items-center justify-between border-t border-[#E2E4E7] pt-4 text-sm">
                <span className="text-[#4A515A]">
                  You already have a transcript open in your workspace.
                </span>
                <button
                  type="button"
                  onClick={onResumeTranscript}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap font-medium text-[#0F5C6E] hover:underline"
                >
                  <span>Back to transcript</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Right: Configuration panel */}
        <aside className="flex flex-col justify-between rounded-lg border border-[#E2E4E7] bg-white p-6 lg:col-span-5 lg:p-8">
          <div>
            <h2 className="text-base font-semibold text-[#14171A]">
              Extraction settings
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-[#6C7480]">
              Set speaker hints and the initial silence threshold. You can adjust pauses, speaker names, and annotations afterward without re-processing the video.
            </p>

            <div className="mt-6 space-y-5">
              <div>
                <label
                  htmlFor="language-select"
                  className="block text-xs font-semibold text-[#14171A]"
                >
                  Primary language
                </label>
                <select
                  id="language-select"
                  value={options.language}
                  onChange={(e) =>
                    onChangeOptions({ ...options, language: e.target.value })
                  }
                  className="mt-1.5 w-full rounded-md border border-[#E2E4E7] bg-white px-3 py-2 text-sm text-[#14171A] hover:border-[#C8CDD5]"
                >
                  <option value="en">English</option>
                  <option value="auto">Auto-detect</option>
                  <option value="es">Spanish</option>
                  <option value="pt">Portuguese</option>
                  <option value="fr">French</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="speakers-select"
                  className="block text-xs font-semibold text-[#14171A]"
                >
                  Expected speakers
                </label>
                <select
                  id="speakers-select"
                  value={String(options.expectedSpeakers)}
                  onChange={(e) =>
                    onChangeOptions({
                      ...options,
                      expectedSpeakers: Number(e.target.value),
                    })
                  }
                  className="mt-1.5 w-full rounded-md border border-[#E2E4E7] bg-white px-3 py-2 text-sm text-[#14171A] hover:border-[#C8CDD5]"
                >
                  <option value="0">Auto-detect</option>
                  <option value="2">2 speakers</option>
                  <option value="3">3 speakers</option>
                  <option value="4">4 speakers</option>
                  <option value="5">5 or more speakers</option>
                </select>
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="upload-pause-threshold"
                    className="text-xs font-semibold text-[#14171A]"
                  >
                    Minimum pause threshold
                  </label>
                  <span className="font-mono text-xs font-medium tabular-nums text-[#0F5C6E]">
                    {options.pauseThresholdMs} ms
                  </span>
                </div>
                <input
                  id="upload-pause-threshold"
                  type="range"
                  min={250}
                  max={2500}
                  step={50}
                  value={options.pauseThresholdMs}
                  onChange={(e) =>
                    onChangeOptions({
                      ...options,
                      pauseThresholdMs: Number(e.target.value),
                    })
                  }
                  className="mt-2 w-full accent-[#0F5C6E]"
                />
                <div className="mt-1 flex justify-between text-[11px] font-mono tabular-nums text-[#6C7480]">
                  <span>250 ms</span>
                  <span>1.5 s</span>
                  <span>2.5 s</span>
                </div>
              </div>

              <div className="border-t border-[#E2E4E7] pt-4">
                <label className="flex cursor-pointer items-start gap-3">
                  <input
                    type="checkbox"
                    checked={options.includeVisualAnnotations}
                    onChange={(e) =>
                      onChangeOptions({
                        ...options,
                        includeVisualAnnotations: e.target.checked,
                      })
                    }
                    className="mt-0.5 h-4 w-4 rounded border-[#C8CDD5] accent-[#0F5C6E]"
                  />
                  <span>
                    <span className="block text-sm font-medium text-[#14171A]">
                      Include visual and non-verbal annotations
                    </span>
                    <span className="block text-xs text-[#6C7480] mt-0.5">
                      Captures laughter, emphasis, throat clears, interruptions, and visible on-screen gestures.
                    </span>
                  </span>
                </label>
              </div>
            </div>
          </div>

          <div className="mt-8 border-t border-[#E2E4E7] pt-5">
            <button
              type="button"
              disabled={!selectedFile}
              onClick={onStartTranscription}
              className={`w-full inline-flex items-center justify-center gap-2 rounded-md px-5 py-2.5 text-sm font-semibold transition-colors ${
                selectedFile
                  ? 'bg-[#0F5C6E] text-white hover:bg-[#0B4755]'
                  : 'cursor-not-allowed bg-[#EFEFED] text-[#8A929E]'
              }`}
            >
              <span>Analyze video</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
            <p className="mt-2.5 text-center text-xs text-[#6C7480]">
              Structured output: segments, speakers, pauses, overlaps, annotations, and Jefferson notation.
            </p>
          </div>
        </aside>
      </div>

      {/* Output specification row below the split */}
      <div className="mt-10 grid grid-cols-1 divide-y divide-[#E2E4E7] border-t border-[#E2E4E7] sm:grid-cols-2 sm:divide-y-0 sm:divide-x lg:grid-cols-4">
        {[
          {
            index: '01.',
            title: 'Speaker diarization',
            desc: 'Separates multiple voices and lets you rename any speaker across the entire transcript in one click.',
          },
          {
            index: '02.',
            title: 'Exact overlaps',
            desc: 'Detects and highlights every interval where two or more participants speak simultaneously.',
          },
          {
            index: '03.',
            title: 'Configurable pauses',
            desc: 'Classifies short, medium, and long silences while recalculating thresholds in real time.',
          },
          {
            index: '04.',
            title: 'Jefferson, Drive & Word',
            desc: 'Includes complete Jefferson notation with inline multimodal comments ready to save to Google Drive as a Google Doc or download as .docx.',
          },
        ].map((item) => (
          <div key={item.index} className="py-5 sm:px-5 first:sm:pl-0 last:sm:pr-0">
            <p className="text-xs font-mono text-[#6C7480] tabular-nums">
              {item.index}
            </p>
            <h3 className="mt-1 text-sm font-semibold text-[#14171A]">
              {item.title}
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-[#4A515A]">
              {item.desc}
            </p>
          </div>
        ))}
      </div>
    </section>
  );
}
