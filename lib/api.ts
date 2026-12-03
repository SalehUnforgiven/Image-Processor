import { API_BASE_URL } from '../shared/constants';
import type { HealthResponse } from '../shared/types';

export function resolveApiBaseUrl(): string {
  if (typeof window !== 'undefined' && window.desktop) {
    return window.desktop.getApiBaseUrl();
  }
  return API_BASE_URL;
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
