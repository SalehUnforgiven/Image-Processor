import { API_BASE_URL } from '../shared/constants';
import type { HealthResponse } from '../shared/types';

export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export function resolveApiBaseUrl(): string {
  if (typeof window !== 'undefined' && window.desktop) {
    return window.desktop.getApiBaseUrl();
  }
  return API_BASE_URL;
}

export function resolveApiToken(): string {
  if (typeof window !== 'undefined' && window.desktop) {
    return window.desktop.getApiToken();
  }
  return '';
}

export function apiHeaders(): HeadersInit {
  const headers: Record<string, string> = { Accept: 'application/json' };
  const token = resolveApiToken();
  if (token.length > 0) headers.Authorization = `Bearer ${token}`;
  return headers;
}

export async function readApiError(response: Response): Promise<string> {
  try {
    const body: unknown = await response.json();
    if (isErrorBody(body)) return body.error;
  } catch {
    // The body was empty or not JSON.
  }
  return `Request failed (${response.status}).`;
}

function isErrorBody(value: unknown): value is { error: string } {
  return (
    typeof value === 'object' &&
    value !== null &&
    'error' in value &&
    typeof (value as { error: unknown }).error === 'string'
  );
}

function isHealthResponse(value: unknown): value is HealthResponse {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return record.ok === true && typeof record.service === 'string' && typeof record.version === 'string';
}

export async function fetchHealth(signal?: AbortSignal): Promise<HealthResponse> {
  const response = await fetch(`${resolveApiBaseUrl()}/api/health`, {
    signal,
    cache: 'no-store',
  });
  if (!response.ok) {
    throw new Error(`Health check failed (${response.status})`);
  }

  const body: unknown = await response.json();
  if (!isHealthResponse(body)) {
    throw new Error('Health check returned an unexpected response.');
  }
  return body;
}
