export interface ScanImageRecord {
  fileName: string;
  extension: string;
  relativeDirectory: string;
  width: number | null;
  height: number | null;
  format: string | null;
  fileSize: number;
  hasTransparency: boolean | null;
  metadataRead: boolean;
  status: 'inspected' | 'failed';
  error: string | null;
}

export interface ScanSummary {
  discovered: number;
  inspected: number;
  failed: number;
  unsupported: number;
  totalBytes: number;
  skippedLinks: number;
  unreadableDirectories: number;
  outputExcluded: boolean;
  durationMs: number;
}

export interface ScanProgress {
  stage: 'walking' | 'reading';
  discovered: number;
  inspected: number;
  failed: number;
  unsupported: number;
  totalBytes: number;
  currentDirectory: string;
}

export interface ScanRequest {
  inputDir: string;
  outputDir: string | null;
}

export interface ScanCreatedResponse {
  scanId: string;
}

export interface FolderCheckRequest {
  role: 'input' | 'output';
  path: string;
}

export interface FolderCheckResponse {
  ok: true;
  exists: boolean;
}

export interface ScanCompletePayload {
  status: 'completed' | 'cancelled';
  summary: ScanSummary;
  images: ScanImageRecord[];
  note: string | null;
  warnings: string[];
}

export function formatLabel(format: string | null, extension: string): string {
  if (extension === '.avif') return 'AVIF';
  if (format === 'jpeg') return 'JPEG';
  if (format === 'png') return 'PNG';
  if (format === 'webp') return 'WebP';
  if (format === 'gif') return 'GIF';
  if (format === 'tiff') return 'TIFF';
  if (format === 'heif') return 'HEIF';
  if (!format) return 'Unknown';
  return format.toUpperCase();
}
