import { ApiError, apiHeaders, readApiError, resolveApiBaseUrl } from './api';

export interface SamplePreviewRequest {
  inputDir: string;
  relativeDirectory: string;
  fileName: string;
}

export async function fetchSamplePreview(request: SamplePreviewRequest, signal: AbortSignal): Promise<Blob> {
  const headers = new Headers(apiHeaders());
  headers.set('Content-Type', 'application/json');
  let response: Response;
  try {
    response = await fetch(`${resolveApiBaseUrl()}/api/previews`, {
      method: 'POST',
      headers,
      body: JSON.stringify(request),
      signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new ApiError('Could not reach the API.', 0);
  }
  if (!response.ok) throw new ApiError(await readApiError(response), response.status);
  return response.blob();
}
