export type ResizeMode = 'fixed' | 'width' | 'height';
export type FitMode = 'contain' | 'cover' | 'fill';
export type OutputFormat = 'jpeg' | 'webp' | 'png' | 'avif';

export interface ResizeSettings {
  mode: ResizeMode;
  width: number;
  height: number;
  fit: FitMode;
  withoutEnlargement: boolean;
}

export interface JpegSettings {
  enabled: boolean;
  quality: number;
  background: string;
}

export interface QualityFormatSettings {
  enabled: boolean;
  quality: number;
}

export interface PngSettings {
  enabled: boolean;
  compressionLevel: number;
}

export interface OutputSettings {
  jpeg: JpegSettings;
  webp: QualityFormatSettings;
  png: PngSettings;
  avif: QualityFormatSettings;
}

export interface JobDraft {
  inputDir: string | null;
  outputDir: string | null;
  preserveFolderStructure: boolean;
  includeParentFolderName: boolean;
  resize: ResizeSettings;
  formats: OutputSettings;
}

export interface HealthResponse {
  ok: true;
  service: string;
  version: string;
}
