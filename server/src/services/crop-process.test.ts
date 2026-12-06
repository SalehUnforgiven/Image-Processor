import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import sharp from 'sharp';
import { calculateCropRectangle, CROP_ANCHOR_ORDER, previewCrop } from '../../../shared/crop';
import { createDefaultJobDraft } from '../../../shared/defaults';
import type { JobRequest } from '../../../shared/job';
import { previewOutputSize } from '../../../shared/resize-preview';
import type { CropAnchor, CropSettings, OutputFormat, ResizeSettings } from '../../../shared/types';
import { ScanPathError } from '../scan-errors';
import { effectiveDimensions } from './scan-images';
import { processImages } from './process-images';

sharp.cache(false);

interface RawImage {
  width: number;
  height: number;
  channels: number;
  data: Buffer;
}

const COLORS = [
  [255, 0, 0],
  [0, 255, 0],
  [0, 0, 255],
  [255, 255, 0],
  [255, 0, 255],
  [0, 255, 255],
  [255, 128, 0],
  [0, 128, 255],
  [128, 0, 255],
];

async function removeTemp(target: string): Promise<void> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    try {
      await rm(target, { recursive: true, force: true });
      return;
    } catch (error) {
      lastError = error;
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== 'EBUSY' && code !== 'EPERM' && code !== 'ENOTEMPTY') throw error;
      await new Promise((resolve) => setTimeout(resolve, 40 * (attempt + 1)));
    }
  }
  throw lastError;
}

function paintBuffer(width: number, height: number, channels: 3 | 4, paint: (x: number, y: number) => number[]): Buffer {
  const data = Buffer.alloc(width * height * channels);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const pixel = paint(x, y);
      pixel.forEach((value, index) => {
        data[(y * width + x) * channels + index] = value;
      });
    }
  }
  return data;
}

async function writeRawPng(file: string, width: number, height: number, channels: 3 | 4, paint: (x: number, y: number) => number[]): Promise<Buffer> {
  const data = paintBuffer(width, height, channels, paint);
  await mkdir(path.dirname(file), { recursive: true });
  await sharp(data, { raw: { width, height, channels } }).png().toFile(file);
  return data;
}

async function readRaw(file: string): Promise<RawImage> {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, channels: info.channels, data };
}

function sample(data: Buffer, width: number, channels: number, x: number, y: number): number[] {
  const offset = (y * width + x) * channels;
  return Array.from(data.subarray(offset, offset + channels));
}

function requestFor(
  inputDir: string,
  outputDir: string,
  mode: JobRequest['processingMode'],
  resize: ResizeSettings,
  crop: CropSettings,
  formats: OutputFormat[] = ['png'],
  options: { preserve?: boolean; prefix?: boolean; background?: string } = {},
): JobRequest {
  const draft = createDefaultJobDraft();
  return {
    inputDir,
    outputDir,
    preserveFolderStructure: options.preserve ?? true,
    includeParentFolderName: options.prefix ?? false,
    processingMode: mode,
    crop,
    resize,
    formats: {
      jpeg: { ...draft.formats.jpeg, enabled: formats.includes('jpeg'), quality: 100, background: options.background ?? '#ff00aa' },
      webp: { ...draft.formats.webp, enabled: formats.includes('webp'), quality: 100 },
      png: { ...draft.formats.png, enabled: formats.includes('png'), compressionLevel: 0 },
      avif: { ...draft.formats.avif, enabled: formats.includes('avif'), quality: 100 },
    },
  };
}

function squareCrop(anchor: CropAnchor = 'center'): CropSettings {
  return { preset: '1:1', ratioWidth: 1, ratioHeight: 1, anchor };
}

test('crops square regions from landscape and portrait images without resizing', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'image-processor-crop-square-'));
  const input = path.join(root, 'input');
  const output = path.join(root, 'output');
  try {
    await writeRawPng(path.join(input, 'land.png'), 40, 30, 3, (x) => (x < 5 ? [255, 0, 0] : [0, 0, 255]));
    await writeRawPng(path.join(input, 'port.png'), 30, 40, 3, (_x, y) => (y < 5 ? [255, 0, 0] : [0, 0, 255]));
    const resize: ResizeSettings = { mode: 'fixed', width: 8, height: 8, fit: 'fill', withoutEnlargement: true };
    const result = await processImages(requestFor(input, output, 'crop', resize, squareCrop('center')));
    assert.equal(result.summary.succeeded, 2);
    assert.equal(result.summary.failed, 0);
    for (const [name, sourceWidth, sourceHeight] of [
      ['land.png', 40, 30],
      ['port.png', 30, 40],
    ] as const) {
      const preview = previewCrop(sourceWidth, sourceHeight, 'crop', resize, squareCrop('center'));
      const metadata = await sharp(path.join(output, name)).metadata();
      assert.equal(metadata.width, 30);
      assert.equal(metadata.height, 30);
      assert.equal(metadata.width, preview?.outputWidth);
      assert.equal(metadata.height, preview?.outputHeight);
    }
    const landscape = await readRaw(path.join(output, 'land.png'));
    assert.deepEqual(sample(landscape.data, landscape.width, landscape.channels, 0, 0).slice(0, 3), [0, 0, 255]);
  } finally {
    await removeTemp(root);
  }
});

test('leaves an image unchanged when it already matches the ratio', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'image-processor-crop-match-'));
  const input = path.join(root, 'input');
  const output = path.join(root, 'output');
  try {
    const source = paintBuffer(40, 30, 3, (x, y) => (x === 0 && y === 0 ? [255, 0, 0] : [0, 0, 255]));
    await mkdir(input, { recursive: true });
    await sharp(source, { raw: { width: 40, height: 30, channels: 3 } }).png().toFile(path.join(input, 'wide.png'));
    const resize: ResizeSettings = { mode: 'width', width: 10, height: 10, fit: 'contain', withoutEnlargement: true };
    const settings: CropSettings = { preset: '4:3', ratioWidth: 1, ratioHeight: 1, anchor: 'bottom-right' };
    await processImages(requestFor(input, output, 'crop', resize, settings));
    const raw = await readRaw(path.join(output, 'wide.png'));
    const preview = previewCrop(40, 30, 'crop', resize, settings);
    assert.equal(raw.width, 40);
    assert.equal(raw.height, 30);
    assert.deepEqual(preview?.crop, { left: 0, top: 0, width: 40, height: 30 });
    assert.deepEqual(sample(raw.data, raw.width, raw.channels, 0, 0).slice(0, 3), [255, 0, 0]);
    assert.deepEqual(sample(raw.data, raw.width, raw.channels, 39, 29).slice(0, 3), [0, 0, 255]);
  } finally {
    await removeTemp(root);
  }
});

test('extracts the colored region for every crop anchor', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'image-processor-crop-anchor-'));
  const input = path.join(root, 'input');
  const output = path.join(root, 'output');
  const width = 90;
  const height = 90;
  const source = paintBuffer(width, height, 3, (x, y) => {
    const column = Math.min(2, Math.floor(x / 30));
    const row = Math.min(2, Math.floor(y / 30));
    return COLORS[row * 3 + column] ?? [0, 0, 0];
  });
  try {
    await mkdir(input, { recursive: true });
    await sharp(source, { raw: { width, height, channels: 3 } }).png().toFile(path.join(input, 'grid.png'));
    const resize: ResizeSettings = { mode: 'fixed', width: 10, height: 10, fit: 'contain', withoutEnlargement: true };
    const cases: Array<{ ratioWidth: number; ratioHeight: number }> = [
      { ratioWidth: 1, ratioHeight: 3 },
      { ratioWidth: 3, ratioHeight: 1 },
    ];
    for (const ratio of cases) {
      for (const anchor of CROP_ANCHOR_ORDER) {
        const settings: CropSettings = { preset: 'custom', ...ratio, anchor };
        const plan = calculateCropRectangle(width, height, ratio.ratioWidth, ratio.ratioHeight, anchor);
        assert.ok(plan);
        const result = await processImages(requestFor(input, output, 'crop', resize, settings));
        assert.equal(result.summary.failed, 0, anchor);
        const raw = await readRaw(path.join(output, 'grid.png'));
        assert.equal(raw.width, plan.width);
        assert.equal(raw.height, plan.height);
        const corners = [
          [0, 0],
          [raw.width - 1, 0],
          [0, raw.height - 1],
          [raw.width - 1, raw.height - 1],
        ];
        for (const [x, y] of corners) {
          const actual = sample(raw.data, raw.width, raw.channels, x ?? 0, y ?? 0).slice(0, 3);
          const expected = sample(source, width, 3, (x ?? 0) + plan.left, (y ?? 0) + plan.top);
          assert.deepEqual(actual, expected, `${anchor} ${ratio.ratioWidth}:${ratio.ratioHeight} ${x},${y}`);
        }
        await rm(path.join(output, 'grid.png'), { force: true });
      }
    }
  } finally {
    await removeTemp(root);
  }
});

test('crops a custom ratio, an odd source, and a very small image', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'image-processor-crop-edge-'));
  const input = path.join(root, 'input');
  const output = path.join(root, 'output');
  const resize: ResizeSettings = { mode: 'fixed', width: 4, height: 4, fit: 'fill', withoutEnlargement: true };
  try {
    await writeRawPng(path.join(input, 'custom.png'), 40, 30, 3, () => [10, 20, 30]);
    await writeRawPng(path.join(input, 'odd.png'), 15, 9, 3, (x) => (x < 3 ? [255, 255, 255] : [0, 0, 0]));
    await writeRawPng(path.join(input, 'tiny.png'), 1, 1, 3, () => [7, 8, 9]);
    const custom: CropSettings = { preset: 'custom', ratioWidth: 2, ratioHeight: 1, anchor: 'center' };
    const square = squareCrop('center');
    await processImages(requestFor(input, output, 'crop', resize, custom));
    const customRaw = await readRaw(path.join(output, 'custom.png'));
    const customPlan = previewCrop(40, 30, 'crop', resize, custom);
    assert.equal(customRaw.width, customPlan?.outputWidth);
    assert.equal(customRaw.height, customPlan?.outputHeight);
    assert.equal(customRaw.width, 40);
    assert.equal(customRaw.height, 20);

    await rm(output, { recursive: true, force: true });
    await rm(path.join(input, 'custom.png'), { force: true });
    await processImages(requestFor(input, output, 'crop', resize, square));
    const odd = await sharp(path.join(output, 'odd.png')).metadata();
    const oddPlan = previewCrop(15, 9, 'crop', resize, square);
    assert.equal(odd.width, 9);
    assert.equal(odd.height, 9);
    assert.equal(odd.width, oddPlan?.outputWidth);
    const oddRaw = await readRaw(path.join(output, 'odd.png'));
    assert.deepEqual(sample(oddRaw.data, oddRaw.width, oddRaw.channels, 0, 0).slice(0, 3), [0, 0, 0]);
    const tiny = await sharp(path.join(output, 'tiny.png')).metadata();
    assert.equal(tiny.width, 1);
    assert.equal(tiny.height, 1);
  } finally {
    await removeTemp(root);
  }
});

test('rejects invalid crop settings before reading the folders', async () => {
  const resize: ResizeSettings = { mode: 'fixed', width: 8, height: 8, fit: 'contain', withoutEnlargement: true };
  await assert.rejects(
    processImages(
      requestFor('C:\\missing-input', 'C:\\missing-output', 'crop', resize, {
        preset: 'custom',
        ratioWidth: 0,
        ratioHeight: 1,
        anchor: 'center',
      }),
    ),
    (error: unknown) => error instanceof ScanPathError,
  );
  await assert.rejects(
    processImages(
      requestFor('C:\\missing-input', 'C:\\missing-output', 'crop-resize', { ...resize, width: 0 }, squareCrop()),
    ),
    (error: unknown) => error instanceof ScanPathError,
  );
});

test('writes exact Crop & Resize dimensions and skips images that would be upscaled', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'image-processor-crop-resize-'));
  const input = path.join(root, 'input');
  const output = path.join(root, 'output');
  try {
    await writeRawPng(path.join(input, 'wide.png'), 40, 30, 3, (x) => (x < 5 ? [255, 0, 0] : [0, 0, 255]));
    await writeRawPng(path.join(input, 'small.png'), 16, 8, 3, () => [20, 40, 60]);
    const exact: ResizeSettings = { mode: 'width', width: 10, height: 10, fit: 'contain', withoutEnlargement: true };
    const blocked = await processImages(requestFor(input, output, 'crop-resize', exact, squareCrop('center')));
    assert.equal(blocked.summary.succeeded, 1);
    assert.equal(blocked.summary.failed, 1);
    assert.equal(blocked.summary.outputFiles, 1);
    const wide = await sharp(path.join(output, 'wide.png')).metadata();
    const widePlan = previewCrop(40, 30, 'crop-resize', exact, squareCrop('center'));
    assert.equal(wide.width, 10);
    assert.equal(wide.height, 10);
    assert.equal(wide.width, widePlan?.outputWidth);
    assert.equal(wide.height, widePlan?.outputHeight);
    assert.equal(widePlan?.skipped, false);
    const wideRaw = await readRaw(path.join(output, 'wide.png'));
    assert.deepEqual(sample(wideRaw.data, wideRaw.width, wideRaw.channels, 0, 0).slice(0, 3), [0, 0, 255]);
    assert.equal(blocked.failures[0]?.relativePath, 'small.png');
    assert.match(blocked.failures[0]?.error ?? '', /upscaling is disabled/);
    await assert.rejects(stat(path.join(output, 'small.png')));

    await rm(path.join(output, 'wide.png'), { force: true });
    const enlarged: ResizeSettings = { ...exact, withoutEnlargement: false };
    const allowed = await processImages(
      requestFor(input, output, 'crop-resize', enlarged, squareCrop('center'), ['png']),
    );
    assert.equal(allowed.summary.succeeded, 2);
    assert.equal(allowed.summary.failed, 0);
    const small = await sharp(path.join(output, 'small.png')).metadata();
    const smallPlan = previewCrop(16, 8, 'crop-resize', enlarged, squareCrop('center'));
    assert.equal(small.width, 10);
    assert.equal(small.height, 10);
    assert.equal(smallPlan?.upscaling, true);
    assert.equal(smallPlan?.skipped, false);
  } finally {
    await removeTemp(root);
  }
});

test('crops an EXIF-rotated image in oriented coordinates', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'image-processor-crop-exif-'));
  const input = path.join(root, 'input');
  const output = path.join(root, 'output');
  const storedWidth = 8;
  const storedHeight = 4;
  try {
    const data = paintBuffer(storedWidth, storedHeight, 3, (x) => (x < 4 ? [255, 0, 0] : [0, 0, 255]));
    await mkdir(input, { recursive: true });
    await sharp(data, { raw: { width: storedWidth, height: storedHeight, channels: 3 } })
      .jpeg({ quality: 100 })
      .withMetadata({ orientation: 6 })
      .toFile(path.join(input, 'turned.jpg'));
    const metadata = await sharp(path.join(input, 'turned.jpg')).metadata();
    const oriented = effectiveDimensions(metadata);
    assert.equal(oriented.width, 4);
    assert.equal(oriented.height, 8);
    const rotated = await sharp(path.join(input, 'turned.jpg')).rotate().ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    assert.equal(rotated.info.width, oriented.width);
    assert.equal(rotated.info.height, oriented.height);
    const settings = squareCrop('center');
    const resize: ResizeSettings = { mode: 'fixed', width: 2, height: 2, fit: 'contain', withoutEnlargement: true };
    const plan = previewCrop(oriented.width ?? 0, oriented.height ?? 0, 'crop', resize, settings);
    assert.ok(plan);
    await processImages(requestFor(input, output, 'crop', resize, settings, ['png']));
    const raw = await readRaw(path.join(output, 'turned.png'));
    assert.equal(raw.width, plan.outputWidth);
    assert.equal(raw.height, plan.outputHeight);
    assert.equal(raw.width, 4);
    assert.equal(raw.height, 4);
    for (let y = 0; y < raw.height; y += 1) {
      for (let x = 0; x < raw.width; x += 1) {
        const actual: number[] = sample(raw.data, raw.width, raw.channels, x, y).slice(0, 3);
        const expected: number[] = sample(rotated.data, rotated.info.width, rotated.info.channels, plan.crop.left + x, plan.crop.top + y).slice(0, 3);
        assert.deepEqual(actual, expected, `${x},${y}`);
      }
    }
  } finally {
    await removeTemp(root);
  }
});

test('keeps transparency for cropped PNG and WebP and flattens JPEG', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'image-processor-crop-alpha-'));
  const input = path.join(root, 'input');
  const output = path.join(root, 'output');
  const resize: ResizeSettings = { mode: 'fixed', width: 8, height: 8, fit: 'contain', withoutEnlargement: true };
  try {
    const pixels = paintBuffer(20, 10, 4, (x) => (x < 10 ? [0, 180, 0, 255] : [0, 0, 0, 0]));
    await mkdir(input, { recursive: true });
    await sharp(pixels, { raw: { width: 20, height: 10, channels: 4 } }).png().toFile(path.join(input, 'glass.png'));
    const right = squareCrop('center-right');
    await processImages(requestFor(input, output, 'crop', resize, right, ['png', 'jpeg'], { background: '#ff00aa' }));
    const png = await readRaw(path.join(output, 'glass.png'));
    const pngMetadata = await sharp(path.join(output, 'glass.png')).metadata();
    assert.equal(png.width, 10);
    assert.equal(png.height, 10);
    assert.equal(pngMetadata.hasAlpha, true);
    assert.ok((sample(png.data, png.width, png.channels, 5, 5)[3] ?? 255) <= 5);
    await rm(path.join(input, 'glass.png'), { force: true });
    await sharp(pixels, { raw: { width: 20, height: 10, channels: 4 } }).webp({ lossless: true }).toFile(path.join(input, 'glass.webp'));
    await processImages(requestFor(input, output, 'crop', resize, right, ['webp']));
    const webp = await readRaw(path.join(output, 'glass.webp'));
    const webpMetadata = await sharp(path.join(output, 'glass.webp')).metadata();
    assert.equal(webp.width, 10);
    assert.equal(webp.height, 10);
    assert.equal(webpMetadata.hasAlpha, true);
    assert.ok((sample(webp.data, webp.width, webp.channels, 5, 5)[3] ?? 255) <= 5);
    const jpeg = await readRaw(path.join(output, 'glass.jpg'));
    const jpegMetadata = await sharp(path.join(output, 'glass.jpg')).metadata();
    assert.equal(jpegMetadata.format, 'jpeg');
    assert.notEqual(jpegMetadata.hasAlpha, true);
    assert.equal(jpeg.width, 10);
    assert.equal(jpeg.height, 10);
    const pixel = sample(jpeg.data, jpeg.width, jpeg.channels, 5, 5);
    assert.ok(Math.abs((pixel[0] ?? 0) - 255) <= 8);
    assert.ok((pixel[1] ?? 0) <= 8);
    assert.ok(Math.abs((pixel[2] ?? 0) - 170) <= 12);
  } finally {
    await removeTemp(root);
  }
});

test('writes a cropped image in every output format and preserves batch naming', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'image-processor-crop-batch-'));
  const input = path.join(root, 'input', 'Saleh');
  const output = path.join(root, 'output');
  const resize: ResizeSettings = { mode: 'fixed', width: 12, height: 8, fit: 'cover', withoutEnlargement: false };
  const settings: CropSettings = { preset: '3:2', ratioWidth: 1, ratioHeight: 1, anchor: 'top-left' };
  try {
    await writeRawPng(path.join(input, '01.png'), 32, 16, 3, () => [4, 5, 6]);
    const result = await processImages(
      requestFor(path.join(root, 'input'), output, 'crop-resize', resize, settings, ['jpeg', 'webp', 'png', 'avif'], {
        preserve: true,
        prefix: true,
      }),
    );
    assert.equal(result.summary.succeeded, 1);
    assert.equal(result.summary.outputFiles, 4);
    const plan = previewCrop(32, 16, 'crop-resize', resize, settings);
    assert.equal(plan?.outputWidth, 12);
    assert.equal(plan?.outputHeight, 8);
    for (const extension of ['.jpg', '.webp', '.png', '.avif']) {
      const file = path.join(output, 'Saleh', `Saleh-01${extension}`);
      const metadata = await sharp(file).metadata();
      assert.equal(metadata.width, 12, extension);
      assert.equal(metadata.height, 8, extension);
    }
  } finally {
    await removeTemp(root);
  }
});

test('Resize Only still ignores crop settings and matches the resize preview', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'image-processor-crop-resize-only-'));
  const input = path.join(root, 'input');
  const output = path.join(root, 'output');
  const resize: ResizeSettings = { mode: 'fixed', width: 32, height: 32, fit: 'cover', withoutEnlargement: false };
  try {
    await writeRawPng(path.join(input, 'wide.png'), 64, 16, 3, (x) => (x < 8 ? [255, 0, 0] : [0, 0, 255]));
    const result = await processImages(
      requestFor(input, output, 'resize', resize, { preset: 'custom', ratioWidth: 0, ratioHeight: 0, anchor: 'center' }),
    );
    assert.equal(result.summary.succeeded, 1);
    const metadata = await sharp(path.join(output, 'wide.png')).metadata();
    const preview = previewOutputSize(64, 16, resize);
    assert.equal(metadata.width, preview?.width);
    assert.equal(metadata.height, preview?.height);
    assert.equal(metadata.width, 32);
    assert.equal(metadata.height, 32);
  } finally {
    await removeTemp(root);
  }
});
