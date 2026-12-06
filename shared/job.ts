import type { CropSettings, OutputSettings, ProcessingMode, ResizeSettings } from './types';

export interface JobRequest {
  inputDir: string;
  outputDir: string;
  preserveFolderStructure: boolean;
  includeParentFolderName: boolean;
  processingMode: ProcessingMode;
  crop: CropSettings;
  resize: ResizeSettings;
  formats: OutputSettings;
}

export interface JobCreatedResponse {
  jobId: string;
}

export interface JobProgress {
  total: number;
  succeeded: number;
  failed: number;
  currentFile: string;
}

export interface JobFailure {
  relativePath: string;
  error: string;
}

export interface JobSummary {
  total: number;
  succeeded: number;
  failed: number;
  outputFiles: number;
  durationMs: number;
}

export interface JobCompletePayload {
  status: 'completed' | 'cancelled';
  summary: JobSummary;
  failures: JobFailure[];
  note: string | null;
}
