import type { TranscriptDocument } from '../types/transcript';
import { buildAnnotatedJeffersonTxt, buildFormattedDocxFilename, buildFormattedTxtFilename } from '../utils/documentExport';
import { buildAnnotatedJeffersonDocxBlob } from '../utils/docxExport';
import { detectPauses, detectOverlaps, mergeOverlaps, validateMediaFile, buildDownloadFilename } from '../utils/transcript';
import { AnalysisOutputError, AnalysisTransportError, readTranscriptionResponse } from '../utils/transcriptionResponse';
import { acknowledgeRecovery, createRecoveryToken, readRecoveryToken, recoverResponse } from '../utils/recovery';
import { readBackgroundJob, saveBackgroundJob, pollBackgroundJob, deleteBackgroundJob } from '../utils/geminiBackground';
import { AppBridge } from './bridge';
import { createTranscriptionForm } from './transcriptionPreset';

const SITE = 'https://trama.example';
const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const key = byId<HTMLInputElement>('key');
const start = byId<HTMLButtonElement>('start');
const status = byId('status');
const result = byId('result');
const shareStatus = byId('share-status');
const cancel = byId<HTMLButtonElement>('cancel');
const bridge = new AppBridge();
let current: TranscriptDocument | null = null;
let wordBlob: Blob | null = null;
let wordUrl: string | null = null;
let wordDocument: TranscriptDocument | null = null;
type ChatGptFiles = { uploadFile?: (file: File, options: { library: boolean }) => Promise<{ fileId: string }> };
const hostFiles = () => (window as Window & { openai?: ChatGptFiles }).openai;
let controller: AbortController | null = null;
let rawOutput: string | null = null;
let recoveryToken = readRecoveryToken();
let backgroundJob = readBackgroundJob();
function updateSteps() {
  const hasFile = !!byId<HTMLInputElement>('file').files?.[0];
  const step = !result.hidden ? 2 : (hasFile || controller ? 1 : 0);
  ['step-source', 'step-settings', 'step-result'].forEach((id, index) => {
    const item = byId(id);
    item.classList.toggle('active', index === step);
    item.classList.toggle('done', index < step);
    if (index === step) item.setAttribute('aria-current', 'step');
    else item.removeAttribute('aria-current');
  });
}
function showResult(visible: boolean) {
  result.hidden = !visible;
  if (visible && current) void prepareWord(current);
  for (const card of byId('analysis').querySelectorAll<HTMLElement>('.card')) card.hidden = visible;
  updateSteps();
}
function updateSelected() {
  const file = byId<HTMLInputElement>('file').files?.[0];
  const selected = byId('selected');
  selected.hidden = !file;
  selected.textContent = file ? `Selected: ${file.name} · ${(file.size / 1048576).toFixed(1)} MB` : '';
  updateSteps();
}
function updateBackgroundControls() {
  byId('resume-background').hidden = !backgroundJob;
  byId('delete-background').hidden = !backgroundJob;
}
updateBackgroundControls();
if (backgroundJob) status.textContent = 'A previous Google interaction is pending. Enter its Gemini API key to retrieve or delete it.';
function updateRecoveryControls() {
  byId('recover-result').hidden = !recoveryToken;
  byId('discard-recovery').hidden = !recoveryToken;
}
updateRecoveryControls();
const options = { includeVideoContext: true, includeAnnotations: true, includeTimestamps: true, includeLineNumbers: true, includeSymbolLegend: false };

function clearKey() {
  key.value = '';
  key.type = 'password';
  byId('show').textContent = 'Show';
}
function busy(active: boolean) {
  for (const element of byId<HTMLFormElement>('analysis').querySelectorAll<HTMLInputElement | HTMLButtonElement>('input, button')) {
    element.disabled = active;
  }
  if (active) cancel.disabled = false;
  cancel.hidden = !active;
}
byId('file').addEventListener('change', () => {
  status.textContent = '';
  updateSelected();
});
byId('clear').addEventListener('click', clearKey);
byId('show').addEventListener('click', () => {
  key.type = key.type === 'password' ? 'text' : 'password';
  byId('show').textContent = key.type === 'password' ? 'Show' : 'Hide';
});
window.addEventListener('pagehide', () => { if (wordUrl) URL.revokeObjectURL(wordUrl); clearKey(); controller?.abort(); });
cancel.addEventListener('click', () => { controller?.abort(); clearKey(); });

function integrated(doc: TranscriptDocument) {
  return buildAnnotatedJeffersonTxt(doc, doc.metadata.pause_threshold_ms, options);
}
function shared(doc: TranscriptDocument) {
  return { transcript: doc, pauses: detectPauses(doc.segments, doc.metadata.pause_threshold_ms),
    overlaps: mergeOverlaps(detectOverlaps(doc.segments), doc.model_overlaps) };
}
byId<HTMLFormElement>('analysis').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (controller) return;
  if (backgroundJob) { status.textContent = 'Retrieve or delete the previous Google interaction first.'; return; }
  if (recoveryToken) { status.textContent = 'Check or discard the previous recovery before starting another analysis.'; return; }
  const file = byId<HTMLInputElement>('file').files?.[0];
  if (!file) { status.textContent = 'Choose a local audio or video file first.'; return; }
  const validation = validateMediaFile(file);
  if ('error' in validation) { status.textContent = validation.error; return; }
  const secret = key.value.trim();
  if (!/^[\x21-\x7E]{8,512}$/.test(secret)) { status.textContent = 'Enter a valid Gemini API key in the private field above.'; key.focus(); return; }
  current = null;
  if (wordUrl) URL.revokeObjectURL(wordUrl);
  wordUrl = null; wordBlob = null; wordDocument = null;
  byId('word').removeAttribute('href');
  byId('view-result').hidden = true; rawOutput = null; byId('raw-download').hidden = true; showResult(false); shareStatus.textContent = '';
  const body = createTranscriptionForm(file);
  recoveryToken = createRecoveryToken();
  updateRecoveryControls();
  controller = new AbortController();
  const timeout = window.setTimeout(() => controller?.abort(), 330000);
  busy(true); clearKey(); updateSteps();
  status.textContent = 'Uploading and analysing… Keep this panel open.';
  try {
    let output: Awaited<ReturnType<typeof readTranscriptionResponse>>;
    try {
      const response = await fetch(SITE+'/api/transcribe', {
        method: 'POST', body, headers: { 'X-Trama-Api-Key': secret, Accept: 'application/x-ndjson, application/json',
          ...(recoveryToken ? { 'X-Trama-Recovery-Token': recoveryToken } : {}) },
        signal: controller.signal, credentials: 'omit', cache: 'no-store', redirect: 'error',
      });
      output = await readTranscriptionResponse(response, () => {
        status.textContent = 'Analysing audio and visual content…';
      });
    } catch (error) {
      if (!recoveryToken || controller.signal.aborted ||
          !(error instanceof AnalysisTransportError || error instanceof TypeError)) throw error;
      status.textContent = 'Connection interrupted. Checking saved result without resubmitting.';
      output = await readTranscriptionResponse(await recoverResponse(recoveryToken, controller.signal, SITE+'/api/recover'));
    }
    if (recoveryToken) { void acknowledgeRecovery(recoveryToken, SITE+'/api/recover'); recoveryToken = null; updateRecoveryControls(); }
    current = output.transcript;
    byId('preview').textContent = integrated(current);
    showResult(true);
    status.textContent = 'Transcription complete.' + (output.warnings?.length ? ' '+output.warnings.join(' ').split(secret).join('[redacted]') : '');
  } catch (error) {
    if (recoveryToken && !controller.signal.aborted && !(error instanceof AnalysisTransportError) && !(error instanceof TypeError)) {
      void acknowledgeRecovery(recoveryToken, SITE+'/api/recover'); recoveryToken = null; updateRecoveryControls();
    }
    if (error instanceof AnalysisOutputError) { rawOutput = error.rawOutput; byId('raw-download').hidden = false; }
    status.textContent = controller.signal.aborted
      ? 'Stopped waiting. The provider may still have processed the request; check usage before retrying.'
      : (error instanceof Error ? error.message.split(secret).join('[redacted]') : 'Transcription failed. Check your provider usage before retrying.');
  } finally {
    window.clearTimeout(timeout); controller = null; clearKey(); busy(false); updateSteps(); updateRecoveryControls(); updateBackgroundControls();
  }
});
async function handleBackgroundAction(remove: boolean) {
  if (!backgroundJob || controller) return;
  const secret = key.value.trim();
  if (!/^[\x21-\x7E]{8,512}$/.test(secret)) {
    status.textContent = 'Enter the Gemini API key used for the previous interaction.'; return;
  }
  const job = backgroundJob;
  controller = new AbortController(); busy(true); clearKey();
  status.textContent = remove ? 'Deleting Google interaction…' : 'Checking Google interaction…';
  try {
    if (remove) {
      await deleteBackgroundJob(job, secret, SITE);
      status.textContent = 'Google interaction deleted.';
    } else {
      const output = await pollBackgroundJob(job, secret, controller.signal, SITE);
      current = output.transcript; byId('preview').textContent = integrated(current); showResult(true);
      status.textContent = 'Transcript recovered.';
      try { await deleteBackgroundJob(job, secret, SITE); }
      catch { status.textContent += ' Google deletion failed. Use Delete Google interaction to retry.'; return; }
    }
    backgroundJob = null; saveBackgroundJob(null);
  } catch (error) {
    status.textContent = error instanceof Error ? error.message.split(secret).join('[redacted]') : 'Could not access the interaction.';
  } finally { controller = null; clearKey(); busy(false); updateSteps(); updateBackgroundControls(); }
}
byId('resume-background').addEventListener('click', () => void handleBackgroundAction(false));
byId('delete-background').addEventListener('click', () => void handleBackgroundAction(true));
function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = filename;
  document.body.append(a); a.click(); a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30000);
}
byId('discard-recovery').addEventListener('click', () => {
  if (!recoveryToken || controller) return;
  void acknowledgeRecovery(recoveryToken, SITE+'/api/recover');
  recoveryToken = null; updateRecoveryControls(); status.textContent = 'Recovery discarded.';
});
byId('recover-result').addEventListener('click', async () => {
  if (!recoveryToken || controller) return;
  const token = recoveryToken;
  controller = new AbortController();
  busy(true); status.textContent = 'Checking saved result…';
  try {
    const output = await readTranscriptionResponse(await recoverResponse(token, controller.signal, SITE+'/api/recover'));
    current = output.transcript;
    byId('preview').textContent = integrated(current); showResult(true);
    void acknowledgeRecovery(token, SITE+'/api/recover'); recoveryToken = null;
    status.textContent = 'Transcript recovered.';
  } catch (error) {
    if (error instanceof AnalysisOutputError) {
      rawOutput = error.rawOutput; byId('raw-download').hidden = false;
      void acknowledgeRecovery(token, SITE+'/api/recover'); recoveryToken = null;
    }
    status.textContent = error instanceof Error ? error.message : 'Recovery failed.';
  } finally { controller = null; busy(false); updateSteps(); updateRecoveryControls(); }
});
byId('raw-download').addEventListener('click', () => {
  if (rawOutput) download(new Blob([rawOutput], {type:'text/plain;charset=utf-8'}), 'gemini-raw-output.txt');
});
byId('txt').addEventListener('click', () => {
  if (current) download(new Blob([integrated(current)],{type:'text/plain;charset=utf-8'}),buildFormattedTxtFilename(current.metadata.source_filename));
});
byId('json').addEventListener('click', () => {
  if (current) download(new Blob([JSON.stringify(shared(current),null,2)],{type:'application/json'}),buildDownloadFilename(current.metadata.source_filename));
});
async function prepareWord(doc: TranscriptDocument) {
  if (wordDocument === doc && wordBlob) return;
  if (wordUrl) URL.revokeObjectURL(wordUrl);
  wordUrl = null; wordBlob = null; wordDocument = doc;
  const link = byId<HTMLAnchorElement>('word');
  link.removeAttribute('href'); link.setAttribute('aria-disabled', 'true');
  link.textContent = 'Preparing Word…';
  byId('library-word').hidden = true;
  try {
    const blob = await buildAnnotatedJeffersonDocxBlob(doc, doc.metadata.pause_threshold_ms, options);
    if (wordDocument !== doc || current !== doc) return;
    wordBlob = blob; wordUrl = URL.createObjectURL(blob);
    link.href = wordUrl; link.download = buildFormattedDocxFilename(doc.metadata.source_filename);
    link.setAttribute('aria-disabled', 'false'); link.textContent = 'Download Word (.docx)';
    byId('library-word').hidden = typeof hostFiles()?.uploadFile !== 'function';
  } catch {
    if (wordDocument !== doc) return;
    link.textContent = 'Retry Word export';
    shareStatus.textContent = 'Word could not be prepared. Retry or download TXT or JSON.';
  }
}
byId('word').addEventListener('click', (event) => {
  if (wordUrl) return;
  event.preventDefault();
  if (current) void prepareWord(current);
});
byId('library-word').addEventListener('click', async () => {
  const upload = hostFiles()?.uploadFile;
  if (!current || !wordBlob || !upload) return;
  const button = byId<HTMLButtonElement>('library-word');
  const file = new File([wordBlob], buildFormattedDocxFilename(current.metadata.source_filename),
    { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
  button.disabled = true; shareStatus.textContent = 'Saving Word to your ChatGPT file library…';
  try {
    const saved = await upload.call(hostFiles(), file, { library: true });
    if (!saved?.fileId) throw new Error('No file ID returned.');
    shareStatus.textContent = 'Word was saved to your ChatGPT file library.';
  } catch { shareStatus.textContent = 'ChatGPT could not save the file. Use Download Word instead.'; }
  finally { button.disabled = false; }
});
byId('share').addEventListener('click', async () => {
  if (!current) return;
  const btn = byId<HTMLButtonElement>('share');
  const data = shared(current);
  const formatted = integrated(current);
  // Never truncate silently; large transcripts can be downloaded instead.
  if (new TextEncoder().encode(JSON.stringify(data)+formatted).length > 512*1024) {
    shareStatus.textContent = 'This transcript is too large to share safely. Download it and attach it manually.'; return;
  }
  btn.disabled = true; shareStatus.textContent = 'Sharing transcript…';
  try { await bridge.share(data, formatted); shareStatus.textContent = 'Transcript shared. Ask ChatGPT what you want to do with it.'; }
  catch { shareStatus.textContent = 'The host did not accept sharing. Download the transcript instead.'; }
  finally { btn.disabled = false; }
});
byId('back').addEventListener('click', () => {
  showResult(false);
  status.textContent = 'Your previous result remains available until you start another transcription.';
  result.hidden = true;
  const reopen = byId<HTMLButtonElement>('view-result');
  reopen.hidden = !current;
});
byId('view-result').addEventListener('click', () => {
  if (current && !controller) { showResult(true); byId('view-result').hidden = true; status.textContent = ''; }
});
updateSelected();
