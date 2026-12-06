export type ResizeMode = 'fixed' | 'width' | 'height';
export type FitMode = 'contain' | 'cover' | 'fill';
export type OutputFormat = 'jpeg' | 'webp' | 'png' | 'avif';
export type ProcessingMode = 'resize' | 'crop' | 'crop-resize';
export type CropAnchor =
  | 'top-left'
  | 'top-center'
  | 'top-right'
  | 'center-left'
  | 'center'
  | 'center-right'
  | 'bottom-left'
  | 'bottom-center'
  | 'bottom-right';
export type AspectPreset = '1:1' | '4:5' | '4:3' | '3:2' | '16:9' | '9:16' | '21:9' | 'custom';

export interface CropSettings {
  preset: AspectPreset;
  ratioWidth: number;
  ratioHeight: number;
  anchor: CropAnchor;
}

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
  processingMode: ProcessingMode;
  crop: CropSettings;
  resize: ResizeSettings;
  formats: OutputSettings;
}

export interface HealthResponse {
  ok: true;
  service: string;
  version: string;
}
