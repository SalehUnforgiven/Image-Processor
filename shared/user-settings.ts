import {
  DEFAULT_HEIGHT,
  DEFAULT_WIDTH,
  DIMENSION_MAX,
  DIMENSION_MIN,
  PNG_COMPRESSION_MAX,
  PNG_COMPRESSION_MIN,
  QUALITY_MAX,
  QUALITY_MIN,
} from './constants';
import { isAspectPreset, isCropAnchor, isPositiveRatio, isProcessingMode, isTargetDimension } from './crop';
import { createDefaultCropSettings, createDefaultJobDraft } from './defaults';
import type { CropSettings, FitMode, JobDraft, OutputSettings, ProcessingMode, ResizeMode, ResizeSettings } from './types';
import { activeProcessingIsValid, processingSettingsAreValid } from './validate-job';

export const SETTINGS_VERSION = 1;
export const SETTINGS_FILE_NAME = 'settings.json';

const MAX_PATH_LENGTH = 4096;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isIntegerInRange(value: number, min: number, max: number): boolean {
  return Number.isInteger(value) && value >= min && value <= max;
}

function isStoredPath(value: string): boolean {
  if (value.length === 0 || value.length > MAX_PATH_LENGTH) return false;
  if (/[\u0000-\u001f]/.test(value)) return false;
  if (/^[A-Za-z]:[\\/]/.test(value)) return true;
  if (value.startsWith('\\\\') && value.length > 2) return true;
  return value.startsWith('/') && !value.startsWith('//');
}

function readInteger(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === 'number' && isIntegerInRange(value, min, max) ? value : fallback;
}

function readPath(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return isStoredPath(trimmed) ? trimmed : null;
}

function readMode(value: unknown, fallback: ResizeMode): ResizeMode {
  return value === 'fixed' || value === 'width' || value === 'height' ? value : fallback;
}

function readFit(value: unknown, fallback: FitMode): FitMode {
  return value === 'contain' || value === 'cover' || value === 'fill' ? value : fallback;
}

function readProcessingMode(value: unknown, fallback: ProcessingMode): ProcessingMode {
  return isProcessingMode(value) ? value : fallback;
}

function readCrop(value: unknown, fallback: CropSettings): CropSettings {
  if (!isRecord(value)) return fallback;
  return {
    preset: isAspectPreset(value.preset) ? value.preset : fallback.preset,
    ratioWidth: isPositiveRatio(value.ratioWidth) ? value.ratioWidth : fallback.ratioWidth,
    ratioHeight: isPositiveRatio(value.ratioHeight) ? value.ratioHeight : fallback.ratioHeight,
    anchor: isCropAnchor(value.anchor) ? value.anchor : fallback.anchor,
  };
}

function readBackground(value: unknown, fallback: string): string {
  return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value) ? value : fallback;
}

function coerceResize(value: unknown, fallback: ResizeSettings): ResizeSettings {
  if (!isRecord(value)) return fallback;
  return {
    mode: readMode(value.mode, fallback.mode),
    width: readInteger(value.width, DIMENSION_MIN, DIMENSION_MAX, fallback.width),
    height: readInteger(value.height, DIMENSION_MIN, DIMENSION_MAX, fallback.height),
    fit: readFit(value.fit, fallback.fit),
    withoutEnlargement:
      typeof value.withoutEnlargement === 'boolean' ? value.withoutEnlargement : fallback.withoutEnlargement,
  };
}

function coerceFormats(value: unknown, fallback: OutputSettings): OutputSettings {
  const jpeg = isRecord(value) && isRecord(value.jpeg) ? value.jpeg : null;
  const webp = isRecord(value) && isRecord(value.webp) ? value.webp : null;
  const png = isRecord(value) && isRecord(value.png) ? value.png : null;
  const avif = isRecord(value) && isRecord(value.avif) ? value.avif : null;
  return {
    jpeg: {
      enabled: jpeg !== null && typeof jpeg.enabled === 'boolean' ? jpeg.enabled : fallback.jpeg.enabled,
      quality: readInteger(jpeg?.quality, QUALITY_MIN, QUALITY_MAX, fallback.jpeg.quality),
      background: readBackground(jpeg?.background, fallback.jpeg.background),
    },
    webp: {
      enabled: webp !== null && typeof webp.enabled === 'boolean' ? webp.enabled : fallback.webp.enabled,
      quality: readInteger(webp?.quality, QUALITY_MIN, QUALITY_MAX, fallback.webp.quality),
    },
    png: {
      enabled: png !== null && typeof png.enabled === 'boolean' ? png.enabled : fallback.png.enabled,
      compressionLevel: readInteger(
        png?.compressionLevel,
        PNG_COMPRESSION_MIN,
        PNG_COMPRESSION_MAX,
        fallback.png.compressionLevel,
      ),
    },
    avif: {
      enabled: avif !== null && typeof avif.enabled === 'boolean' ? avif.enabled : fallback.avif.enabled,
      quality: readInteger(avif?.quality, QUALITY_MIN, QUALITY_MAX, fallback.avif.quality),
    },
  };
}

// Repairs individual fields. An unusable document should be rejected before this runs.
export function coerceJobDraft(value: unknown): JobDraft {
  const fallback = createDefaultJobDraft();
  if (!isRecord(value)) return fallback;
  return {
    inputDir: readPath(value.inputDir),
    outputDir: readPath(value.outputDir),
    preserveFolderStructure:
      typeof value.preserveFolderStructure === 'boolean'
        ? value.preserveFolderStructure
        : fallback.preserveFolderStructure,
    includeParentFolderName:
      typeof value.includeParentFolderName === 'boolean'
        ? value.includeParentFolderName
        : fallback.includeParentFolderName,
    processingMode: readProcessingMode(value.processingMode, fallback.processingMode),
    crop: readCrop(value.crop, fallback.crop),
    resize: coerceResize(value.resize, fallback.resize),
    formats: coerceFormats(value.formats, fallback.formats),
  };
}

// Unknown or outdated documents fall back entirely so stale shapes cannot leak through.
export function readStoredSettings(value: unknown): JobDraft {
  if (!isRecord(value) || value.version !== SETTINGS_VERSION) return createDefaultJobDraft();
  return coerceJobDraft(value);
}

function optionalPath(value: unknown): string | null | undefined {
  if (value === null) return null;
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return isStoredPath(trimmed) ? trimmed : undefined;
}

function formatsAreComplete(formats: OutputSettings): boolean {
  return (
    typeof formats.jpeg.enabled === 'boolean' &&
    isIntegerInRange(formats.jpeg.quality, QUALITY_MIN, QUALITY_MAX) &&
    /^#[0-9a-fA-F]{6}$/.test(formats.jpeg.background) &&
    typeof formats.webp.enabled === 'boolean' &&
    isIntegerInRange(formats.webp.quality, QUALITY_MIN, QUALITY_MAX) &&
    typeof formats.png.enabled === 'boolean' &&
    isIntegerInRange(formats.png.compressionLevel, PNG_COMPRESSION_MIN, PNG_COMPRESSION_MAX) &&
    typeof formats.avif.enabled === 'boolean' &&
    isIntegerInRange(formats.avif.quality, QUALITY_MIN, QUALITY_MAX)
  );
}

// Returns a draft safe to write, or null when the payload must not replace the saved file.
export function persistableSettings(value: unknown): JobDraft | null {
  if (!isRecord(value) || !isRecord(value.resize) || !isRecord(value.formats) || !isRecord(value.crop)) return null;
  if (!isProcessingMode(value.processingMode)) return null;
  const jpeg = value.formats.jpeg;
  const webp = value.formats.webp;
  const png = value.formats.png;
  const avif = value.formats.avif;
  if (!isRecord(jpeg) || !isRecord(webp) || !isRecord(png) || !isRecord(avif)) return null;
  if (typeof value.preserveFolderStructure !== 'boolean' || typeof value.includeParentFolderName !== 'boolean') {
    return null;
  }
  if (
    (value.resize.mode !== 'fixed' && value.resize.mode !== 'width' && value.resize.mode !== 'height') ||
    (value.resize.fit !== 'contain' && value.resize.fit !== 'cover' && value.resize.fit !== 'fill') ||
    typeof value.resize.withoutEnlargement !== 'boolean' ||
    typeof value.resize.width !== 'number' ||
    typeof value.resize.height !== 'number'
  ) {
    return null;
  }
  if (
    typeof jpeg.enabled !== 'boolean' ||
    typeof jpeg.quality !== 'number' ||
    typeof jpeg.background !== 'string' ||
    typeof webp.enabled !== 'boolean' ||
    typeof webp.quality !== 'number' ||
    typeof png.enabled !== 'boolean' ||
    typeof png.compressionLevel !== 'number' ||
    typeof avif.enabled !== 'boolean' ||
    typeof avif.quality !== 'number'
  ) {
    return null;
  }

  if (!isCropAnchor(value.crop.anchor) || !isAspectPreset(value.crop.preset)) return null;
  if (typeof value.crop.ratioWidth !== 'number' || typeof value.crop.ratioHeight !== 'number') return null;
  const customRatio = isPositiveRatio(value.crop.ratioWidth) && isPositiveRatio(value.crop.ratioHeight);
  if (value.crop.preset === 'custom' && !customRatio) return null;

  const inputDir = optionalPath(value.inputDir);
  const outputDir = optionalPath(value.outputDir);
  if (inputDir === undefined || outputDir === undefined) return null;

  const crop: CropSettings = {
    preset: value.crop.preset,
    ratioWidth: customRatio ? value.crop.ratioWidth : createDefaultCropSettings().ratioWidth,
    ratioHeight: customRatio ? value.crop.ratioHeight : createDefaultCropSettings().ratioHeight,
    anchor: value.crop.anchor,
  };
  const resize: ResizeSettings = {
    mode: value.resize.mode,
    width: value.resize.width,
    height: value.resize.height,
    fit: value.resize.fit,
    withoutEnlargement: value.resize.withoutEnlargement,
  };
  const formats: OutputSettings = {
    jpeg: { enabled: jpeg.enabled, quality: jpeg.quality, background: jpeg.background },
    webp: { enabled: webp.enabled, quality: webp.quality },
    png: { enabled: png.enabled, compressionLevel: png.compressionLevel },
    avif: { enabled: avif.enabled, quality: avif.quality },
  };
  if (!formatsAreComplete(formats) || !processingSettingsAreValid(resize, formats)) return null;
  if (!activeProcessingIsValid({ processingMode: value.processingMode, crop, resize })) return null;
  if (
    value.processingMode === 'crop-resize' &&
    (!isTargetDimension(resize.width) || !isTargetDimension(resize.height))
  ) {
    return null;
  }

  return {
    inputDir,
    outputDir,
    preserveFolderStructure: value.preserveFolderStructure,
    includeParentFolderName: value.includeParentFolderName,
    processingMode: value.processingMode,
    crop,
    resize: {
      ...resize,
      width: isIntegerInRange(resize.width, DIMENSION_MIN, DIMENSION_MAX) ? resize.width : DEFAULT_WIDTH,
      height: isIntegerInRange(resize.height, DIMENSION_MIN, DIMENSION_MAX) ? resize.height : DEFAULT_HEIGHT,
    },
    formats,
  };
}

export function serializeUserSettings(value: unknown): string | null {
  const draft = persistableSettings(value);
  if (draft === null) return null;
  const stored = {
    version: SETTINGS_VERSION,
    inputDir: draft.inputDir,
    outputDir: draft.outputDir,
    preserveFolderStructure: draft.preserveFolderStructure,
    includeParentFolderName: draft.includeParentFolderName,
    processingMode: draft.processingMode,
    crop: {
      preset: draft.crop.preset,
      ratioWidth: draft.crop.ratioWidth,
      ratioHeight: draft.crop.ratioHeight,
      anchor: draft.crop.anchor,
    },
    resize: {
      mode: draft.resize.mode,
      width: draft.resize.width,
      height: draft.resize.height,
      fit: draft.resize.fit,
      withoutEnlargement: draft.resize.withoutEnlargement,
    },
    formats: {
      jpeg: {
        enabled: draft.formats.jpeg.enabled,
        quality: draft.formats.jpeg.quality,
        background: draft.formats.jpeg.background,
      },
      webp: {
        enabled: draft.formats.webp.enabled,
        quality: draft.formats.webp.quality,
      },
      png: {
        enabled: draft.formats.png.enabled,
        compressionLevel: draft.formats.png.compressionLevel,
      },
      avif: {
        enabled: draft.formats.avif.enabled,
        quality: draft.formats.avif.quality,
      },
    },
  };
  return `${JSON.stringify(stored, null, 2)}\n`;
}
