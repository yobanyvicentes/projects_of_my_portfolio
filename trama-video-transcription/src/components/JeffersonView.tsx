import { useMemo, useState, type ReactNode } from 'react';
import {
  Check,
  Download,
  ExternalLink,
  Folder,
  Loader2,
  Pencil,
  Search,
} from 'lucide-react';
import type { TranscriptDocument } from '../types/transcript';
import {
  JEFFERSON_CATEGORIES,
  JEFFERSON_REFERENCE_URL,
  JEFFERSON_SYMBOLS,
} from '../utils/jefferson';
import {
  buildAnnotatedJeffersonEntries,
  buildFormattedDocxFilename,
  formatDocumentTitle,
  parseJeffersonSpans,
} from '../utils/documentExport';
import { buildAnnotatedJeffersonDocxBlob } from '../utils/docxExport';
import type { UseGoogleDriveResult } from '../hooks/useGoogleDrive';
import type { DriveSavedDoc } from '../services/googleDrive';
import { GoogleDriveIcon } from './GoogleDriveIcon';

interface JeffersonViewProps {
  doc: TranscriptDocument;
  pauseThresholdMs: number;
  currentTime: number;
  googleDrive: UseGoogleDriveResult;
  onChangePauseThreshold: (ms: number) => void;
  onUpdateJeffersonText: (segmentId: string, jeffersonText: string) => void;
  onSeekAndOpenTranscript: (seconds: number) => void;
}

function renderJeffersonTokens(input: string): ReactNode[] {
  return parseJeffersonSpans(input).map((span, idx) => {
    const classes: string[] = [];
    if (span.underline) {
      classes.push(
        'underline decoration-[#0F5C6E] decoration-[1.5px] underline-offset-[3px] font-medium'
      );
    }
    if (span.overlap) {
      classes.push('rounded-[2px] bg-[#FEF3C7] text-[#92400E]');
    }
    if (span.comment) {
      classes.push('italic text-[#6C7480]');
    } else if (span.quiet) {
      classes.push('text-[#64748B]');
    } else if (span.pitch || span.latch) {
      classes.push('font-semibold text-[#0F5C6E]');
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

export function JeffersonView({
  doc,
  pauseThresholdMs,
  currentTime,
  googleDrive,
  onChangePauseThreshold,
  onUpdateJeffersonText,
  onSeekAndOpenTranscript,
}: JeffersonViewProps) {
  const [showStandard, setShowStandard] = useState(false);
  const [showGuide, setShowGuide] = useState(true);
  const [symbolQuery, setSymbolQuery] = useState('');
  const [isGeneratingDocx, setIsGeneratingDocx] = useState(false);
  const [isSavingToDrive, setIsSavingToDrive] = useState(false);
  const [savedDoc, setSavedDoc] = useState<DriveSavedDoc | null>(null);
  const [savedFolderLabel, setSavedFolderLabel] = useState<string>('My Drive');
  const [driveSaveError, setDriveSaveError] = useState<string | null>(null);
  const [editingSegId, setEditingSegId] = useState<string | null>(null);
  const [editingValue, setEditingValue] = useState('');

  const entries = useMemo(
    () => buildAnnotatedJeffersonEntries(doc, pauseThresholdMs),
    [doc, pauseThresholdMs]
  );

  const lines = useMemo(() => entries.map((e) => e.line), [entries]);

  const segmentMap = useMemo(
    () => new Map(doc.segments.map((s) => [s.id, s])),
    [doc.segments]
  );

  const speakerMap = useMemo(
    () => new Map(doc.speakers.map((s) => [s.id, s])),
    [doc.speakers]
  );

  const filteredSymbols = useMemo(() => {
    const q = symbolQuery.trim().toLowerCase();
    if (!q) return JEFFERSON_SYMBOLS;
    return JEFFERSON_SYMBOLS.filter(
      (s) =>
        s.symbol.toLowerCase().includes(q) ||
        s.name.toLowerCase().includes(q) ||
        s.meaning.toLowerCase().includes(q) ||
        s.category.toLowerCase().includes(q)
    );
  }, [symbolQuery]);

  async function handleChooseFolder() {
    setDriveSaveError(null);
    try {
      await googleDrive.chooseSaveFolder();
    } catch (err) {
      setDriveSaveError(
        err instanceof Error
          ? err.message
          : 'Could not open the Google Drive folder picker.'
      );
    }
  }

  async function handleSaveToGoogleDrive() {
    setDriveSaveError(null);
    setSavedDoc(null);
    setIsSavingToDrive(true);
    const targetFolderLabel = googleDrive.selectedFolder?.name || 'My Drive';
    try {
      const blob = await buildAnnotatedJeffersonDocxBlob(doc, pauseThresholdMs, {
        includeVideoContext: true,
        includeAnnotations: true,
        includeTimestamps: true,
        includeLineNumbers: true,
        includeSymbolLegend: true,
      });
      const created = await googleDrive.saveDocToDrive(
        blob,
        formatDocumentTitle(doc),
        googleDrive.selectedFolder?.id
      );
      setSavedFolderLabel(targetFolderLabel);
      setSavedDoc(created);
    } catch (err) {
      setDriveSaveError(
        err instanceof Error
          ? err.message
          : 'Could not save to Google Drive.'
      );
    } finally {
      setIsSavingToDrive(false);
    }
  }

  async function handleDownloadDocx() {
    setDriveSaveError(null);
    setIsGeneratingDocx(true);
    try {
      const docxName = buildFormattedDocxFilename(doc.metadata.source_filename);
      const blob = await buildAnnotatedJeffersonDocxBlob(doc, pauseThresholdMs, {
        includeVideoContext: true,
        includeAnnotations: true,
        includeTimestamps: true,
        includeLineNumbers: true,
        includeSymbolLegend: true,
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = docxName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } finally {
      setIsGeneratingDocx(false);
    }
  }

  function startEdit(segmentId: string, currentLineText: string) {
    setEditingSegId(segmentId);
    setEditingValue(currentLineText);
  }

  function commitEdit(segmentId: string) {
    const trimmed = editingValue.trim();
    if (trimmed) {
      onUpdateJeffersonText(segmentId, trimmed);
    }
    setEditingSegId(null);
    setEditingValue('');
  }

  const pauseCount = lines.filter((l) => l.type === 'pause').length;
  const overlapLineCount = lines.filter((l) => l.has_overlap).length;

  return (
    <div className="mx-auto max-w-[1440px] space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      {/* Header & Actions */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#14171A]">
            Jefferson transcript
          </h1>
          <p className="mt-1 text-sm text-[#4A515A]">
            Conversation analysis notation featuring timed pauses, overlap brackets, intonation contours, tempo, and non-verbal markers.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={
              isGeneratingDocx ||
              isSavingToDrive ||
              googleDrive.isSigningInDrive ||
              googleDrive.isPickingFolder
            }
            onClick={() => void handleDownloadDocx()}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-[#E2E4E7] bg-white px-3.5 py-2 text-xs font-medium text-[#14171A] hover:bg-[#F6F6F4] disabled:opacity-60 transition-colors"
          >
            {isGeneratingDocx ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#4A515A]" aria-hidden="true" />
            ) : (
              <Download className="h-3.5 w-3.5 text-[#4A515A]" aria-hidden="true" />
            )}
            <span>Download .docx</span>
          </button>
          <button
            type="button"
            disabled={
              isGeneratingDocx ||
              isSavingToDrive ||
              googleDrive.isSigningInDrive ||
              googleDrive.isPickingFolder
            }
            onClick={() => void handleChooseFolder()}
            title={
              googleDrive.selectedFolder
                ? `Destination folder: ${googleDrive.selectedFolder.name}`
                : 'Choose destination folder in Google Drive (defaults to My Drive)'
            }
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-[#E2E4E7] bg-white px-3 py-2 text-xs font-medium text-[#14171A] hover:bg-[#F6F6F4] disabled:opacity-60 transition-colors"
          >
            {googleDrive.isPickingFolder ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0F5C6E]" aria-hidden="true" />
            ) : (
              <Folder className="h-3.5 w-3.5 text-[#0F5C6E]" aria-hidden="true" />
            )}
            <span className="max-w-[140px] truncate">
              {googleDrive.selectedFolder ? googleDrive.selectedFolder.name : 'Choose folder'}
            </span>
          </button>
          <button
            type="button"
            disabled={
              isGeneratingDocx ||
              isSavingToDrive ||
              googleDrive.isSigningInDrive ||
              googleDrive.isPickingFolder
            }
            onClick={() => void handleSaveToGoogleDrive()}
            title="Saves to Google Drive as an editable Google Doc"
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md bg-[#0F5C6E] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0B4755] disabled:opacity-60 transition-colors"
          >
            {isSavingToDrive || googleDrive.isSigningInDrive ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <GoogleDriveIcon className="h-3.5 w-3.5" />
            )}
            <span>
              {googleDrive.isSigningInDrive
                ? 'Connecting Drive…'
                : isSavingToDrive
                  ? 'Saving…'
                  : 'Save to Google Drive'}
            </span>
          </button>
        </div>
      </div>

      {driveSaveError && (
        <p
          role="alert"
          className="rounded-md border border-[#F3C5C5] bg-[#FDF2F2] px-3.5 py-2.5 text-xs text-[#991B1B]"
        >
          {driveSaveError}
        </p>
      )}

      {savedDoc && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#B7E1CD] bg-[#F2FBF6] px-3.5 py-2.5 text-xs text-[#065F46]"
        >
          <span className="inline-flex items-center gap-2">
            <Check className="h-4 w-4 text-[#047857]" aria-hidden="true" />
            <span>
              Saved <span className="font-semibold">{savedDoc.name}</span> to{' '}
              <span className="font-semibold">{savedFolderLabel}</span> in Google Drive.
            </span>
          </span>
          <a
            href={savedDoc.webViewLink}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-semibold text-[#0F5C6E] hover:underline"
          >
            <span>Open in Google Drive</span>
            <ExternalLink className="h-3 w-3" aria-hidden="true" />
          </a>
        </div>
      )}

      {/* Toolbar */}
      <div className="flex flex-col gap-3 border-b border-[#E2E4E7] pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-[#4A515A]">
          <label className="inline-flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={showStandard}
              onChange={(e) => setShowStandard(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-[#C8CDD5] accent-[#0F5C6E]"
            />
            <span>Show literal text below</span>
          </label>
          <label className="inline-flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={showGuide}
              onChange={(e) => setShowGuide(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-[#C8CDD5] accent-[#0F5C6E]"
            />
            <span>Show symbol guide</span>
          </label>
          <span className="font-mono tabular-nums text-[#6C7480]">
            {lines.length} lines · {pauseCount} pauses · {overlapLineCount} with overlap
          </span>
        </div>

        <div className="flex items-center gap-3">
          <label
            htmlFor="jefferson-pause-slider"
            className="whitespace-nowrap text-xs font-medium text-[#4A515A]"
          >
            Pause threshold
          </label>
          <input
            id="jefferson-pause-slider"
            type="range"
            min={200}
            max={3000}
            step={50}
            value={pauseThresholdMs}
            onChange={(e) => onChangePauseThreshold(Number(e.target.value))}
            className="w-28 accent-[#0F5C6E]"
          />
          <span className="w-14 text-right font-mono text-xs font-medium tabular-nums text-[#0F5C6E]">
            {pauseThresholdMs} ms
          </span>
        </div>
      </div>

      {/* Main Content Split */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        {/* Transcript Sheet */}
        <section
          aria-label="Jefferson transcript sheet"
          className={`overflow-hidden rounded-lg border border-[#E2E4E7] bg-white ${
            showGuide ? 'lg:col-span-8' : 'lg:col-span-12'
          }`}
        >
          <div className="flex items-center justify-between gap-3 border-b border-[#E2E4E7] bg-[#FAFAFA] px-4 py-2.5 text-xs text-[#6C7480] sm:px-6">
            <span className="font-mono truncate">{doc.metadata.source_filename}</span>
            <span className="whitespace-nowrap font-medium text-[#4A515A]">
              Jefferson notation
            </span>
          </div>

          <div className="divide-y divide-[#F0F1F3] font-mono text-[12.5px] leading-[1.65]">
            {doc.video_context?.setting && (
              <div className="flex items-start gap-3 bg-[#FAFAFA] px-4 py-2 text-[12px] text-[#4A515A] sm:px-6">
                <span className="w-7 shrink-0 text-right text-[11px] tabular-nums text-[#94A3B8]">
                  00
                </span>
                <p className="min-w-0 flex-1 break-words">
                  <span className="font-semibold text-[#14171A]">00:00.000</span>{' '}
                  <span className="italic">(({doc.video_context.setting}))</span>
                </p>
              </div>
            )}

            {entries.map(({ line, timeRangeLabel, speechText, inlineComment }) => {
              const isCurrent =
                currentTime >= line.start && currentTime <= line.end;

              if (line.type === 'pause') {
                return (
                  <div
                    key={line.id}
                    className={`flex items-baseline gap-3 px-4 py-1.5 sm:gap-4 sm:px-6 ${
                      isCurrent ? 'bg-[#E9F2F4]/60' : 'bg-[#FAFAFA]/70'
                    }`}
                  >
                    <span className="w-7 shrink-0 text-right text-[11px] tabular-nums text-[#94A3B8]">
                      {String(line.line_number).padStart(2, '0')}
                    </span>
                    <span className="hidden w-36 shrink-0 text-[10.5px] tabular-nums text-[#6C7480] sm:inline">
                      {timeRangeLabel}
                    </span>
                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => onSeekAndOpenTranscript(line.start)}
                        className="text-xs font-medium tabular-nums text-[#4A515A] hover:text-[#0F5C6E] hover:underline"
                      >
                        {speechText}
                      </button>
                      {inlineComment && (
                        <span className="ml-2 text-[11.5px] italic text-[#6C7480]">
                          {inlineComment}
                        </span>
                      )}
                    </div>
                  </div>
                );
              }

              const speaker = line.speaker_id
                ? speakerMap.get(line.speaker_id)
                : undefined;
              const seg = line.segment_id
                ? segmentMap.get(line.segment_id)
                : undefined;
              const isEditing = editingSegId === line.segment_id;

              return (
                <div
                  key={line.id}
                  className={`group px-4 py-3 transition-colors sm:px-6 ${
                    isCurrent ? 'bg-[#E9F2F4]/60' : 'hover:bg-[#FAFAFA]'
                  }`}
                >
                  <div className="flex items-start gap-3 sm:gap-4">
                    <span className="w-7 shrink-0 pt-0.5 text-right text-[11px] tabular-nums text-[#94A3B8]">
                      {String(line.line_number).padStart(2, '0')}
                    </span>

                    <div className="min-w-0 flex-1 flex flex-col gap-1 sm:flex-row sm:items-start sm:gap-4">
                      <div className="flex shrink-0 items-center justify-between gap-2 sm:w-36 sm:flex-col sm:items-start sm:gap-0.5">
                        <span
                          className="truncate font-sans text-xs font-semibold text-[#14171A]"
                          style={{ color: speaker?.color ?? '#14171A' }}
                        >
                          {line.speaker_label}:
                        </span>
                        <button
                          type="button"
                          onClick={() => onSeekAndOpenTranscript(line.start)}
                          className="text-[10.5px] tabular-nums text-[#6C7480] hover:text-[#0F5C6E] hover:underline"
                        >
                          {timeRangeLabel}
                        </button>
                      </div>

                      <div className="min-w-0 flex-1">
                        {isEditing && line.segment_id ? (
                          <div className="space-y-2 font-sans">
                            <textarea
                              autoFocus
                              rows={3}
                              aria-label="Edit Jefferson line"
                              value={editingValue}
                              onChange={(e) => setEditingValue(e.target.value)}
                              className="w-full rounded-md border border-[#0F5C6E] bg-white p-2.5 font-mono text-[12.5px] leading-relaxed text-[#14171A]"
                            />
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => commitEdit(line.segment_id!)}
                                className="inline-flex items-center gap-1 rounded bg-[#0F5C6E] px-3 py-1 text-xs font-medium text-white hover:bg-[#0B4755]"
                              >
                                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingSegId(null)}
                                className="rounded border border-[#E2E4E7] bg-white px-3 py-1 text-xs font-medium text-[#4A515A] hover:bg-[#F6F6F4]"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          <p className="break-words text-[#14171A]">
                            {renderJeffersonTokens(speechText)}
                            {inlineComment && (
                              <span className="ml-2 italic text-[#6C7480]">
                                {inlineComment}
                              </span>
                            )}
                          </p>
                        )}

                        {showStandard && seg && !isEditing && (
                          <p className="mt-1.5 font-sans text-xs leading-relaxed text-[#6C7480]">
                            Literal: {seg.text}
                          </p>
                        )}
                      </div>
                    </div>

                    {line.segment_id && !isEditing && (
                      <button
                        type="button"
                        aria-label={`Edit Jefferson notation for line ${line.line_number}`}
                        onClick={() => startEdit(line.segment_id!, line.text)}
                        className="shrink-0 rounded p-1.5 text-[#6C7480] opacity-100 hover:bg-[#EFEFED] hover:text-[#14171A] sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100 transition-opacity"
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Reference Guide */}
        {showGuide && (
          <aside
            aria-label="Jefferson symbol guide"
            className="rounded-lg border border-[#E2E4E7] bg-white p-5 lg:col-span-4 lg:sticky lg:top-20"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-[#14171A]">
                  Jefferson symbol guide
                </h2>
                <p className="mt-0.5 text-xs text-[#6C7480]">
                  Quick reference for the conventions shown.
                </p>
              </div>
              <a
                href={JEFFERSON_REFERENCE_URL}
                target="_blank"
                rel="noreferrer"
                className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-[#0F5C6E] hover:underline"
              >
                <span>Guide</span>
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
            </div>

            <div className="relative mt-4">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6C7480]"
                aria-hidden="true"
              />
              <input
                type="search"
                aria-label="Search Jefferson symbol"
                placeholder="Filter symbol or effect..."
                value={symbolQuery}
                onChange={(e) => setSymbolQuery(e.target.value)}
                className="w-full rounded-md border border-[#E2E4E7] bg-[#FAFAFA] py-1.5 pl-8 pr-3 text-xs text-[#14171A] placeholder:text-[#8A929E] focus:bg-white"
              />
            </div>

            <div className="mt-4 max-h-[60vh] space-y-5 overflow-y-auto pr-1">
              {JEFFERSON_CATEGORIES.map((category) => {
                const items = filteredSymbols.filter((s) => s.category === category);
                if (items.length === 0) return null;
                return (
                  <div key={category}>
                    <h3 className="border-b border-[#E2E4E7] pb-1 text-[11px] font-semibold text-[#4A515A]">
                      {category}
                    </h3>
                    <dl className="divide-y divide-[#F0F1F3]">
                      {items.map((item) => (
                        <div key={item.symbol} className="py-2 text-xs">
                          <div className="flex items-baseline justify-between gap-2">
                            <dt className="font-mono font-semibold text-[#0F5C6E]">
                              {item.symbol}
                            </dt>
                            <span className="font-medium text-[#14171A] text-right">
                              {item.name}
                            </span>
                          </div>
                          <dd className="mt-0.5 text-[11px] leading-relaxed text-[#4A515A]">
                            {item.meaning}
                          </dd>
                          <dd className="mt-0.5 font-mono text-[11px] text-[#6C7480]">
                            e.g. {item.example}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                );
              })}

              {filteredSymbols.length === 0 && (
                <p className="py-6 text-center text-xs text-[#6C7480]">
                  No symbols match that search.
                </p>
              )}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}
