import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import sharp from 'sharp';
import { createDefaultJobDraft } from '../../../shared/defaults';
import type { JobRequest } from '../../../shared/job';
import { previewOutputSize } from '../../../shared/resize-preview';
import type { FitMode, OutputFormat, ResizeSettings } from '../../../shared/types';
import { processImages, type ProcessImagesResult } from './process-images';

sharp.cache(false);

const SOURCE_WIDTH = 64;
const SOURCE_HEIGHT = 16;

interface RawImage {
  width: number;
  height: number;
  channels: number;
  data: Buffer;
}

interface EncoderPrototype {
  jpeg: (this: sharp.Sharp, options?: Record<string, unknown>) => sharp.Sharp;
  webp: (this: sharp.Sharp, options?: Record<string, unknown>) => sharp.Sharp;
  png: (this: sharp.Sharp, options?: Record<string, unknown>) => sharp.Sharp;
  avif: (this: sharp.Sharp, options?: Record<string, unknown>) => sharp.Sharp;
}

const FORMATS: Array<{ id: OutputFormat; extension: string; sharpFormat: string }> = [
  { id: 'jpeg', extension: '.jpg', sharpFormat: 'jpeg' },
  { id: 'webp', extension: '.webp', sharpFormat: 'webp' },
  { id: 'png', extension: '.png', sharpFormat: 'png' },
  { id: 'avif', extension: '.avif', sharpFormat: 'avif' },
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

function requestFor(inputDir: string, outputDir: string, resize: ResizeSettings, format: OutputFormat, tuning?: {
  jpegQuality?: number;
  jpegBackground?: string;
  webpQuality?: number;
  avifQuality?: number;
  pngCompression?: number;
}): JobRequest {
  const draft = createDefaultJobDraft();
  return {
    inputDir,
    outputDir,
    preserveFolderStructure: true,
    includeParentFolderName: false,
    processingMode: draft.processingMode,
    crop: draft.crop,
    resize,
    formats: {
      jpeg: {
        ...draft.formats.jpeg,
        enabled: format === 'jpeg',
        quality: tuning?.jpegQuality ?? draft.formats.jpeg.quality,
        background: tuning?.jpegBackground ?? draft.formats.jpeg.background,
      },
      webp: { ...draft.formats.webp, enabled: format === 'webp', quality: tuning?.webpQuality ?? draft.formats.webp.quality },
      png: {
        ...draft.formats.png,
        enabled: format === 'png',
        compressionLevel: tuning?.pngCompression ?? draft.formats.png.compressionLevel,
      },
      avif: { ...draft.formats.avif, enabled: format === 'avif', quality: tuning?.avifQuality ?? draft.formats.avif.quality },
    },
  };
}

async function writeRawPng(file: string, width: number, height: number, channels: 3 | 4, paint: (x: number, y: number) => number[]): Promise<void> {
  const data = Buffer.alloc(width * height * channels);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const pixel = paint(x, y);
      pixel.forEach((value, index) => {
        data[(y * width + x) * channels + index] = value;
      });
    }
  }
  await mkdir(path.dirname(file), { recursive: true });
  await sharp(data, { raw: { width, height, channels } }).png().toFile(file);
}

async function readRaw(file: string): Promise<RawImage> {
  const { data, info } = await sharp(file).raw().toBuffer({ resolveWithObject: true });
  assert.ok(info.width > 0 && info.height > 0);
  assert.equal(data.length, info.width * info.height * info.channels);
  return { width: info.width, height: info.height, channels: info.channels, data };
}

function pixel(image: RawImage, x: number, y: number): number[] {
  const offset = (y * image.width + x) * image.channels;
  return Array.from(image.data.subarray(offset, offset + image.channels));
}

function assertNear(actual: number[], expected: number[], tolerance: number): void {
  assert.equal(actual.length, expected.length);
  for (let index = 0; index < expected.length; index += 1) {
    const actualValue = actual[index] ?? 0;
    const expectedValue = expected[index] ?? 0;
    assert.ok(
      Math.abs(actualValue - expectedValue) <= tolerance,
      `pixel ${actual.join(',')} is outside ${expected.join(',')} ±${tolerance}`,
    );
  }
}

async function encoderFailure(source: string, format: OutputFormat): Promise<string> {
  try {
    const pipeline = sharp(source);
    if (format === 'jpeg') await pipeline.jpeg().toBuffer();
    else if (format === 'webp') await pipeline.webp().toBuffer();
    else if (format === 'png') await pipeline.png().toBuffer();
    else await pipeline.avif().toBuffer();
    return 'the job reported a failure without an encoder error';
  } catch (error) {
    return error instanceof Error ? error.message : 'the encoder failed';
  }
}

async function requireOutput(source: string, format: OutputFormat, result: ProcessImagesResult, outputFile: string): Promise<void> {
  if (result.summary.failed > 0 || result.summary.outputFiles !== 1) {
    const detail = await encoderFailure(source, format);
    assert.fail(`${format.toUpperCase()} output was not written. ${detail}`);
  }
  const file = await stat(outputFile);
  assert.ok(file.size > 0);
  assert.equal(path.extname(outputFile), FORMATS.find((entry) => entry.id === format)?.extension);
}

test('writes a JPEG file Sharp can reopen at the resized dimensions', async () => {
  await assertFormatOutput('jpeg');
});

test('writes a WebP file Sharp can reopen at the resized dimensions', async () => {
  await assertFormatOutput('webp');
});

test('writes a PNG file Sharp can reopen at the resized dimensions', async () => {
  await assertFormatOutput('png');
});

test('writes an AVIF file Sharp can reopen at the resized dimensions', async () => {
  await assertFormatOutput('avif');
});

async function assertFormatOutput(format: OutputFormat): Promise<void> {
  const root = await mkdtemp(path.join(tmpdir(), `image-processor-${format}-`));
  const input = path.join(root, 'input');
  const output = path.join(root, 'output');
  const source = path.join(input, 'photo.png');
  const spec = FORMATS.find((entry) => entry.id === format);
  if (!spec) throw new Error(`Missing format specification for ${format}.`);
  const resize: ResizeSettings = { mode: 'width', width: 32, height: 1080, fit: 'contain', withoutEnlargement: false };
  try {
    await writeRawPng(source, SOURCE_WIDTH, SOURCE_HEIGHT, 3, (x) => (x < 8 ? [255, 0, 0] : [0, 0, 255]));
    const result = await processImages(requestFor(input, output, resize, format));
    const outputFile = path.join(output, `photo${spec.extension}`);
    await requireOutput(source, format, result, outputFile);
    const metadata = await sharp(outputFile).metadata();
    const raw = await readRaw(outputFile);
    const preview = previewOutputSize(SOURCE_WIDTH, SOURCE_HEIGHT, resize);
    if (format === 'avif') {
      assert.equal(metadata.format, 'heif');
      assert.equal(metadata.compression, 'av1');
    } else {
      assert.equal(metadata.format, spec.sharpFormat);
    }
    assert.equal(metadata.width, 32);
    assert.equal(metadata.height, 8);
    assert.deepEqual(preview, { width: 32, height: 8 });
    assert.equal(raw.width, metadata.width);
    assert.equal(raw.height, metadata.height);
  } finally {
    await removeTemp(root);
  }
}

test('flattens JPEG transparency onto the configured background and keeps alpha in the other formats', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'image-processor-alpha-'));
  const input = path.join(root, 'input');
  const output = path.join(root, 'output');
  const source = path.join(input, 'glass.png');
  const width = 32;
  const height = 16;
  try {
    await writeRawPng(source, width, height, 4, (x) => (x < width / 2 ? [0, 180, 0, 255] : [0, 0, 0, 0]));
    const resize: ResizeSettings = { mode: 'width', width, height: 1080, fit: 'contain', withoutEnlargement: false };

    await processImages(requestFor(input, output, resize, 'jpeg', { jpegQuality: 100, jpegBackground: '#ff00aa' }));
    const jpeg = await readRaw(path.join(output, 'glass.jpg'));
    const jpegMetadata = await sharp(path.join(output, 'glass.jpg')).metadata();
    assert.equal(jpegMetadata.format, 'jpeg');
    assert.notEqual(jpegMetadata.hasAlpha, true);
    assert.equal(jpeg.channels, 3);
    assert.equal(jpeg.width, width);
    assert.equal(jpeg.height, height);
    assertNear(pixel(jpeg, 4, 8), [0, 180, 0], 8);
    assertNear(pixel(jpeg, 24, 8), [255, 0, 170], 8);

    await rm(path.join(output, 'glass.jpg'), { force: true });
    for (const format of ['webp', 'png', 'avif'] as const) {
      const result = await processImages(requestFor(input, output, resize, format, { webpQuality: 100, avifQuality: 100 }));
      const extension = FORMATS.find((entry) => entry.id === format)?.extension ?? '';
      const outputFile = path.join(output, `glass${extension}`);
      await requireOutput(source, format, result, outputFile);
      const metadata = await sharp(outputFile).metadata();
      const raw = await readRaw(outputFile);
      assert.equal(metadata.hasAlpha, true, `${format} output has no alpha channel`);
      assert.equal(raw.channels, 4);
      assert.equal(raw.width, width);
      assert.equal(raw.height, height);
      const opaque = pixel(raw, 4, 8);
      const clear = pixel(raw, 24, 8);
      assert.ok((opaque[3] ?? 0) >= 250, `${format} opaque alpha is ${opaque[3] ?? 0}`);
      assert.ok((clear[3] ?? 0) <= 5, `${format} transparent alpha is ${clear[3] ?? 0}`);
      await rm(outputFile, { force: true });
    }
  } finally {
    await removeTemp(root);
  }
});

test('writes contain, cover, and fill dimensions without letterboxing contain', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'image-processor-fit-'));
  const input = path.join(root, 'input');
  const output = path.join(root, 'output');
  const source = path.join(input, 'wide.png');
  const box = { width: 32, height: 32 };
  try {
    await writeRawPng(source, SOURCE_WIDTH, SOURCE_HEIGHT, 3, (x) => (x < 8 ? [255, 0, 0] : [0, 0, 255]));
    const cases: Array<{ fit: FitMode; width: number; height: number; left: number[]; right: number[] }> = [
      { fit: 'contain', width: 32, height: 8, left: [255, 0, 0], right: [0, 0, 255] },
      { fit: 'cover', width: 32, height: 32, left: [0, 0, 255], right: [0, 0, 255] },
      { fit: 'fill', width: 32, height: 32, left: [255, 0, 0], right: [0, 0, 255] },
    ];
    for (const entry of cases) {
      const resize: ResizeSettings = { mode: 'fixed', ...box, fit: entry.fit, withoutEnlargement: false };
      const result = await processImages(requestFor(input, output, resize, 'png'));
      const outputFile = path.join(output, 'wide.png');
      await requireOutput(source, 'png', result, outputFile);
      const raw = await readRaw(outputFile);
      const preview = previewOutputSize(SOURCE_WIDTH, SOURCE_HEIGHT, resize);
      assert.deepEqual(preview, { width: entry.width, height: entry.height });
      assert.equal(raw.width, entry.width);
      assert.equal(raw.height, entry.height);
      assert.deepEqual(pixel(raw, 0, 0).slice(0, 3), entry.left);
      assert.deepEqual(pixel(raw, raw.width - 1, 0).slice(0, 3), entry.right);
      await rm(outputFile, { force: true });
    }
  } finally {
    await removeTemp(root);
  }
});

test('preserves aspect ratio for width-only and height-only resizing', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'image-processor-axis-'));
  const input = path.join(root, 'input');
  const output = path.join(root, 'output');
  const source = path.join(input, 'wide.png');
  try {
    await writeRawPng(source, SOURCE_WIDTH, SOURCE_HEIGHT, 3, (x) => (x < 8 ? [255, 0, 0] : [0, 0, 255]));
    const widthOnly: ResizeSettings = { mode: 'width', width: 32, height: 32, fit: 'cover', withoutEnlargement: false };
    const heightOnly: ResizeSettings = { mode: 'height', width: 32, height: 8, fit: 'fill', withoutEnlargement: false };
    for (const resize of [widthOnly, heightOnly]) {
      const result = await processImages(requestFor(input, output, resize, 'png'));
      const outputFile = path.join(output, 'wide.png');
      await requireOutput(source, 'png', result, outputFile);
      const raw = await readRaw(outputFile);
      assert.deepEqual(previewOutputSize(SOURCE_WIDTH, SOURCE_HEIGHT, resize), { width: 32, height: 8 });
      assert.equal(raw.width, 32);
      assert.equal(raw.height, 8);
      assert.deepEqual(pixel(raw, 0, 0).slice(0, 3), [255, 0, 0]);
      assert.deepEqual(pixel(raw, raw.width - 1, 0).slice(0, 3), [0, 0, 255]);
      await rm(outputFile, { force: true });
    }
  } finally {
    await removeTemp(root);
  }
});

test('keeps smaller images unchanged when upscaling is disabled and enlarges them when it is enabled', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'image-processor-upscale-'));
  const input = path.join(root, 'input');
  const output = path.join(root, 'output');
  const source = path.join(input, 'small.png');
  const sourceWidth = 16;
  const sourceHeight = 8;
  try {
    await writeRawPng(source, sourceWidth, sourceHeight, 3, () => [20, 40, 60]);
    const cases: Array<{ resize: ResizeSettings; width: number; height: number }> = [
      { resize: { mode: 'width', width: 64, height: 64, fit: 'contain', withoutEnlargement: true }, width: 16, height: 8 },
      { resize: { mode: 'width', width: 64, height: 64, fit: 'contain', withoutEnlargement: false }, width: 64, height: 32 },
      { resize: { mode: 'fixed', width: 64, height: 64, fit: 'contain', withoutEnlargement: true }, width: 16, height: 8 },
      { resize: { mode: 'fixed', width: 64, height: 64, fit: 'contain', withoutEnlargement: false }, width: 64, height: 32 },
    ];
    for (const entry of cases) {
      const result = await processImages(requestFor(input, output, entry.resize, 'png'));
      const outputFile = path.join(output, 'small.png');
      await requireOutput(source, 'png', result, outputFile);
      const metadata = await sharp(outputFile).metadata();
      assert.deepEqual(previewOutputSize(sourceWidth, sourceHeight, entry.resize), { width: entry.width, height: entry.height });
      assert.equal(metadata.width, entry.width);
      assert.equal(metadata.height, entry.height);
      const raw = await readRaw(outputFile);
      assert.equal(raw.data.length, entry.width * entry.height * raw.channels);
      await rm(outputFile, { force: true });
    }
  } finally {
    await removeTemp(root);
  }
});

test('passes JPEG, WebP, AVIF quality and PNG compression to the encoders', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'image-processor-encoder-'));
  const input = path.join(root, 'input');
  const output = path.join(root, 'output');
  const source = path.join(input, 'photo.png');
  const prototype = sharp.prototype as unknown as EncoderPrototype;
  const original = {
    jpeg: prototype.jpeg,
    webp: prototype.webp,
    png: prototype.png,
    avif: prototype.avif,
  };
  const calls: { jpeg: unknown[]; webp: unknown[]; png: unknown[]; avif: unknown[] } = {
    jpeg: [],
    webp: [],
    png: [],
    avif: [],
  };
  prototype.jpeg = function jpeg(this: sharp.Sharp, options?: Record<string, unknown>) {
    calls.jpeg.push(options);
    return original.jpeg.call(this, options);
  };
  prototype.webp = function webp(this: sharp.Sharp, options?: Record<string, unknown>) {
    calls.webp.push(options);
    return original.webp.call(this, options);
  };
  prototype.png = function png(this: sharp.Sharp, options?: Record<string, unknown>) {
    calls.png.push(options);
    return original.png.call(this, options);
  };
  prototype.avif = function avif(this: sharp.Sharp, options?: Record<string, unknown>) {
    calls.avif.push(options);
    return original.avif.call(this, options);
  };
  const resize: ResizeSettings = { mode: 'width', width: 32, height: 16, fit: 'contain', withoutEnlargement: false };
  try {
    await writeRawPng(source, SOURCE_WIDTH, SOURCE_HEIGHT, 3, () => [10, 20, 30]);
    const expectations: Array<{ format: OutputFormat; key: keyof typeof calls; options: Record<string, unknown> }> = [
      { format: 'jpeg', key: 'jpeg', options: { quality: 73 } },
      { format: 'webp', key: 'webp', options: { quality: 61 } },
      { format: 'png', key: 'png', options: { compressionLevel: 2 } },
      { format: 'avif', key: 'avif', options: { quality: 44 } },
    ];
    for (const entry of expectations) {
      const before = calls[entry.key].length;
      const result = await processImages(
        requestFor(input, output, resize, entry.format, {
          jpegQuality: 73,
          webpQuality: 61,
          avifQuality: 44,
          pngCompression: 2,
        }),
      );
      const extension = FORMATS.find((item) => item.id === entry.format)?.extension ?? '';
      await requireOutput(source, entry.format, result, path.join(output, `photo${extension}`));
      const recorded = calls[entry.key].slice(before);
      assert.ok(
        recorded.some((options) => JSON.stringify(options) === JSON.stringify(entry.options)),
        `${entry.format} encoder was called with ${JSON.stringify(recorded)}, expected ${JSON.stringify(entry.options)}`,
      );
      await rm(path.join(output, `photo${extension}`), { force: true });
    }
  } finally {
    prototype.jpeg = original.jpeg;
    prototype.webp = original.webp;
    prototype.png = original.png;
    prototype.avif = original.avif;
    await removeTemp(root);
  }
});
