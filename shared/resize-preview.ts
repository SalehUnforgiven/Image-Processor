import { DIMENSION_MAX, DIMENSION_MIN } from './constants';
import type { ResizeSettings } from './types';

export interface ResizePreview {
  width: number;
  height: number;
}

function isTargetDimension(value: number): boolean {
  return Number.isInteger(value) && value >= DIMENSION_MIN && value <= DIMENSION_MAX;
}

function isSourceDimension(value: number): boolean {
  return Number.isInteger(value) && value >= 1;
}

function scaled(source: number, across: number, along: number): number {
  return Math.max(1, Math.round((source * across) / along));
}

// Fixed "contain" matches Sharp's inside fit: the whole image stays inside the
// box, aspect ratio is preserved, and the file is not padded out to the box.
// Cover and fill match Sharp's cover and fill fits, including withoutEnlargement.
export function previewOutputSize(
  sourceWidth: number,
  sourceHeight: number,
  resize: ResizeSettings,
): ResizePreview | null {
  if (!isSourceDimension(sourceWidth) || !isSourceDimension(sourceHeight)) return null;

  if (resize.mode === 'width') {
    if (!isTargetDimension(resize.width)) return null;
    if (resize.withoutEnlargement && sourceWidth <= resize.width) {
      return { width: sourceWidth, height: sourceHeight };
    }
    return { width: resize.width, height: scaled(sourceHeight, resize.width, sourceWidth) };
  }

  if (resize.mode === 'height') {
    if (!isTargetDimension(resize.height)) return null;
    if (resize.withoutEnlargement && sourceHeight <= resize.height) {
      return { width: sourceWidth, height: sourceHeight };
    }
    return { width: scaled(sourceWidth, resize.height, sourceHeight), height: resize.height };
  }

  if (resize.mode !== 'fixed') return null;
  if (!isTargetDimension(resize.width) || !isTargetDimension(resize.height)) return null;
  if (resize.fit !== 'contain' && resize.fit !== 'cover' && resize.fit !== 'fill') return null;

  if (resize.fit === 'fill') {
    if (resize.withoutEnlargement) {
      return {
        width: Math.min(sourceWidth, resize.width),
        height: Math.min(sourceHeight, resize.height),
      };
    }
    return { width: resize.width, height: resize.height };
  }

  const scaleW = resize.width / sourceWidth;
  const scaleH = resize.height / sourceHeight;

  if (resize.fit === 'cover') {
    if (resize.withoutEnlargement && Math.max(scaleW, scaleH) > 1) {
      return {
        width: Math.min(sourceWidth, resize.width),
        height: Math.min(sourceHeight, resize.height),
      };
    }
    if (scaleW >= scaleH) {
      return { width: resize.width, height: Math.min(resize.height, scaled(sourceHeight, resize.width, sourceWidth)) };
    }
    return { width: Math.min(resize.width, scaled(sourceWidth, resize.height, sourceHeight)), height: resize.height };
  }

  if (resize.withoutEnlargement && scaleW >= 1 && scaleH >= 1) {
    return { width: sourceWidth, height: sourceHeight };
  }
  if (scaleW <= scaleH) {
    return { width: resize.width, height: scaled(sourceHeight, resize.width, sourceWidth) };
  }
  return { width: scaled(sourceWidth, resize.height, sourceHeight), height: resize.height };
}
