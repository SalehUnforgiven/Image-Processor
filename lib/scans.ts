import { API_BASE_URL } from '../shared/constants';
import type {
  FolderCheckRequest,
  FolderCheckResponse,
  ScanCompletePayload,
  ScanCreatedResponse,
  ScanImageRecord,
  ScanProgress,
  ScanRequest,
  ScanSummary,
} from '../shared/scan';
import { ApiError, apiHeaders, readApiError, resolveApiBaseUrl } from './api';

export async function checkFolder(request: FolderCheckRequest, signal?: AbortSignal): Promise<FolderCheckResponse> {
  const response = await requestJson('/api/folders/check', {
    method: 'POST',
    body: JSON.stringify(request),
    signal,
  });
  const body: unknown = await response.json();
  if (!isFolderCheck(body)) throw new ApiError('The folder check returned an unexpected response.', response.status);
  return body;
}

export async function createScan(request: ScanRequest, signal?: AbortSignal): Promise<ScanCreatedResponse> {
  const response = await requestJson('/api/scans', {
    method: 'POST',
    body: JSON.stringify(request),
    signal,
  });
  const body: unknown = await response.json();
  if (!isScanCreated(body)) throw new ApiError('The scan returned an unexpected response.', response.status);
  return body;
}

export async function cancelScan(scanId: string): Promise<void> {
  await requestJson(`/api/scans/${encodeURIComponent(scanId)}/cancel`, { method: 'POST' });
}

export async function readScanEvents(
  scanId: string,
  signal: AbortSignal,
  handlers: {
    onProgress: (progress: ScanProgress) => void;
    onComplete: (payload: ScanCompletePayload) => void;
    onError: (message: string) => void;
  },
): Promise<void> {
  let response: Response;
  try {
    response = await fetch(`${resolveApiBaseUrl()}/api/scans/${encodeURIComponent(scanId)}/events`, {
      headers: apiHeaders(),
      signal,
      cache: 'no-store',
    });
  } catch (error) {
    if (isAbortError(error)) throw error;
    throw new ApiError('Could not reach the API.', 0);
  }
  if (!response.ok || !response.body) {
    throw new ApiError(await readApiError(response), response.status);
  }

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
      if (parsed.event === 'progress' && isScanProgress(parsed.data)) handlers.onProgress(parsed.data);
      if (parsed.event === 'complete' && isScanComplete(parsed.data)) {
        handlers.onComplete(parsed.data);
        settled = true;
      }
      if (parsed.event === 'error' && isErrorEvent(parsed.data)) {
        handlers.onError(parsed.data.error);
        settled = true;
      }
    }
  }

  if (!settled) throw new ApiError('The scan ended before it finished.', 0);
}

async function requestJson(pathname: string, init: RequestInit): Promise<Response> {
  const headers = new Headers(apiHeaders());
  if (init.body) headers.set('Content-Type', 'application/json');
  let response: Response;
  try {
    response = await fetch(`${resolveApiBaseUrl() || API_BASE_URL}${pathname}`, { ...init, headers });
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

function isFolderCheck(value: unknown): value is FolderCheckResponse {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return record.ok === true && typeof record.exists === 'boolean';
}

function isScanCreated(value: unknown): value is ScanCreatedResponse {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return typeof record.scanId === 'string' && record.scanId.length > 0;
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function isScanProgress(value: unknown): value is ScanProgress {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    (record.stage === 'walking' || record.stage === 'reading') &&
    isCount(record.discovered) &&
    isCount(record.inspected) &&
    isCount(record.failed) &&
    isCount(record.unsupported) &&
    isCount(record.totalBytes) &&
    typeof record.currentDirectory === 'string'
  );
}

function isScanImage(value: unknown): value is ScanImageRecord {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.fileName === 'string' &&
    typeof record.extension === 'string' &&
    typeof record.relativeDirectory === 'string' &&
    (record.width === null || isCount(record.width)) &&
    (record.height === null || isCount(record.height)) &&
    (record.format === null || typeof record.format === 'string') &&
    isCount(record.fileSize) &&
    (record.hasTransparency === null || typeof record.hasTransparency === 'boolean') &&
    typeof record.metadataRead === 'boolean' &&
    (record.status === 'inspected' || record.status === 'failed') &&
    (record.error === null || typeof record.error === 'string')
  );
}

function isSummary(value: unknown): value is ScanSummary {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    isCount(record.discovered) &&
    isCount(record.inspected) &&
    isCount(record.failed) &&
    isCount(record.unsupported) &&
    isCount(record.totalBytes) &&
    isCount(record.skippedLinks) &&
    isCount(record.unreadableDirectories) &&
    typeof record.outputExcluded === 'boolean' &&
    isCount(record.durationMs)
  );
}

function isScanComplete(value: unknown): value is ScanCompletePayload {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    (record.status === 'completed' || record.status === 'cancelled') &&
    isSummary(record.summary) &&
    Array.isArray(record.images) &&
    record.images.every(isScanImage) &&
    (record.note === null || typeof record.note === 'string') &&
    Array.isArray(record.warnings) &&
    record.warnings.every((warning) => typeof warning === 'string')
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
