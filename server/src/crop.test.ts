import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ASPECT_PRESETS,
  ASPECT_PRESET_ORDER,
  calculateCropRectangle,
  CROP_ANCHORS,
  CROP_ANCHOR_ORDER,
  previewCrop,
  upscaleSkipReason,
} from '../../shared/crop';
import { createDefaultJobDraft } from '../../shared/defaults';
import type { CropAnchor, CropSettings, ResizeSettings } from '../../shared/types';
import { readStoredSettings } from '../../shared/user-settings';
import { canStartProcessing, type ProcessingReadiness } from '../../shared/validate-job';

function resize(overrides: Partial<ResizeSettings> = {}): ResizeSettings {
  return {
    mode: 'fixed',
    width: 1920,
    height: 1080,
    fit: 'contain',
    withoutEnlargement: true,
    ...overrides,
  };
}

function crop(overrides: Partial<CropSettings> = {}): CropSettings {
  return {
    preset: '1:1',
    ratioWidth: 1,
    ratioHeight: 1,
    anchor: 'center',
    ...overrides,
  };
}

function ready(draft = createDefaultJobDraft()): ProcessingReadiness {
  draft.inputDir = 'C:\\photos\\input';
  draft.outputDir = 'C:\\photos\\output';
  return {
    draft,
    inputReady: true,
    outputReady: true,
    inputError: null,
    outputError: null,
    scanPhase: 'completed',
    inspectedCount: 1,
    scanInProgress: false,
    processing: false,
  };
}

test('covers every crop anchor exactly once', () => {
  assert.equal(CROP_ANCHOR_ORDER.length, 9);
  assert.deepEqual(new Set(CROP_ANCHOR_ORDER), new Set(Object.keys(CROP_ANCHORS)));
  assert.equal(ASPECT_PRESET_ORDER.length, 8);
});

test('crops the largest matching rectangle for the documented examples', () => {
  const size = (width: number, height: number, preset: CropSettings['preset']): { width: number; height: number } => {
    const rectangle = calculateCropRectangle(width, height, ASPECT_PRESETS[preset === 'custom' ? '1:1' : preset].width, ASPECT_PRESETS[preset === 'custom' ? '1:1' : preset].height, 'center');
    assert.ok(rectangle);
    return { width: rectangle.width, height: rectangle.height };
  };
  assert.deepEqual(size(4000, 3000, '1:1'), { width: 3000, height: 3000 });
  assert.deepEqual(size(3000, 4000, '1:1'), { width: 3000, height: 3000 });
  assert.deepEqual(size(4000, 3000, '4:3'), { width: 4000, height: 3000 });
  assert.deepEqual(size(1920, 1080, '1:1'), { width: 1080, height: 1080 });
  assert.deepEqual(size(4000, 3000, '4:5'), { width: 2400, height: 3000 });
});

test('places all nine anchors inside the source', () => {
  const horizontal: Record<CropAnchor, { left: number; top: number }> = {
    'top-left': { left: 0, top: 0 },
    'top-center': { left: 30, top: 0 },
    'top-right': { left: 60, top: 0 },
    'center-left': { left: 0, top: 0 },
    center: { left: 30, top: 0 },
    'center-right': { left: 60, top: 0 },
    'bottom-left': { left: 0, top: 0 },
    'bottom-center': { left: 30, top: 0 },
    'bottom-right': { left: 60, top: 0 },
  };
  for (const anchor of CROP_ANCHOR_ORDER) {
    const rectangle = calculateCropRectangle(90, 30, 1, 1, anchor);
    assert.deepEqual(
      rectangle,
      { ...horizontal[anchor], width: 30, height: 30 },
      anchor,
    );
  }

  const vertical: Record<CropAnchor, { left: number; top: number }> = {
    'top-left': { left: 0, top: 0 },
    'top-center': { left: 0, top: 0 },
    'top-right': { left: 0, top: 0 },
    'center-left': { left: 0, top: 30 },
    center: { left: 0, top: 30 },
    'center-right': { left: 0, top: 30 },
    'bottom-left': { left: 0, top: 60 },
    'bottom-center': { left: 0, top: 60 },
    'bottom-right': { left: 0, top: 60 },
  };
  for (const anchor of CROP_ANCHOR_ORDER) {
    const rectangle = calculateCropRectangle(30, 90, 1, 1, anchor);
    assert.deepEqual(rectangle, { ...vertical[anchor], width: 30, height: 30 }, anchor);
  }
});

test('keeps a one-pixel remainder toward the end for center anchors', () => {
  assert.deepEqual(calculateCropRectangle(101, 100, 1, 1, 'center'), { left: 0, top: 0, width: 100, height: 100 });
  assert.deepEqual(calculateCropRectangle(101, 100, 1, 1, 'center-right'), { left: 1, top: 0, width: 100, height: 100 });
  assert.deepEqual(calculateCropRectangle(100, 101, 1, 1, 'center'), { left: 0, top: 0, width: 100, height: 100 });
  assert.deepEqual(calculateCropRectangle(100, 101, 1, 1, 'bottom-center'), { left: 0, top: 1, width: 100, height: 100 });
});

test('rounds odd sources and keeps very small images inside their bounds', () => {
  assert.deepEqual(calculateCropRectangle(7, 5, 16, 9, 'center'), { left: 0, top: 0, width: 7, height: 4 });
  assert.deepEqual(calculateCropRectangle(15, 9, 1, 1, 'center'), { left: 3, top: 0, width: 9, height: 9 });
  assert.deepEqual(calculateCropRectangle(1, 1, 16, 9, 'bottom-right'), { left: 0, top: 0, width: 1, height: 1 });
  assert.deepEqual(calculateCropRectangle(2, 1, 1, 1, 'center-right'), { left: 1, top: 0, width: 1, height: 1 });
  assert.deepEqual(calculateCropRectangle(5, 3, 2, 1, 'top-left'), { left: 0, top: 0, width: 5, height: 3 });
});

test('accepts custom ratios, including decimals', () => {
  const preset = calculateCropRectangle(4000, 3000, 4, 5, 'center');
  const custom = calculateCropRectangle(4000, 3000, 8, 10, 'center');
  assert.deepEqual(custom, preset);
  assert.deepEqual(calculateCropRectangle(100, 100, 2.5, 1, 'top-left'), { left: 0, top: 0, width: 100, height: 40 });
  const preview = previewCrop(4000, 3000, 'crop', resize(), crop({ preset: 'custom', ratioWidth: 4, ratioHeight: 5 }));
  assert.deepEqual(preview?.crop, { left: 800, top: 0, width: 2400, height: 3000 });
  assert.equal(preview?.outputWidth, 2400);
  assert.equal(preview?.outputHeight, 3000);
  assert.equal(preview?.retainedArea, 0.6);
  assert.equal(preview?.upscaling, false);
});

test('rejects invalid dimensions, ratios, and anchors', () => {
  assert.equal(calculateCropRectangle(0, 10, 1, 1, 'center'), null);
  assert.equal(calculateCropRectangle(10.5, 10, 1, 1, 'center'), null);
  assert.equal(calculateCropRectangle(-4, 10, 1, 1, 'center'), null);
  assert.equal(calculateCropRectangle(10, 10, 0, 1, 'center'), null);
  assert.equal(calculateCropRectangle(10, 10, -1, 1, 'center'), null);
  assert.equal(calculateCropRectangle(10, 10, Number.NaN, 1, 'center'), null);
  assert.equal(calculateCropRectangle(10, 10, Number.POSITIVE_INFINITY, 1, 'center'), null);
  assert.equal(calculateCropRectangle(10, 10, 1, 1, 'middle' as CropAnchor), null);
  assert.equal(previewCrop(10, 10, 'crop', resize(), crop({ preset: 'custom', ratioWidth: 0, ratioHeight: 1 })), null);
  assert.equal(previewCrop(10, 10, 'crop-resize', resize({ width: 0, height: 10 }), crop()), null);
  assert.equal(previewCrop(10, 10, 'crop-resize', resize({ width: 1.5, height: 10 }), crop()), null);
});

test('derives Crop & Resize from the target and skips when upscaling is disabled', () => {
  const exact = previewCrop(4000, 3000, 'crop-resize', resize({ width: 1080, height: 1080, withoutEnlargement: true }), crop());
  assert.deepEqual(exact?.crop, { left: 500, top: 0, width: 3000, height: 3000 });
  assert.equal(exact?.outputWidth, 1080);
  assert.equal(exact?.outputHeight, 1080);
  assert.equal(exact?.skipped, false);
  assert.equal(exact?.upscaling, false);

  const wide = previewCrop(4000, 3000, 'crop-resize', resize({ width: 1920, height: 1080, withoutEnlargement: false }), crop());
  assert.equal(wide?.outputWidth, 1920);
  assert.equal(wide?.outputHeight, 1080);
  assert.equal(wide?.upscaling, false);

  const portrait = previewCrop(3000, 4000, 'crop-resize', resize({ width: 1080, height: 1920, withoutEnlargement: true }), crop());
  assert.equal(portrait?.crop.width, 2250);
  assert.equal(portrait?.crop.height, 4000);
  assert.equal(portrait?.outputWidth, 1080);
  assert.equal(portrait?.outputHeight, 1920);
  assert.equal(portrait?.skipped, false);

  const blocked = previewCrop(100, 50, 'crop-resize', resize({ width: 80, height: 80, withoutEnlargement: true }), crop());
  assert.equal(blocked?.crop.width, 50);
  assert.equal(blocked?.crop.height, 50);
  assert.equal(blocked?.skipped, true);
  assert.equal(blocked?.skipReason, upscaleSkipReason(50, 50, 80, 80));

  const allowed = previewCrop(100, 50, 'crop-resize', resize({ width: 80, height: 80, withoutEnlargement: false }), crop());
  assert.equal(allowed?.skipped, false);
  assert.equal(allowed?.upscaling, true);
  assert.equal(allowed?.outputWidth, 80);
  assert.equal(allowed?.outputHeight, 80);
});

test('keeps an image that already matches the ratio and reports the retained area', () => {
  const matched = previewCrop(4000, 3000, 'crop', resize(), crop({ preset: '4:3' }));
  assert.deepEqual(matched?.crop, { left: 0, top: 0, width: 4000, height: 3000 });
  assert.equal(matched?.retainedArea, 1);
  const square = previewCrop(4000, 3000, 'crop', resize(), crop({ preset: '1:1', anchor: 'center-left' }));
  assert.equal(square?.crop.left, 0);
  assert.equal(square?.retainedArea, 0.75);
});

test('loads older settings as Resize Only with a centered square crop', () => {
  const loaded = readStoredSettings({
    version: 1,
    inputDir: 'C:\\photos\\input',
    outputDir: 'C:\\photos\\output',
    preserveFolderStructure: false,
    includeParentFolderName: true,
    resize: { mode: 'width', width: 800, height: 1080, fit: 'cover', withoutEnlargement: false },
    formats: createDefaultJobDraft().formats,
  });
  assert.equal(loaded.processingMode, 'resize');
  assert.equal(loaded.crop.preset, '1:1');
  assert.equal(loaded.crop.anchor, 'center');
  assert.equal(loaded.resize.mode, 'width');
  assert.equal(loaded.resize.width, 800);
  assert.equal(loaded.includeParentFolderName, true);
});

test('allows processing for a valid crop and blocks an invalid custom ratio', () => {
  const cropOnly = ready();
  cropOnly.draft.processingMode = 'crop';
  cropOnly.draft.crop = crop({ preset: '16:9', anchor: 'top-right' });
  assert.equal(canStartProcessing(cropOnly), true);

  const custom = ready();
  custom.draft.processingMode = 'crop';
  custom.draft.crop = crop({ preset: 'custom', ratioWidth: Number.NaN, ratioHeight: 1 });
  assert.equal(canStartProcessing(custom), false);

  const target = ready();
  target.draft.processingMode = 'crop-resize';
  target.draft.resize = resize({ width: 1080, height: 1080, withoutEnlargement: true });
  assert.equal(canStartProcessing(target), true);

  const huge = ready();
  huge.draft.processingMode = 'crop-resize';
  huge.draft.resize = resize({ width: 16001, height: 100 });
  assert.equal(canStartProcessing(huge), false);
});
