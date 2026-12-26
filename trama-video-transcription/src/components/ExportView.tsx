import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Check, Download, ExternalLink, Folder, Loader2, X } from 'lucide-react';
import { type TranscriptDocument } from '../types/transcript';
import { formatTimestamp } from '../utils/transcript';
import {
  buildAnnotatedJeffersonEntries,
  buildFormattedDocxFilename,
  formatDocumentTitle,
  parseJeffersonSpans,
  type DocumentExportOptions,
} from '../utils/documentExport';
import { buildAnnotatedJeffersonDocxBlob } from '../utils/docxExport';
import { JEFFERSON_SYMBOLS } from '../utils/jefferson';
import type { UseGoogleDriveResult } from '../hooks/useGoogleDrive';
import type { DriveSavedDoc } from '../services/googleDrive';
import { GoogleDriveIcon } from './GoogleDriveIcon';

interface ExportViewProps {
  doc: TranscriptDocument;
  pauseThresholdMs: number;
  googleDrive: UseGoogleDriveResult;
}

function renderFormattedJefferson(input: string): ReactNode[] {
  return parseJeffersonSpans(input).map((span, idx) => {
    const classes: string[] = [];
    if (span.underline) {
      classes.push('underline decoration-[#14171A] decoration-[1.25px] underline-offset-[2px]');
    }
    if (span.overlap) {
      classes.push('bg-[#FEF3C7] text-[#92400E]');
    }
    if (span.comment) {
      classes.push('italic text-[#4A515A]');
    } else if (span.quiet) {
      classes.push('text-[#5A6577]');
    } else if (span.pitch) {
      classes.push('font-semibold text-[#0F5C6E]');
    } else if (span.latch) {
      classes.push('font-semibold text-[#14171A]');
    } else if (!span.overlap) {
      classes.push('text-[#14171A]');
    }

    return (
      <span key={idx} className={classes.join(' ')}>
        {span.text}
      </span>
    );
  });
}

function triggerDownloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function ExportView({ doc, pauseThresholdMs, googleDrive }: ExportViewProps) {
  const defaultTitle = useMemo(() => formatDocumentTitle(doc), [doc]);
  const [docTitle, setDocTitle] = useState(defaultTitle);
  const [docOptions, setDocOptions] = useState<DocumentExportOptions>({
    includeVideoContext: true,
    includeAnnotations: true,
    includeTimestamps: true,
    includeLineNumbers: true,
    includeSymbolLegend: true,
  });
  const [isGeneratingDocx, setIsGeneratingDocx] = useState(false);
  const [isSavingToDrive, setIsSavingToDrive] = useState(false);
  const [savedDoc, setSavedDoc] = useState<DriveSavedDoc | null>(null);
  const [savedFolderLabel, setSavedFolderLabel] = useState<string>('My Drive');
  const [exportError, setExportError] = useState<string | null>(null);

  useEffect(() => {
    setDocTitle(defaultTitle);
    setSavedDoc(null);
    setExportError(null);
  }, [defaultTitle]);

  const annotatedEntries = useMemo(
    () => buildAnnotatedJeffersonEntries(doc, pauseThresholdMs),
    [doc, pauseThresholdMs]
  );

  const docxFilename = useMemo(
    () => buildFormattedDocxFilename(doc.metadata.source_filename),
    [doc.metadata.source_filename]
  );

  const lineWidth = Math.max(2, String(annotatedEntries.length).length);
  const isBusy =
    isGeneratingDocx ||
    isSavingToDrive ||
    googleDrive.isSigningInDrive ||
    googleDrive.isPickingFolder;

  async function handleDownloadWord() {
    setExportError(null);
    setIsGeneratingDocx(true);
    try {
      const blob = await buildAnnotatedJeffersonDocxBlob(
        doc,
        pauseThresholdMs,
        docOptions
      );
      triggerDownloadBlob(blob, docxFilename);
    } catch (err) {
      setExportError(
        err instanceof Error
          ? err.message
          : 'Could not generate the Word (.docx) document.'
      );
    } finally {
      setIsGeneratingDocx(false);
    }
  }

  async function handleChooseFolder() {
    setExportError(null);
    try {
      await googleDrive.chooseSaveFolder();
    } catch (err) {
      setExportError(
        err instanceof Error
          ? err.message
          : 'Could not open the Google Drive folder picker.'
      );
    }
  }

  async function handleSaveToGoogleDrive() {
    setExportError(null);
    setSavedDoc(null);
    setIsSavingToDrive(true);
    const targetFolderLabel = googleDrive.selectedFolder?.name || 'My Drive';
    try {
      const blob = await buildAnnotatedJeffersonDocxBlob(
        doc,
        pauseThresholdMs,
        docOptions
      );
      const created = await googleDrive.saveDocToDrive(
        blob,
        docTitle.trim() || defaultTitle,
        googleDrive.selectedFolder?.id
      );
      setSavedFolderLabel(targetFolderLabel);
      setSavedDoc(created);
    } catch (err) {
      setExportError(
        err instanceof Error
          ? err.message
          : 'Could not save the transcript to Google Drive.'
      );
    } finally {
      setIsSavingToDrive(false);
    }
  }

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        {/* Left: Export configuration */}
        <aside className="rounded-lg border border-[#E2E4E7] bg-white p-6 lg:col-span-4">
          <h1 className="text-lg font-bold tracking-tight text-[#14171A]">
            Export transcript
          </h1>
          <p className="mt-1.5 text-xs leading-relaxed text-[#4A515A]">
            Save directly to your Google Drive (stored as an editable Google Doc) or download a formatted Word document (.docx) preserving all Jefferson conventions and inline multimodal notes.
          </p>

          {/* Document title */}
          <div className="mt-5">
            <label
              htmlFor="export-doc-title"
              className="block text-xs font-semibold text-[#14171A]"
            >
              Document title
            </label>
            <input
              id="export-doc-title"
              type="text"
              value={docTitle}
              onChange={(e) => setDocTitle(e.target.value)}
              placeholder={defaultTitle}
              className="mt-1.5 w-full rounded-md border border-[#E2E4E7] bg-[#FAFAFA] px-3 py-2 text-xs text-[#14171A] placeholder:text-[#8A929E] focus:border-[#0F5C6E] focus:bg-white focus:outline-none"
            />
          </div>

          {/* Destination Google Drive folder */}
          <div className="mt-4">
            <span className="block text-xs font-semibold text-[#14171A]">
              Destination folder
            </span>
            <div className="mt-1.5 flex items-center justify-between gap-2 rounded-md border border-[#E2E4E7] bg-[#FAFAFA] px-3 py-2">
              <div className="flex min-w-0 items-center gap-2">
                <Folder className="h-3.5 w-3.5 shrink-0 text-[#0F5C6E]" aria-hidden="true" />
                <span
                  className="truncate text-xs text-[#14171A]"
                  title={googleDrive.selectedFolder?.name || 'My Drive (root)'}
                >
                  {googleDrive.selectedFolder?.name || 'My Drive (root)'}
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {googleDrive.selectedFolder && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={googleDrive.clearSaveFolder}
                    aria-label="Reset to My Drive root"
                    title="Reset to My Drive (root)"
                    className="rounded p-1 text-[#6C7480] hover:bg-[#EFEFED] hover:text-[#14171A] disabled:opacity-60 transition-colors"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void handleChooseFolder()}
                  className="inline-flex items-center gap-1 whitespace-nowrap rounded px-2 py-1 text-[11px] font-semibold text-[#0F5C6E] hover:bg-[#E9F2F4] disabled:opacity-60 transition-colors"
                >
                  {googleDrive.isPickingFolder && (
                    <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                  )}
                  <span>{googleDrive.selectedFolder ? 'Change' : 'Choose folder'}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Formatting options */}
          <div className="mt-5 space-y-4 border-t border-[#E2E4E7] pt-5">
            {(
              [
                {
                  key: 'includeAnnotations',
                  label: 'Include multimodal comments',
                  desc: 'Integrates tone, visual, vocal, emphasis, and action notes inline as italic ((...)) descriptions.',
                },
                {
                  key: 'includeVideoContext',
                  label: 'Include video context',
                  desc: 'Adds the opening 00:00.000 scene line plus topics, board/screen text, and timestamped actions.',
                },
                {
                  key: 'includeTimestamps',
                  label: 'Include millisecond ranges',
                  desc: 'Shows exact MM:SS.mmm-MM:SS.mmm time ranges on every utterance and pause line.',
                },
                {
                  key: 'includeLineNumbers',
                  label: 'Include line numbers',
                  desc: 'Numbers every utterance and timed pause for referencing.',
                },
                {
                  key: 'includeSymbolLegend',
                  label: 'Include full symbol legend',
                  desc: `Appends all ${JEFFERSON_SYMBOLS.length} Jefferson conventions at the end of the document.`,
                },
              ] as const
            ).map((item) => (
              <label key={item.key} className="flex cursor-pointer items-start gap-3">
                <input
                  type="checkbox"
                  checked={docOptions[item.key]}
                  onChange={(e) =>
                    setDocOptions({ ...docOptions, [item.key]: e.target.checked })
                  }
                  className="mt-0.5 h-4 w-4 rounded border-[#C8CDD5] accent-[#0F5C6E]"
                />
                <span>
                  <span className="block text-sm font-medium text-[#14171A]">
                    {item.label}
                  </span>
                  <span className="mt-0.5 block text-xs text-[#6C7480]">
                    {item.desc}
                  </span>
                </span>
              </label>
            ))}
          </div>

          {exportError && (
            <p
              role="alert"
              className="mt-4 rounded-md border border-[#F3C5C5] bg-[#FDF2F2] px-3 py-2 text-xs text-[#991B1B]"
            >
              {exportError}
            </p>
          )}

          {savedDoc && (
            <div
              role="status"
              className="mt-4 rounded-md border border-[#B7E1CD] bg-[#F2FBF6] p-3 text-xs text-[#065F46]"
            >
              <div className="flex items-start gap-2">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#047857]" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">Saved to Google Drive</p>
                  <p className="mt-0.5 truncate text-[#065F46]/90">{savedDoc.name}</p>
                  <p className="mt-0.5 text-[11px] text-[#065F46]/80">
                    Folder: {savedFolderLabel}
                  </p>
                  <a
                    href={savedDoc.webViewLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-2 inline-flex items-center gap-1 font-semibold text-[#0F5C6E] hover:underline"
                  >
                    <span>Open in Google Drive</span>
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                </div>
              </div>
            </div>
          )}

          <div className="mt-6 space-y-2.5 border-t border-[#E2E4E7] pt-5">
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void handleSaveToGoogleDrive()}
              className="w-full inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md bg-[#0F5C6E] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#0B4755] disabled:opacity-60 transition-colors"
            >
              {isSavingToDrive || googleDrive.isSigningInDrive ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <GoogleDriveIcon className="h-4 w-4" />
              )}
              <span>
                {googleDrive.isSigningInDrive
                  ? 'Connecting Google Drive…'
                  : isSavingToDrive
                    ? 'Saving to Google Drive…'
                    : 'Save to Google Drive'}
              </span>
            </button>

            <p className="text-center text-[11px] text-[#6C7480]">
              Saves as an editable Google Doc inside your chosen Drive folder.
            </p>

            <button
              type="button"
              disabled={isBusy}
              onClick={() => void handleDownloadWord()}
              className="w-full inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md border border-[#E2E4E7] bg-white px-4 py-2.5 text-sm font-medium text-[#14171A] hover:bg-[#F6F6F4] disabled:opacity-60 transition-colors"
            >
              {isGeneratingDocx ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Download className="h-4 w-4 text-[#4A515A]" aria-hidden="true" />
              )}
              <span>
                {isGeneratingDocx ? 'Building Word…' : 'Download Word (.docx)'}
              </span>
            </button>

            {googleDrive.isDriveConnected && googleDrive.driveUser?.email && (
              <p className="pt-1 text-center text-[11px] text-[#6C7480]">
                Connected to Drive as {googleDrive.driveUser.email}
              </p>
            )}
          </div>
        </aside>

        {/* Right: Formatted Word / Google Doc live preview */}
        <section className="overflow-hidden rounded-lg border border-[#E2E4E7] bg-white lg:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E4E7] bg-[#FAFAFA] px-5 py-3 text-xs text-[#6C7480]">
            <span className="font-mono truncate text-[#14171A]">
              {docTitle.trim() || defaultTitle}
            </span>
            <span className="font-mono tabular-nums">
              Google Doc / Word preview
            </span>
          </div>

          <div
            tabIndex={0}
            aria-label="Formatted Google Doc and Word preview"
            className="max-h-[72vh] overflow-auto p-6 sm:p-8 space-y-4"
          >
            {/* Clean academic multimodal PDF-style header */}
            <div className="space-y-1.5">
              <h2 className="text-lg font-bold tracking-tight text-[#14171A]">
                {docTitle.trim() || defaultTitle}
              </h2>
              {docOptions.includeVideoContext && doc.video_context?.setting ? (
                <p className="font-mono text-[11.5px] leading-[1.5] text-[#14171A]">
                  <span className="font-semibold">00:00.000</span>{' '}
                  <span className="italic text-[#334155]">
                    (({doc.video_context.setting}))
                  </span>
                </p>
              ) : (
                <p className="text-xs text-[#6C7480]">
                  {doc.metadata.language.toUpperCase()} · Pause threshold {pauseThresholdMs} ms ·{' '}
                  Speakers: {doc.speakers.map((s) => s.label).join(', ')}
                </p>
              )}
            </div>

            {/* Integrated Multimodal Jefferson Transcript rows (Courier New) */}
            <div className="overflow-x-auto">
              <div className="min-w-[600px] divide-y divide-[#F3F4F6] font-mono text-[11px] leading-[1.55]">
                {annotatedEntries.map(
                  ({ line, timeRangeLabel, speechText, inlineComment }) => {
                    const isPause = line.type === 'pause';
                    return (
                      <div key={line.id} className="flex items-start gap-2.5 py-1">
                        {docOptions.includeLineNumbers && (
                          <span className="w-5 shrink-0 text-right tabular-nums text-[#6C7480]">
                            {String(line.line_number).padStart(lineWidth, '0')}
                          </span>
                        )}
                        {docOptions.includeTimestamps && (
                          <span className="w-[128px] shrink-0 whitespace-nowrap tabular-nums text-[#4A515A]">
                            {timeRangeLabel}
                          </span>
                        )}
                        <span className="w-[106px] shrink-0 truncate font-semibold text-[#14171A]">
                          {isPause ? '' : `${line.speaker_label}:`}
                        </span>
                        <p className="min-w-0 flex-1 break-words text-[#14171A]">
                          {isPause ? (
                            <span className="pl-6">{speechText}</span>
                          ) : (
                            renderFormattedJefferson(speechText)
                          )}
                          {docOptions.includeAnnotations && inlineComment && (
                            <span className="ml-2 italic text-[#4A515A]">
                              {inlineComment}
                            </span>
                          )}
                        </p>
                      </div>
                    );
                  }
                )}
              </div>
            </div>

            {/* Optional Video context details below transcript */}
            {docOptions.includeVideoContext &&
              doc.video_context &&
              (doc.video_context.topics.length > 0 ||
                doc.video_context.on_screen_text.length > 0 ||
                doc.video_context.key_actions.length > 0) && (
                <div className="space-y-2 border-t border-[#E2E4E7] pt-4">
                  <h3 className="text-sm font-bold text-[#14171A]">Video context</h3>
                  {doc.video_context.topics.length > 0 && (
                    <div className="text-xs text-[#4A515A]">
                      <p className="font-semibold text-[#14171A]">Topics covered</p>
                      <ul className="mt-1 list-disc pl-5 space-y-0.5">
                        {doc.video_context.topics.map((t, idx) => (
                          <li key={idx}>{t}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {doc.video_context.on_screen_text.length > 0 && (
                    <div className="text-xs text-[#4A515A]">
                      <p className="font-semibold text-[#14171A]">On-screen & board text</p>
                      <ul className="mt-1 space-y-0.5 font-mono text-[11px] text-[#14171A]">
                        {doc.video_context.on_screen_text.map((entry, idx) => (
                          <li key={idx}>{entry}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {doc.video_context.key_actions.length > 0 && (
                    <div className="text-xs text-[#4A515A]">
                      <p className="font-semibold text-[#14171A]">Key visual actions</p>
                      <ul className="mt-1 space-y-0.5">
                        {doc.video_context.key_actions.map((ev) => (
                          <li key={ev.id}>
                            <span className="font-mono text-[11px] font-semibold text-[#0F5C6E]">
                              {formatTimestamp(ev.at_seconds, true)}
                            </span>{' '}
                            {ev.description}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}

            {docOptions.includeSymbolLegend && (
              <div className="border-t border-[#E2E4E7] pt-4">
                <h3 className="text-xs font-bold text-[#14171A]">
                  Jefferson symbol legend ({JEFFERSON_SYMBOLS.length} conventions)
                </h3>
                <dl className="mt-2 grid grid-cols-1 gap-x-6 gap-y-1 text-[11px] sm:grid-cols-2">
                  {JEFFERSON_SYMBOLS.map((sym) => (
                    <div key={sym.symbol} className="flex gap-2">
                      <dt className="w-20 shrink-0 font-mono font-semibold text-[#0F5C6E]">
                        {sym.symbol}
                      </dt>
                      <dd className="text-[#4A515A]">{sym.name}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
