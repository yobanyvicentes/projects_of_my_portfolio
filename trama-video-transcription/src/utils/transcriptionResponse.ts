import type { TranscriptDocument } from '../types/transcript';

export type AnalysisPayload = {
  transcript?: TranscriptDocument;
  warnings?: string[];
  error?: string;
  request_id?: string;
  raw_output?: string;
};

const UNCERTAIN = 'The provider may still have processed the request. Check your API usage before trying again.';

export class AnalysisOutputError extends Error {
  constructor(message: string, public readonly rawOutput: string) {
    super(message);
    this.name = 'AnalysisOutputError';
  }
}

export class AnalysisTransportError extends Error {
  constructor(message: string, requestId?: string | null) {
    const reference = requestId && /^[a-f0-9]{16}$/i.test(requestId) ? ` (Request: ${requestId})` : '';
    super(message + reference);
    this.name = 'AnalysisTransportError';
  }
}

function httpFailure(status: number, requestId?: string | null): Error {
  const reference = requestId && /^[a-f0-9]{16}$/i.test(requestId) ? ` (Request: ${requestId})` : '';
  if (status === 413) return new Error('The server rejected the file size (HTTP 413). Try a smaller file.' + reference);
  if (status === 408 || status === 504) return new Error(`The server or its proxy timed out (HTTP ${status}). ${UNCERTAIN}${reference}`);
  if (status >= 500) return new AnalysisTransportError(`The server or its proxy interrupted analysis (HTTP ${status}). ${UNCERTAIN}`, requestId);
  return new Error(`Unexpected transcription response (HTTP ${status}). ${UNCERTAIN}${reference}`);
}

function requireTranscript(payload: unknown, status: number, requestId?: string | null): AnalysisPayload & { transcript: TranscriptDocument } {
  if (payload && typeof payload === 'object') {
    const result = payload as AnalysisPayload;
    if (typeof result.error === 'string' && result.error) {
      const id = result.request_id || requestId;
      const message = result.error + (id && /^[a-f0-9]{16}$/i.test(id) ? ` (Request: ${id})` : '');
      if (typeof result.raw_output === 'string' && result.raw_output) throw new AnalysisOutputError(message, result.raw_output);
      throw new Error(message);
    }
    if (status >= 200 && status < 300 && result.transcript &&
        Array.isArray(result.transcript.segments) && Array.isArray(result.transcript.speakers)) {
      return result as AnalysisPayload & { transcript: TranscriptDocument };
    }
  }
  throw httpFailure(status, requestId);
}

/** Accept the legacy JSON contract and the opt-in NDJSON heartbeat stream. */
export async function readTranscriptionResponse(
  response: Response,
  onHeartbeat: () => void = () => {}
): Promise<AnalysisPayload & { transcript: TranscriptDocument }> {
  const requestId = response.headers.get('x-trama-request-id');
  if (!response.ok || !response.headers.get('content-type')?.includes('application/x-ndjson')) {
    let payload: unknown;
    try { payload = await response.json(); } catch (err) {
      if ((err as Error)?.name === 'AbortError') throw err;
      throw httpFailure(response.status, requestId);
    }
    return requireTranscript(payload, response.status, requestId);
  }

  const reader = response.body?.getReader();
  if (!reader) throw new AnalysisTransportError(`Could not read the analysis stream. ${UNCERTAIN}`, requestId);
  const decoder = new TextDecoder();
  let pending = '';
  let result: { payload: unknown; status: number } | null = null;
  function parseLine(line: string) {
    if (!line.trim()) return;
    if (result) throw new Error(`Unexpected data after the final analysis result. ${UNCERTAIN}`);
    let event: { type?: string; status?: number; payload?: unknown };
    try { event = JSON.parse(line); } catch {
      throw new AnalysisTransportError(`The analysis stream returned invalid data. ${UNCERTAIN}`, requestId);
    }
    if (event && event.type === 'heartbeat') onHeartbeat();
    else if (event && event.type === 'result' && Number.isInteger(event.status) &&
             event.status! >= 200 && event.status! <= 599) {
      result = { payload: event.payload, status: event.status! };
    } else throw new AnalysisTransportError(`The analysis stream returned an unknown event. ${UNCERTAIN}`, requestId);
  }
  function drain() {
    let newline: number;
    while ((newline = pending.indexOf('\n')) >= 0) {
      parseLine(pending.slice(0, newline));
      pending = pending.slice(newline + 1);
    }
    if (pending.length > 16 * 1024 * 1024) throw new Error(`The analysis response exceeded the size limit. ${UNCERTAIN}`);
  }

  try {
    for (;;) {
      let chunk: ReadableStreamReadResult<Uint8Array>;
      try { chunk = await reader.read(); } catch (err) {
        if ((err as Error)?.name === 'AbortError') throw err;
        throw new AnalysisTransportError(`The connection was interrupted during analysis. ${UNCERTAIN}`, requestId);
      }
      if (chunk.done) break;
      pending += decoder.decode(chunk.value, { stream: true });
      drain();
      // A complete, newline-terminated terminal event is sufficient. Do not
      // discard a valid result merely because EOF is delayed or disconnects.
      if (result) {
        const final = result as { payload: unknown; status: number };
        return requireTranscript(final.payload, final.status, requestId);
      }
    }
    pending += decoder.decode();
    drain();
    if (pending.trim()) parseLine(pending);
    if (!result) throw new AnalysisTransportError(`The server closed the analysis stream before returning a transcript. ${UNCERTAIN}`, requestId);
    const final = result as { payload: unknown; status: number };
    return requireTranscript(final.payload, final.status, requestId);
  } finally {
    // Cancel unread data when a malformed stream is rejected.
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
