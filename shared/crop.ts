import { DIMENSION_MAX, DIMENSION_MIN, RATIO_MAX } from './constants';
import type { AspectPreset, CropAnchor, CropSettings, ProcessingMode, ResizeSettings } from './types';

export type AxisPlace = 'start' | 'center' | 'end';

export interface AnchorPlacement {
  label: string;
  x: AxisPlace;
  y: AxisPlace;
}

export interface CropRectangle {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface CropPreview {
  sourceWidth: number;
  sourceHeight: number;
  crop: CropRectangle;
  outputWidth: number;
  outputHeight: number;
  retainedArea: number;
  upscaling: boolean;
  skipped: boolean;
  skipReason: string | null;
}

export const CROP_ANCHORS: Record<CropAnchor, AnchorPlacement> = {
  'top-left': { label: 'Top Left', x: 'start', y: 'start' },
  'top-center': { label: 'Top Center', x: 'center', y: 'start' },
  'top-right': { label: 'Top Right', x: 'end', y: 'start' },
  'center-left': { label: 'Center Left', x: 'start', y: 'center' },
  center: { label: 'Center', x: 'center', y: 'center' },
  'center-right': { label: 'Center Right', x: 'end', y: 'center' },
  'bottom-left': { label: 'Bottom Left', x: 'start', y: 'end' },
  'bottom-center': { label: 'Bottom Center', x: 'center', y: 'end' },
  'bottom-right': { label: 'Bottom Right', x: 'end', y: 'end' },
};

export const CROP_ANCHOR_ORDER: readonly CropAnchor[] = [
  'top-left',
  'top-center',
  'top-right',
  'center-left',
  'center',
  'center-right',
  'bottom-left',
  'bottom-center',
  'bottom-right',
];

export const ASPECT_PRESETS: Record<
  Exclude<AspectPreset, 'custom'>,
  { title: string; detail: string; width: number; height: number }
> = {
  '1:1': { title: '1:1', detail: 'Square', width: 1, height: 1 },
  '4:5': { title: '4:5', detail: 'Portrait', width: 4, height: 5 },
  '4:3': { title: '4:3', detail: 'Standard', width: 4, height: 3 },
  '3:2': { title: '3:2', detail: 'Photo', width: 3, height: 2 },
  '16:9': { title: '16:9', detail: 'Landscape', width: 16, height: 9 },
  '9:16': { title: '9:16', detail: 'Story', width: 9, height: 16 },
  '21:9': { title: '21:9', detail: 'Wide', width: 21, height: 9 },
};

export const ASPECT_PRESET_ORDER: readonly AspectPreset[] = [
  '1:1',
  '4:5',
  '4:3',
  '3:2',
  '16:9',
  '9:16',
  '21:9',
  'custom',
];

export function isProcessingMode(value: unknown): value is ProcessingMode {
  return value === 'resize' || value === 'crop' || value === 'crop-resize';
}

export function isCropAnchor(value: unknown): value is CropAnchor {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(CROP_ANCHORS, value);
}

export function isAspectPreset(value: unknown): value is AspectPreset {
  return typeof value === 'string' && (ASPECT_PRESET_ORDER as readonly string[]).includes(value);
}

export function isPositiveRatio(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= RATIO_MAX;
}

export function isTargetDimension(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= DIMENSION_MIN && value <= DIMENSION_MAX;
}

function isSourceDimension(value: number): boolean {
  return Number.isInteger(value) && value >= 1;
}

// Half-pixel values round away from zero, matching Math.round for positive numbers.
function divideRound(length: number, numerator: number, denominator: number): number {
  const product = length * numerator;
  if (Number.isSafeInteger(product) && Number.isSafeInteger(denominator) && denominator > 0) {
    const quotient = Math.trunc(product / denominator);
    const remainder = product % denominator;
    return remainder * 2 >= denominator ? quotient + 1 : quotient;
  }
  return Math.round(product / denominator);
}

function roundedLength(length: number, numerator: number, denominator: number, limit: number): number {
  const rounded = divideRound(length, numerator, denominator);
  if (!Number.isFinite(rounded)) return 1;
  return Math.min(limit, Math.max(1, rounded));
}

function sourceIsWider(
  sourceWidth: number,
  sourceHeight: number,
  ratioWidth: number,
  ratioHeight: number,
): boolean {
  const left = sourceWidth * ratioHeight;
  const right = sourceHeight * ratioWidth;
  if (Number.isFinite(left) && Number.isFinite(right)) return left > right;
  return sourceWidth / sourceHeight > ratioWidth / ratioHeight;
}

function offsetFor(extra: number, place: AxisPlace): number {
  if (extra <= 0 || place === 'start') return 0;
  if (place === 'end') return extra;
  return Math.floor(extra / 2);
}

export function resolveAspectRatio(
  processingMode: 'crop' | 'crop-resize',
  resize: ResizeSettings,
  crop: CropSettings,
): { width: number; height: number } | null {
  if (processingMode === 'crop-resize') {
    if (!isTargetDimension(resize.width) || !isTargetDimension(resize.height)) return null;
    return { width: resize.width, height: resize.height };
  }
  if (!isAspectPreset(crop.preset) || !isCropAnchor(crop.anchor)) return null;
  if (crop.preset === 'custom') {
    if (!isPositiveRatio(crop.ratioWidth) || !isPositiveRatio(crop.ratioHeight)) return null;
    return { width: crop.ratioWidth, height: crop.ratioHeight };
  }
  const preset = ASPECT_PRESETS[crop.preset];
  return { width: preset.width, height: preset.height };
}

// Largest integer rectangle inside the source whose aspect matches the requested
// ratio after rounding to whole pixels. One side stays flush with the source.
export function calculateCropRectangle(
  sourceWidth: number,
  sourceHeight: number,
  ratioWidth: number,
  ratioHeight: number,
  anchor: CropAnchor,
): CropRectangle | null {
  if (!isSourceDimension(sourceWidth) || !isSourceDimension(sourceHeight)) return null;
  if (!isPositiveRatio(ratioWidth) || !isPositiveRatio(ratioHeight)) return null;
  if (!isCropAnchor(anchor)) return null;

  const wider = sourceIsWider(sourceWidth, sourceHeight, ratioWidth, ratioHeight);
  const width = wider
    ? roundedLength(sourceHeight, ratioWidth, ratioHeight, sourceWidth)
    : sourceWidth;
  const height = wider
    ? sourceHeight
    : roundedLength(sourceWidth, ratioHeight, ratioWidth, sourceHeight);
  const place = CROP_ANCHORS[anchor];
  const left = offsetFor(sourceWidth - width, place.x);
  const top = offsetFor(sourceHeight - height, place.y);
  if (left < 0 || top < 0 || left + width > sourceWidth || top + height > sourceHeight) return null;
  return { left, top, width, height };
}

export function upscaleSkipReason(
  cropWidth: number,
  cropHeight: number,
  targetWidth: number,
  targetHeight: number,
): string {
  return `Skipped because upscaling is disabled. The cropped image is ${cropWidth}×${cropHeight} and the target is ${targetWidth}×${targetHeight}.`;
}

export function upscaleWarning(
  cropWidth: number,
  cropHeight: number,
  targetWidth: number,
  targetHeight: number,
): string {
  return `This image will be upscaled from ${cropWidth}×${cropHeight} to ${targetWidth}×${targetHeight}.`;
}

export function previewCrop(
  sourceWidth: number,
  sourceHeight: number,
  processingMode: 'crop' | 'crop-resize',
  resize: ResizeSettings,
  crop: CropSettings,
): CropPreview | null {
  if (!isCropAnchor(crop.anchor)) return null;
  const ratio = resolveAspectRatio(processingMode, resize, crop);
  if (ratio === null) return null;
  const rectangle = calculateCropRectangle(sourceWidth, sourceHeight, ratio.width, ratio.height, crop.anchor);
  if (rectangle === null) return null;

  const outputWidth = processingMode === 'crop-resize' ? resize.width : rectangle.width;
  const outputHeight = processingMode === 'crop-resize' ? resize.height : rectangle.height;
  const upscaling = outputWidth > rectangle.width || outputHeight > rectangle.height;
  const skipped = processingMode === 'crop-resize' && resize.withoutEnlargement && upscaling;
  return {
    sourceWidth,
    sourceHeight,
    crop: rectangle,
    outputWidth,
    outputHeight,
    retainedArea: (rectangle.width * rectangle.height) / (sourceWidth * sourceHeight),
    upscaling,
    skipped,
    skipReason: skipped ? upscaleSkipReason(rectangle.width, rectangle.height, outputWidth, outputHeight) : null,
  };
}
