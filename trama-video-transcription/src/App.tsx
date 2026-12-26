import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PwaControls } from './components/PwaControls';
import { AISettings } from './components/AISettings';
import { type AICatalog, type AISettingsValue, isSecureConnection, keyHeaders, selectProvider } from './types/ai';
import { Header, type WorkspaceTab } from './components/Header';
import { UploadView } from './components/UploadView';
import { TranscriptView } from './components/TranscriptView';
import { JeffersonView } from './components/JeffersonView';
import { TimelineView } from './components/TimelineView';
import { ExportView } from './components/ExportView';
import { SAMPLE_TRANSCRIPT } from './data/sampleTranscript';
import {
  SPEAKER_COLORS,
  type AnnotationCategory,
  type TranscriptDocument,
  type TranscriptionRequestOptions,
  type VideoContext,
} from './types/transcript';
import {
  computeTranscriptStats,
  detectOverlaps,
  detectPauses,
  mergeOverlaps,
} from './utils/transcript';
import { AnalysisOutputError, AnalysisTransportError, readTranscriptionResponse } from './utils/transcriptionResponse';
import { acknowledgeRecovery, createRecoveryToken, readRecoveryToken, recoverResponse } from './utils/recovery';
import { type BackgroundJob, readBackgroundJob, saveBackgroundJob, pollBackgroundJob, deleteBackgroundJob } from './utils/geminiBackground';
import { useGoogleDrive } from './hooks/useGoogleDrive';

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('autostart') === '1' ? 'transcript' : 'upload';
  });

  const [transcript, setTranscript] = useState<TranscriptDocument | null>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('autostart') === '1' ? SAMPLE_TRANSCRIPT : null;
  });

  const [catalog, setCatalog] = useState<AICatalog | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [catalogAttempt, setCatalogAttempt] = useState(0);
  const [ai, setAi] = useState<AISettingsValue>({ provider: '', model: '', apiKey: '' });
  const [providerWarning, setProviderWarning] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/providers', { cache: 'no-store', signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error('Could not load AI providers.');
        const data = await response.json() as { providers?: AICatalog };
        if (!data.providers || !Object.keys(data.providers).length) throw new Error('No AI providers are available.');
        setCatalog(data.providers);
        setCatalogError(null);
        const first = Object.keys(data.providers)[0];
        setAi(current => current.provider && data.providers?.[current.provider]
          ? current : selectProvider(data.providers!, first));
      })
      .catch(error => {
        if (error?.name !== 'AbortError') setCatalogError('Could not load AI providers.');
      });
    return () => controller.abort();
  }, [catalogAttempt]);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [mediaUrlForTranscript, setMediaUrlForTranscript] = useState<string | null>(null);

  const [options, setOptions] = useState<TranscriptionRequestOptions>({
    language: 'en',
    expectedSpeakers: 0,
    pauseThresholdMs: 500,
    includeVisualAnnotations: true,
  });

  const [pauseThresholdMs, setPauseThresholdMs] = useState<number>(500);
  const [currentTime, setCurrentTime] = useState<number>(0);

  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [processingStage, setProcessingStage] = useState<number>(0);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [rawOutput, setRawOutput] = useState<string | null>(null);
  const [pendingRecovery, setPendingRecovery] = useState<string | null>(() => readRecoveryToken());
  const [isRecovering, setIsRecovering] = useState(false);
  const [backgroundJob, setBackgroundJob] = useState<BackgroundJob | null>(() => readBackgroundJob());

  const abortRef = useRef<AbortController | null>(null);

  // Clean up object URLs on unmount
  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  useEffect(() => {
    return () => {
      if (mediaUrlForTranscript && mediaUrlForTranscript !== previewUrl) {
        URL.revokeObjectURL(mediaUrlForTranscript);
      }
    };
  }, [mediaUrlForTranscript, previewUrl]);

  // Elapsed time is real; the server heartbeat confirms analysis is running.
  useEffect(() => {
    if (!isProcessing) return;
    const started = Date.now();
    setElapsedSeconds(0);
    const timer = window.setInterval(() => setElapsedSeconds(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, [isProcessing]);

  const handleSelectFile = useCallback(
    (file: File | null) => {
      if (previewUrl && previewUrl !== mediaUrlForTranscript) {
        URL.revokeObjectURL(previewUrl);
      }
      setErrorMessage(null);
      setSelectedFile(file);
      setPreviewUrl(file ? URL.createObjectURL(file) : null);
    },
    [previewUrl, mediaUrlForTranscript]
  );

  const googleDrive = useGoogleDrive(handleSelectFile);

  const handleLoadSample = useCallback(() => {
    setErrorMessage(null);
    if (mediaUrlForTranscript && mediaUrlForTranscript !== previewUrl) {
      URL.revokeObjectURL(mediaUrlForTranscript);
    }
    setMediaUrlForTranscript(null);
    setTranscript(SAMPLE_TRANSCRIPT);
    setPauseThresholdMs(SAMPLE_TRANSCRIPT.metadata.pause_threshold_ms);
    setCurrentTime(0);
    setActiveTab('transcript');
  }, [mediaUrlForTranscript, previewUrl]);

  const finishBackground = useCallback(async (job: BackgroundJob, key: string, signal: AbortSignal, mediaUrl: string | null) => {
    const payload = await pollBackgroundJob(job, key, signal);
    setTranscript(payload.transcript);
    setPauseThresholdMs(payload.transcript.metadata.pause_threshold_ms);
    setMediaUrlForTranscript(mediaUrl);
    setCurrentTime(0);
    setActiveTab('transcript');
    setErrorMessage(null);
    saveBackgroundJob(null);
    setBackgroundJob(null);
    setProviderWarning(payload.warnings?.join(' ') || null);
    try { await deleteBackgroundJob(job, key); }
    catch { setProviderWarning('Transcript retrieved. Google interaction deletion failed; check Google AI Studio.'); }
  }, []);

  const handleResumeBackground = useCallback(async () => {
    if (!backgroundJob || abortRef.current) return;
    if (ai.provider !== 'gemini' || ai.model !== backgroundJob.model || !ai.apiKey) {
      setErrorMessage('Enter the original Gemini key and select the original model in AI Settings.');
      setActiveTab('settings');
      return;
    }
    const controller = new AbortController();
    abortRef.current = controller;
    setIsProcessing(true);
    setProcessingStage(1);
    setErrorMessage(null);
    try { await finishBackground(backgroundJob, ai.apiKey, controller.signal, null); }
    catch (error) { setErrorMessage(error instanceof Error ? error.message : 'Could not retrieve the interaction.'); }
    finally { abortRef.current = null; setIsProcessing(false); }
  }, [backgroundJob, ai, finishBackground]);

  const handleDeleteBackground = useCallback(async () => {
    if (!backgroundJob) return;
    if (ai.provider !== 'gemini' || ai.model !== backgroundJob.model || !ai.apiKey) {
      setErrorMessage('Enter the original Gemini key and select the original model in AI Settings.');
      setActiveTab('settings');
      return;
    }
    try {
      await deleteBackgroundJob(backgroundJob, ai.apiKey);
      saveBackgroundJob(null);
      setBackgroundJob(null);
      setErrorMessage(null);
    } catch (error) { setErrorMessage(error instanceof Error ? error.message : 'Deletion failed.'); }
  }, [backgroundJob, ai]);

  const handleStartTranscription = useCallback(async () => {
    if (!selectedFile) return;
    if (backgroundJob) {
      setErrorMessage('Retrieve or delete the previous Google interaction before starting another.');
      return;
    }
    if (pendingRecovery) {
      setErrorMessage('Recover or discard the previous result before starting another analysis.');
      return;
    }
    if (!ai.apiKey || !ai.model || !isSecureConnection(window.location)) {
      setActiveTab('settings');
      return;
    }
    setProviderWarning(null);
    setErrorMessage(null);
    setRawOutput(null);
    setProcessingStage(0);
    setIsProcessing(true);

    const controller = new AbortController();
    abortRef.current = controller;
    const useBackground = ai.provider === 'gemini' && (ai.geminiApi ?? 'interactions') === 'interactions' && ai.geminiBackgroundConsent === true;
    const recoveryToken = useBackground ? null : createRecoveryToken();
    if (recoveryToken) setPendingRecovery(recoveryToken);

    try {
      const formData = new FormData();
      formData.append('file', selectedFile);
      formData.append('provider', ai.provider);
      formData.append('model', ai.model);
      if (ai.provider === 'gemini') formData.append('geminiApi', ai.geminiApi ?? 'interactions');
      if (ai.provider === 'gemini' && ai.retryGeminiCapacity) formData.append('retryGeminiCapacity', 'true');
      if (useBackground) formData.append('geminiBackgroundConsent', 'true');
      formData.append('language', options.language);
      formData.append('expectedSpeakers', String(options.expectedSpeakers));
      formData.append('pauseThresholdMs', String(options.pauseThresholdMs));
      formData.append(
        'includeVisualAnnotations',
        String(options.includeVisualAnnotations)
      );

      if (useBackground) {
        // Create exactly once. A failed create may have been processed by Google.
        const response = await fetch('/api/transcribe', { method: 'POST', body: formData,
          headers: keyHeaders(ai.apiKey), cache: 'no-store', signal: controller.signal });
        if (!response.ok) {
          const data = await response.json().catch(() => ({})) as { error?: string };
          throw new Error(data.error || 'Background creation failed. Check Gemini usage before retrying.');
        }
        const data = await response.json() as { background_id?: string; background_file?: string | null };
        if (!data.background_id || !/^[A-Za-z0-9_-]{1,200}$/.test(data.background_id))
          throw new Error('No interaction ID returned. Check Gemini usage before retrying.');
        const extension = selectedFile.name.split('.').pop()?.toLowerCase() ?? '';
        const mimeMap: Record<string, string> = { mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm',
          mov: 'video/quicktime', mkv: 'video/x-matroska', mp3: 'audio/mpeg', wav: 'audio/wav',
          m4a: 'audio/mp4', ogg: 'audio/ogg' };
        const job: BackgroundJob = { id: data.background_id, file: data.background_file ?? undefined, model: ai.model, metadata: {
          source_filename: selectedFile.name, mime_type: mimeMap[extension] ?? selectedFile.type,
          file_size_bytes: selectedFile.size, language: options.language,
          pause_threshold_ms: options.pauseThresholdMs, visual: options.includeVisualAnnotations } };
        saveBackgroundJob(job);
        setBackgroundJob(job);
        setProcessingStage(1);
        await finishBackground(job, ai.apiKey, controller.signal, previewUrl);
        return;
      }

      let payload: Awaited<ReturnType<typeof readTranscriptionResponse>>;
      try {
        const response = await fetch('/api/transcribe', {
          method: 'POST',
          body: formData,
          headers: { ...keyHeaders(ai.apiKey), Accept: 'application/x-ndjson, application/json',
            ...(recoveryToken ? { 'X-Trama-Recovery-Token': recoveryToken } : {}) },
          cache: 'no-store',
          signal: controller.signal,
        });
        payload = await readTranscriptionResponse(response, () => setProcessingStage(1));
      } catch (error) {
        if (!recoveryToken || controller.signal.aborted ||
            !(error instanceof AnalysisTransportError || error instanceof TypeError)) throw error;
        setProcessingStage(1);
        setIsRecovering(true);
        setErrorMessage('Connection interrupted. Checking for the saved result without resubmitting the media.');
        payload = await readTranscriptionResponse(await recoverResponse(recoveryToken, controller.signal));
      }
      if (recoveryToken) {
        setPendingRecovery(null);
        void acknowledgeRecovery(recoveryToken);
      }
      setErrorMessage(null);

      if (mediaUrlForTranscript && mediaUrlForTranscript !== previewUrl) {
        URL.revokeObjectURL(mediaUrlForTranscript);
      }

      setProviderWarning(payload.warnings?.join(' ') || null);
      setMediaUrlForTranscript(previewUrl);
      setTranscript(payload.transcript);
      setPauseThresholdMs(options.pauseThresholdMs);
      setCurrentTime(0);
      setActiveTab('transcript');
    } catch (error) {
      if (recoveryToken && !controller.signal.aborted &&
          !(error instanceof AnalysisTransportError) && !(error instanceof TypeError)) {
        setPendingRecovery(null);
        void acknowledgeRecovery(recoveryToken);
      }
      if (error instanceof AnalysisOutputError) setRawOutput(error.rawOutput);
      if ((error as Error)?.name === 'AbortError') {
        setErrorMessage('Analysis canceled. If processing had already started, check your API usage before retrying.');
      } else if (error instanceof TypeError) {
        setErrorMessage('The network connection failed during analysis. The provider may have processed the request; check API usage before retrying.');
      } else {
        setErrorMessage(
          error instanceof Error
            ? error.message
            : 'An unexpected error occurred while processing the file.'
        );
      }
    } finally {
      abortRef.current = null;
      setIsRecovering(false);
      setIsProcessing(false);
    }
  }, [selectedFile, options, previewUrl, mediaUrlForTranscript, ai, pendingRecovery, backgroundJob, finishBackground]);

  const handleRecover = useCallback(async () => {
    if (!pendingRecovery || abortRef.current) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setIsProcessing(true);
    setIsRecovering(true);
    setErrorMessage(null);
    setRawOutput(null);
    setProcessingStage(1);
    try {
      const payload = await readTranscriptionResponse(await recoverResponse(pendingRecovery, controller.signal));
      setTranscript(payload.transcript);
      setPauseThresholdMs(payload.transcript.metadata.pause_threshold_ms);
      setMediaUrlForTranscript(null);
      setProviderWarning('Recovered transcript. Select the original media again if you need playback.');
      setActiveTab('transcript');
      setPendingRecovery(null);
      void acknowledgeRecovery(pendingRecovery);
    } catch (error) {
      if (error instanceof AnalysisOutputError) setRawOutput(error.rawOutput);
      if (!(error instanceof AnalysisTransportError) && !(error instanceof TypeError) &&
          (error as Error)?.name !== 'AbortError') {
        setPendingRecovery(null);
        void acknowledgeRecovery(pendingRecovery);
      }
      setErrorMessage(error instanceof Error ? error.message : 'Recovery failed.');
    } finally {
      abortRef.current = null;
      setIsRecovering(false);
      setIsProcessing(false);
    }
  }, [pendingRecovery]);

  const handleCancelTranscription = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const handleNewVideo = useCallback(() => {
    setErrorMessage(null);
    setActiveTab('upload');
  }, []);

  const pauses = useMemo(
    () => (transcript ? detectPauses(transcript.segments, pauseThresholdMs) : []),
    [transcript, pauseThresholdMs]
  );

  const overlaps = useMemo(
    () =>
      transcript
        ? mergeOverlaps(
            detectOverlaps(transcript.segments),
            transcript.model_overlaps
          )
        : [],
    [transcript]
  );

  const stats = useMemo(
    () =>
      transcript ? computeTranscriptStats(transcript, pauseThresholdMs) : null,
    [transcript, pauseThresholdMs]
  );

  const handleRenameSpeaker = useCallback((speakerId: string, newLabel: string) => {
    setTranscript((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        speakers: prev.speakers.map((sp) =>
          sp.id === speakerId ? { ...sp, label: newLabel } : sp
        ),
      };
    });
  }, []);

  const handleAddSpeaker = useCallback(
    (label: string, assignToSegmentId?: string) => {
      const trimmed = label.trim();
      if (!trimmed) return;
      setTranscript((prev) => {
        if (!prev) return prev;
        const existing = prev.speakers.find(
          (sp) => sp.label.trim().toLowerCase() === trimmed.toLowerCase()
        );
        if (existing) {
          if (!assignToSegmentId) return prev;
          return {
            ...prev,
            segments: prev.segments.map((seg) =>
              seg.id === assignToSegmentId
                ? { ...seg, speaker_id: existing.id }
                : seg
            ),
          };
        }

        const nextId = `SPEAKER_${Date.now().toString(36).slice(-4)}_${prev.speakers.length + 1}`;
        const newSpeaker = {
          id: nextId,
          label: trimmed,
          color: SPEAKER_COLORS[prev.speakers.length % SPEAKER_COLORS.length],
        };

        return {
          ...prev,
          speakers: [...prev.speakers, newSpeaker],
          segments: assignToSegmentId
            ? prev.segments.map((seg) =>
                seg.id === assignToSegmentId
                  ? { ...seg, speaker_id: nextId }
                  : seg
              )
            : prev.segments,
        };
      });
    },
    []
  );

  const handleUpdateVideoContext = useCallback((nextContext: VideoContext) => {
    setTranscript((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        video_context: nextContext,
      };
    });
  }, []);

  const handleUpdateSegmentText = useCallback((segmentId: string, text: string) => {
    setTranscript((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        segments: prev.segments.map((seg) =>
          seg.id === segmentId ? { ...seg, text } : seg
        ),
      };
    });
  }, []);

  const handleUpdateJeffersonText = useCallback(
    (segmentId: string, jeffersonText: string) => {
      setTranscript((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          segments: prev.segments.map((seg) =>
            seg.id === segmentId ? { ...seg, jefferson_text: jeffersonText } : seg
          ),
        };
      });
    },
    []
  );

  const handleUpdateSegmentSpeaker = useCallback(
    (segmentId: string, speakerId: string) => {
      setTranscript((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          segments: prev.segments.map((seg) =>
            seg.id === segmentId ? { ...seg, speaker_id: speakerId } : seg
          ),
        };
      });
    },
    []
  );

  const handleAddAnnotation = useCallback(
    (segmentId: string, label: string, category: AnnotationCategory) => {
      setTranscript((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          segments: prev.segments.map((seg) => {
            if (seg.id !== segmentId) return seg;
            return {
              ...seg,
              annotations: [
                ...seg.annotations,
                {
                  id: `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                  label,
                  category,
                  at_seconds: seg.start,
                },
              ],
            };
          }),
        };
      });
    },
    []
  );

  const handleRemoveAnnotation = useCallback(
    (segmentId: string, annotationId: string) => {
      setTranscript((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          segments: prev.segments.map((seg) => {
            if (seg.id !== segmentId) return seg;
            return {
              ...seg,
              annotations: seg.annotations.filter((ann) => ann.id !== annotationId),
            };
          }),
        };
      });
    },
    []
  );

  const handleDeleteSegment = useCallback((segmentId: string) => {
    setTranscript((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        segments: prev.segments.filter((seg) => seg.id !== segmentId),
      };
    });
  }, []);

  const handleSeekAndOpenTranscript = useCallback((seconds: number) => {
    setCurrentTime(seconds);
    setActiveTab('transcript');
  }, []);

  return (
    <div className="min-h-screen bg-[#F6F6F4] text-[#14171A] flex flex-col">
      <Header
        activeTab={activeTab}
        hasTranscript={Boolean(transcript)}
        onSelectTab={setActiveTab}
        onNewVideo={handleNewVideo}
        onLoadSample={handleLoadSample}
      />

      <main className="flex-1">
        <PwaControls showInstall={activeTab === 'upload'} />
        {backgroundJob && !isProcessing && activeTab === 'upload' && (
          <div className="mx-auto max-w-6xl px-4 pt-3 text-sm">
            A Google background interaction is available. Retrieving it does not start a new analysis.{' '}
            <button className="font-semibold underline" onClick={() => void handleResumeBackground()}>Retrieve transcript</button>{' · '}
            <button className="font-semibold underline" onClick={() => void handleDeleteBackground()}>Delete Google interaction</button>
          </div>
        )}
        {isRecovering && activeTab === 'upload' && <div className="mx-auto max-w-6xl px-4 pt-3 text-sm">
          Checking for the saved result. <button className="underline" onClick={() => abortRef.current?.abort()}>Stop waiting</button>
        </div>}
        {pendingRecovery && !isProcessing && activeTab === 'upload' && (
          <div className="mx-auto max-w-6xl space-x-3 px-4 pt-3 text-sm">
            <span>A previous analysis may have a saved result for up to 15 minutes.</span>
            <button className="font-semibold underline" onClick={() => void handleRecover()}>Check saved result</button>
            <button className="underline" onClick={() => {
              setPendingRecovery(null);
              void acknowledgeRecovery(pendingRecovery);
              setErrorMessage(null);
            }}>Discard recovery</button>
          </div>
        )}
        {rawOutput && activeTab === 'upload' && (
          <div className="mx-auto max-w-6xl px-4 pt-3">
            <button className="rounded-md border px-4 py-2 text-sm font-semibold" onClick={() => {
              const url = URL.createObjectURL(new Blob([rawOutput], { type: 'text/plain;charset=utf-8' }));
              const link = document.createElement('a');
              link.href = url; link.download = 'gemini-raw-output.txt'; link.click();
              window.setTimeout(() => URL.revokeObjectURL(url), 30000);
            }}>Download raw Gemini output</button>
            <p className="text-xs text-[#4A515A]">The output may be incomplete. Download it before leaving this page.</p>
          </div>
        )}
        {providerWarning && <div role="alert" className="mx-auto max-w-5xl p-3 text-sm text-amber-800">{providerWarning}</div>}
        {activeTab === 'settings' && (
          <AISettings catalog={catalog} catalogError={catalogError} value={ai} onChange={setAi}
            onRetry={() => setCatalogAttempt(n => n + 1)} onUpload={() => setActiveTab('upload')} />
        )}
        {activeTab === 'upload' && !ai.apiKey && (
          <div className="mx-auto max-w-6xl px-4 pt-5 text-sm text-[#4A515A]">
            <button className="font-semibold text-[#0F5C6E] underline" onClick={() => setActiveTab('settings')}>Configure AI Settings</button>
            {' '}to use your own API key before analysis.
          </div>
        )}
        {activeTab === 'upload' && (
          <UploadView
            selectedFile={selectedFile}
            previewUrl={previewUrl}
            options={options}
            isProcessing={isProcessing}
            elapsedSeconds={elapsedSeconds}
            processingStage={processingStage}
            errorMessage={errorMessage}
            hasActiveTranscript={Boolean(transcript)}
            googleDrive={googleDrive}
            onSelectFile={handleSelectFile}
            onChangeOptions={setOptions}
            onStartTranscription={handleStartTranscription}
            onCancelTranscription={handleCancelTranscription}
            onLoadSample={handleLoadSample}
            onResumeTranscript={() => setActiveTab('transcript')}
          />
        )}

        {activeTab === 'transcript' && transcript && stats && (
          <TranscriptView
            doc={transcript}
            mediaUrl={mediaUrlForTranscript}
            pauses={pauses}
            overlaps={overlaps}
            stats={stats}
            pauseThresholdMs={pauseThresholdMs}
            currentTime={currentTime}
            onSeek={setCurrentTime}
            onChangePauseThreshold={setPauseThresholdMs}
            onRenameSpeaker={handleRenameSpeaker}
            onAddSpeaker={handleAddSpeaker}
            onUpdateVideoContext={handleUpdateVideoContext}
            onUpdateSegmentText={handleUpdateSegmentText}
            onUpdateSegmentSpeaker={handleUpdateSegmentSpeaker}
            onAddAnnotation={handleAddAnnotation}
            onRemoveAnnotation={handleRemoveAnnotation}
            onDeleteSegment={handleDeleteSegment}
          />
        )}

        {activeTab === 'jefferson' && transcript && (
          <JeffersonView
            doc={transcript}
            pauseThresholdMs={pauseThresholdMs}
            currentTime={currentTime}
            googleDrive={googleDrive}
            onChangePauseThreshold={setPauseThresholdMs}
            onUpdateJeffersonText={handleUpdateJeffersonText}
            onSeekAndOpenTranscript={handleSeekAndOpenTranscript}
          />
        )}

        {activeTab === 'timeline' && transcript && stats && (
          <TimelineView
            doc={transcript}
            pauses={pauses}
            overlaps={overlaps}
            stats={stats}
            pauseThresholdMs={pauseThresholdMs}
            currentTime={currentTime}
            onSeekAndOpenTranscript={handleSeekAndOpenTranscript}
            onChangePauseThreshold={setPauseThresholdMs}
          />
        )}

        {activeTab === 'export' && transcript && (
          <ExportView
            doc={transcript}
            pauseThresholdMs={pauseThresholdMs}
            googleDrive={googleDrive}
          />
        )}
      </main>
    </div>
  );
}
