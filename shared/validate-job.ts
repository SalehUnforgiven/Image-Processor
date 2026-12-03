import {
  DIMENSION_MAX,
  DIMENSION_MIN,
  PNG_COMPRESSION_MAX,
  PNG_COMPRESSION_MIN,
  QUALITY_MAX,
  QUALITY_MIN,
} from './constants';
import type { JobDraft, OutputSettings, ResizeSettings } from './types';

export interface JobCheck {
  id: string;
  label: string;
  ok: boolean;
}

// Form feedback only. The server must repeat path checks with Node's path APIs
// before it reads or writes any files.
function canonicalize(input: string): string {
  const parts: string[] = [];
  for (const part of input.trim().replace(/\\/g, '/').split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') {
      parts.pop();
      continue;
    }
    parts.push(part.toLowerCase());
  }
  return parts.join('/');
}

function pathsOverlap(leftPath: string, rightPath: string): boolean {
  const left = canonicalize(leftPath);
  const right = canonicalize(rightPath);
  if (left.length === 0 || right.length === 0) return false;
  return left === right || left.startsWith(`${right}/`) || right.startsWith(`${left}/`);
}

function isIntegerInRange(value: number, min: number, max: number): boolean {
  return Number.isInteger(value) && value >= min && value <= max;
}

function resizeIsValid(resize: ResizeSettings): boolean {
  const widthOk = isIntegerInRange(resize.width, DIMENSION_MIN, DIMENSION_MAX);
  const heightOk = isIntegerInRange(resize.height, DIMENSION_MIN, DIMENSION_MAX);
  const fitOk = resize.fit === 'contain' || resize.fit === 'cover' || resize.fit === 'fill';
  if (resize.mode === 'width') return widthOk;
  if (resize.mode === 'height') return heightOk;
  return widthOk && heightOk && fitOk;
}

function hasEnabledFormat(formats: OutputSettings): boolean {
  return formats.jpeg.enabled || formats.webp.enabled || formats.png.enabled || formats.avif.enabled;
}

function enabledFormatsAreValid(formats: OutputSettings): boolean {
  const backgroundOk = /^#[0-9a-fA-F]{6}$/.test(formats.jpeg.background);
  if (formats.jpeg.enabled) {
    if (!isIntegerInRange(formats.jpeg.quality, QUALITY_MIN, QUALITY_MAX) || !backgroundOk) return false;
  }
  if (formats.webp.enabled && !isIntegerInRange(formats.webp.quality, QUALITY_MIN, QUALITY_MAX)) return false;
  if (formats.avif.enabled && !isIntegerInRange(formats.avif.quality, QUALITY_MIN, QUALITY_MAX)) return false;
  if (
    formats.png.enabled &&
    !isIntegerInRange(formats.png.compressionLevel, PNG_COMPRESSION_MIN, PNG_COMPRESSION_MAX)
  ) {
    return false;
  }
  return true;
}

export type ScanPhase = 'idle' | 'scanning' | 'completed' | 'cancelled' | 'error';

export interface ProcessingReadiness {
  draft: JobDraft;
  inputReady: boolean;
  outputReady: boolean;
  inputError: string | null;
  outputError: string | null;
  scanPhase: ScanPhase;
  inspectedCount: number;
  scanInProgress: boolean;
  processing: boolean;
}

export function processingSettingsAreValid(resize: ResizeSettings, formats: OutputSettings): boolean {
  return resizeIsValid(resize) && hasEnabledFormat(formats) && enabledFormatsAreValid(formats);
}

export function canStartProcessing(state: ProcessingReadiness): boolean {
  if (state.processing || state.scanInProgress) return false;
  if (state.scanPhase !== 'completed' || state.inspectedCount < 1) return false;
  if (!state.inputReady || state.inputError !== null) return false;
  if (!state.outputReady || state.outputError !== null) return false;
  return assessJobDraft(state.draft).every((check) => check.ok);
}

export function startProcessingBlocker(state: ProcessingReadiness): string | null {
  if (canStartProcessing(state)) return null;
  if (state.processing) return 'A processing job is already running.';
  if (state.scanInProgress || state.scanPhase === 'scanning') return 'Wait for the scan to finish.';
  if (state.draft.inputDir === null) return 'Choose an input folder.';
  if (state.inputError !== null) return state.inputError;
  if (!state.inputReady) return 'Checking the input folder.';
  if (state.draft.outputDir === null) return 'Choose an output folder.';
  if (state.outputError !== null) return state.outputError;
  if (!state.outputReady) return 'Checking the output folder.';
  if (state.scanPhase === 'cancelled' || state.scanPhase === 'error' || state.scanPhase === 'idle') {
    return 'Scan the input folder before processing.';
  }
  if (state.inspectedCount < 1) return 'No valid images are available to process.';
  const failed = assessJobDraft(state.draft).find((check) => !check.ok);
  return failed === undefined ? 'Processing is not ready.' : failed.label;
}

export function assessJobDraft(draft: JobDraft): JobCheck[] {
  const separated =
    draft.inputDir !== null &&
    draft.outputDir !== null &&
    !pathsOverlap(draft.inputDir, draft.outputDir);

  return [
    { id: 'input', label: 'Input folder selected', ok: draft.inputDir !== null },
    { id: 'output', label: 'Output folder selected', ok: draft.outputDir !== null },
    { id: 'separated', label: 'Output folder is outside the input folder', ok: separated },
    { id: 'format', label: 'At least one output format selected', ok: hasEnabledFormat(draft.formats) },
    { id: 'size', label: 'Dimensions are within range', ok: resizeIsValid(draft.resize) },
    { id: 'quality', label: 'Quality settings are within range', ok: enabledFormatsAreValid(draft.formats) },
  ];
}
