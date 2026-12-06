import type { JobCompletePayload, JobCreatedResponse, JobFailure, JobProgress, JobRequest, JobSummary } from '../shared/job';
import type { JobDraft } from '../shared/types';
import { ApiError, apiHeaders, readApiError, resolveApiBaseUrl } from './api';

export async function createJob(draft: JobDraft): Promise<JobCreatedResponse> {
  if (!draft.inputDir || !draft.outputDir) {
    throw new ApiError('Choose the input and output folders.', 0);
  }
  const request: JobRequest = {
    inputDir: draft.inputDir,
    outputDir: draft.outputDir,
    preserveFolderStructure: draft.preserveFolderStructure,
    includeParentFolderName: draft.includeParentFolderName,
    processingMode: draft.processingMode,
    crop: draft.crop,
    resize: draft.resize,
    formats: draft.formats,
  };
  console.info('[START:FRONTEND] posting processing job');
  const response = await requestJson('/api/jobs', {
    method: 'POST',
    body: JSON.stringify(request),
  });
  const body: unknown = await response.json();
  if (!isJobCreated(body)) throw new ApiError('Processing returned an unexpected response.', response.status);
  return body;
}

export async function cancelJob(jobId: string): Promise<void> {
  await requestJson(`/api/jobs/${encodeURIComponent(jobId)}/cancel`, { method: 'POST' });
}

export async function readJobEvents(
  jobId: string,
  signal: AbortSignal,
  handlers: {
    onProgress: (progress: JobProgress) => void;
    onComplete: (payload: JobCompletePayload) => void;
    onError: (message: string) => void;
  },
): Promise<void> {
  let response: Response;
  try {
    response = await fetch(`${resolveApiBaseUrl()}/api/jobs/${encodeURIComponent(jobId)}/events`, {
      headers: apiHeaders(),
      signal,
      cache: 'no-store',
    });
  } catch (error) {
    if (isAbortError(error)) throw error;
    throw new ApiError('Could not reach the API.', 0);
  }
  if (!response.ok || !response.body) throw new ApiError(await readApiError(response), response.status);

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let settled = false;
  while (!settled) {
    const chunk = await reader.read();
    if (chunk.done) break;
    buffer += decoder.decode(chunk.value, { stream: true });
    const blocks = buffer.split('\n\n');
    buffer = blocks.pop() ?? '';
    for (const block of blocks) {
      const parsed = parseEvent(block);
      if (!parsed) continue;
      if (parsed.event === 'progress' && isJobProgress(parsed.data)) handlers.onProgress(parsed.data);
      if (parsed.event === 'complete' && isJobComplete(parsed.data)) {
        handlers.onComplete(parsed.data);
        settled = true;
      }
      if (parsed.event === 'error' && isErrorEvent(parsed.data)) {
        handlers.onError(parsed.data.error);
        settled = true;
      }
    }
  }
  if (!settled) throw new ApiError('Processing ended before it finished.', 0);
}

async function requestJson(pathname: string, init: RequestInit): Promise<Response> {
  const headers = new Headers(apiHeaders());
  if (init.body) headers.set('Content-Type', 'application/json');
  let response: Response;
  try {
    response = await fetch(`${resolveApiBaseUrl()}${pathname}`, { ...init, headers });
  } catch (error) {
    if (isAbortError(error)) throw error;
    throw new ApiError('Could not reach the API.', 0);
  }
  if (!response.ok) throw new ApiError(await readApiError(response), response.status);
  return response;
}

function parseEvent(block: string): { event: string; data: unknown } | null {
  let event = 'message';
  const dataLines: string[] = [];
  for (const line of block.split('\n')) {
    if (line.startsWith('event:')) event = line.slice(6).trim();
    if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
  }
  if (dataLines.length === 0) return null;
  try {
    return { event, data: JSON.parse(dataLines.join('\n')) as unknown };
  } catch {
    return null;
  }
}

function isJobCreated(value: unknown): value is JobCreatedResponse {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return typeof record.jobId === 'string' && record.jobId.length > 0;
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function isJobProgress(value: unknown): value is JobProgress {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return isCount(record.total) && isCount(record.succeeded) && isCount(record.failed) && typeof record.currentFile === 'string';
}

function isFailure(value: unknown): value is JobFailure {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return typeof record.relativePath === 'string' && typeof record.error === 'string';
}

function isSummary(value: unknown): value is JobSummary {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    isCount(record.total) &&
    isCount(record.succeeded) &&
    isCount(record.failed) &&
    isCount(record.outputFiles) &&
    isCount(record.durationMs)
  );
}

function isJobComplete(value: unknown): value is JobCompletePayload {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    (record.status === 'completed' || record.status === 'cancelled') &&
    isSummary(record.summary) &&
    Array.isArray(record.failures) &&
    record.failures.every(isFailure) &&
    (record.note === null || typeof record.note === 'string')
  );
}

function isErrorEvent(value: unknown): value is { error: string } {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return typeof record.error === 'string';
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}
