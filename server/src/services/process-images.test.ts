import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import sharp from 'sharp';
import { createDefaultJobDraft } from '../../../shared/defaults';
import type { JobRequest } from '../../../shared/job';
import { previewOutputSize } from '../../../shared/resize-preview';
import type { OutputSettings } from '../../../shared/types';
import { ScanPathError } from '../scan-errors';
import { processImages } from './process-images';

sharp.cache(false);

async function writeSample(file: string): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  await sharp({ create: { width: 8, height: 4, channels: 3, background: { r: 10, g: 20, b: 30 } } })
    .png()
    .toFile(file);
}

function jobRequest(
  inputDir: string,
  outputDir: string,
  options: { prefix: boolean; preserve?: boolean; formats?: { jpeg?: boolean; webp?: boolean } },
): JobRequest {
  const draft = createDefaultJobDraft();
  draft.resize = { mode: 'width', width: 4, height: 1080, fit: 'contain', withoutEnlargement: false };
  const formats: OutputSettings = {
    ...draft.formats,
    jpeg: { ...draft.formats.jpeg, enabled: options.formats?.jpeg ?? true },
    webp: { ...draft.formats.webp, enabled: options.formats?.webp ?? false },
  };
  return {
    inputDir,
    outputDir,
    preserveFolderStructure: options.preserve ?? true,
    includeParentFolderName: options.prefix,
    processingMode: draft.processingMode,
    crop: draft.crop,
    resize: draft.resize,
    formats,
  };
}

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

test('writes a resized image, skips a corrupt file, and does not modify the source', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'image-processor-job-'));
  const input = path.join(root, 'input');
  const output = path.join(root, 'output');
  const source = path.join(input, 'nested', 'wide.jpg');
  const broken = path.join(input, 'broken.jpg');
  try {
    await mkdir(path.dirname(source), { recursive: true });
    await sharp({ create: { width: 160, height: 90, channels: 3, background: { r: 20, g: 40, b: 60 } } })
      .jpeg()
      .toFile(source);
    await writeFile(broken, 'this is not a jpeg');
    const beforeSource = createHash('sha256').update(await readFile(source)).digest('hex');
    const beforeBroken = createHash('sha256').update(await readFile(broken)).digest('hex');
    const draft = createDefaultJobDraft();
    draft.resize = { mode: 'width', width: 80, height: 1080, fit: 'contain', withoutEnlargement: false };
    const request: JobRequest = {
      inputDir: input,
      outputDir: output,
      preserveFolderStructure: true,
      includeParentFolderName: false,
      processingMode: draft.processingMode,
      crop: draft.crop,
      resize: draft.resize,
      formats: draft.formats,
    };

    const result = await processImages(request);
    const outputFile = path.join(output, 'nested', 'wide.jpg');
    const metadata = await sharp(outputFile).metadata();
    const preview = previewOutputSize(160, 90, draft.resize);

    assert.equal(result.status, 'completed');
    assert.equal(result.summary.succeeded, 1);
    assert.equal(result.summary.failed, 0);
    assert.equal(result.summary.outputFiles, 1);
    assert.ok((await stat(outputFile)).size > 0);
    assert.equal(metadata.format, 'jpeg');
    assert.equal(metadata.width, preview?.width);
    assert.equal(metadata.height, preview?.height);
    assert.equal(metadata.width, 80);
    assert.equal(metadata.height, 45);
    await assert.rejects(stat(path.join(output, 'broken.jpg')));
    assert.equal(createHash('sha256').update(await readFile(source)).digest('hex'), beforeSource);
    assert.equal(createHash('sha256').update(await readFile(broken)).digest('hex'), beforeBroken);
  } finally {
    await removeTemp(root);
  }
});

test('prefixes Saleh/01.png with its immediate parent', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'image-processor-prefix-saleh-'));
  const input = path.join(root, 'Input');
  const output = path.join(root, 'Output');
  try {
    await writeSample(path.join(input, 'Saleh', '01.png'));
    const result = await processImages(jobRequest(input, output, { prefix: true }));
    assert.equal(result.summary.succeeded, 1);
    assert.equal(result.summary.outputFiles, 1);
    assert.equal((await sharp(path.join(output, 'Saleh', 'Saleh-01.jpg')).metadata()).format, 'jpeg');
    await assert.rejects(stat(path.join(output, 'Saleh-01.jpg')));
    await assert.rejects(stat(path.join(output, 'Input-01.jpg')));
    await assert.rejects(stat(path.join(output, 'Saleh', '01.jpg')));
  } finally {
    await removeTemp(root);
  }
});

test('prefixes Arad/02.png with its immediate parent', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'image-processor-prefix-arad-'));
  const input = path.join(root, 'Input');
  const output = path.join(root, 'Output');
  try {
    await writeSample(path.join(input, 'Arad', '02.png'));
    const result = await processImages(jobRequest(input, output, { prefix: true }));
    assert.equal(result.summary.succeeded, 1);
    assert.equal(result.summary.outputFiles, 1);
    assert.equal((await sharp(path.join(output, 'Arad', 'Arad-02.jpg')).metadata()).format, 'jpeg');
    await assert.rejects(stat(path.join(output, 'Arad', '02.jpg')));
    await assert.rejects(stat(path.join(output, 'Input-02.jpg')));
  } finally {
    await removeTemp(root);
  }
});

test('keeps the original filename when the parent prefix is disabled', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'image-processor-prefix-off-'));
  const input = path.join(root, 'Saleh');
  const output = path.join(root, 'output');
  try {
    await writeSample(path.join(input, '01.png'));
    await writeSample(path.join(input, 'Portraits', '01.png'));
    const result = await processImages(jobRequest(input, output, { prefix: false }));
    assert.equal(result.summary.succeeded, 2);
    assert.equal(result.summary.outputFiles, 2);
    assert.equal((await sharp(path.join(output, '01.jpg')).metadata()).format, 'jpeg');
    assert.equal((await sharp(path.join(output, 'Portraits', '01.jpg')).metadata()).format, 'jpeg');
    await assert.rejects(stat(path.join(output, 'Saleh-01.jpg')));
    await assert.rejects(stat(path.join(output, 'Portraits', 'Portraits-01.jpg')));
  } finally {
    await removeTemp(root);
  }
});

test('prefixes Portraits/Saleh/01.png with Saleh and keeps both folders', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'image-processor-prefix-nested-'));
  const input = path.join(root, 'Input');
  const output = path.join(root, 'Output');
  try {
    await writeSample(path.join(input, 'Portraits', 'Saleh', '01.png'));
    const result = await processImages(jobRequest(input, output, { prefix: true }));
    assert.equal(result.summary.succeeded, 1);
    assert.equal(result.summary.outputFiles, 1);
    assert.equal((await sharp(path.join(output, 'Portraits', 'Saleh', 'Saleh-01.jpg')).metadata()).format, 'jpeg');
    await assert.rejects(stat(path.join(output, 'Portraits', 'Saleh-01.jpg')));
    await assert.rejects(stat(path.join(output, 'Portraits', 'Portraits-01.jpg')));
    await assert.rejects(stat(path.join(output, 'Saleh', 'Saleh-01.jpg')));
    await assert.rejects(stat(path.join(output, 'Input-01.jpg')));
  } finally {
    await removeTemp(root);
  }
});

test('does not prefix an image stored directly in the input root', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'image-processor-prefix-root-'));
  const input = path.join(root, 'Input');
  const output = path.join(root, 'Output');
  try {
    await writeSample(path.join(input, '01.png'));
    const result = await processImages(jobRequest(input, output, { prefix: true }));
    assert.equal(result.summary.succeeded, 1);
    assert.equal(result.summary.outputFiles, 1);
    assert.equal((await sharp(path.join(output, '01.jpg')).metadata()).format, 'jpeg');
    await assert.rejects(stat(path.join(output, 'Input-01.jpg')));
  } finally {
    await removeTemp(root);
  }
});

test('adds a numeric suffix when prefixed filenames collide', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'image-processor-prefix-collision-'));
  const input = path.join(root, 'Input');
  const output = path.join(root, 'Output');
  const existing = path.join(output, 'Saleh-01.jpg');
  try {
    await writeSample(path.join(input, 'Saleh', '01.png'));
    await writeSample(path.join(input, 'Extra', 'Saleh', '01.png'));
    await mkdir(output, { recursive: true });
    await writeFile(existing, 'keep-existing');
    const result = await processImages(jobRequest(input, output, { prefix: true, preserve: false }));
    assert.equal(result.summary.succeeded, 2);
    assert.equal(result.summary.outputFiles, 2);
    assert.equal(await readFile(existing, 'utf8'), 'keep-existing');
    assert.equal((await sharp(path.join(output, 'Saleh-01-2.jpg')).metadata()).format, 'jpeg');
    assert.equal((await sharp(path.join(output, 'Saleh-01-3.jpg')).metadata()).format, 'jpeg');
    const names = await readdir(output);
    assert.deepEqual(names.sort(), ['Saleh-01-2.jpg', 'Saleh-01-3.jpg', 'Saleh-01.jpg']);
  } finally {
    await removeTemp(root);
  }
});

test('removes partial format files when a later format fails and keeps older files', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'image-processor-partial-'));
  const input = path.join(root, 'Saleh');
  const output = path.join(root, 'output');
  const existing = path.join(output, '02.jpg');
  const kept = path.join(output, 'keep.txt');
  const prototype = sharp.prototype as unknown as { webp: (options?: unknown) => sharp.Sharp };
  const original = prototype.webp;
  let webpCalls = 0;
  prototype.webp = function failLater(this: sharp.Sharp, options?: unknown): sharp.Sharp {
    webpCalls += 1;
    if (webpCalls > 1) throw new Error('webp encoder failed');
    return original.call(this, options);
  };
  try {
    await writeSample(path.join(input, '01.png'));
    await writeSample(path.join(input, '02.png'));
    await mkdir(output, { recursive: true });
    await writeFile(existing, 'keep-existing');
    await writeFile(kept, 'keep-note');
    const request = jobRequest(input, output, { prefix: true, formats: { jpeg: true, webp: true } });
    const result = await processImages(request);

    assert.equal(result.status, 'completed');
    assert.equal(result.summary.succeeded, 1);
    assert.equal(result.summary.failed, 1);
    assert.equal(result.summary.outputFiles, 2);
    assert.equal(result.failures.length, 1);
    assert.equal(result.failures[0]?.relativePath, '02.png');
    assert.equal((await sharp(path.join(output, '01.jpg')).metadata()).format, 'jpeg');
    assert.equal((await sharp(path.join(output, '01.webp')).metadata()).format, 'webp');
    await assert.rejects(stat(path.join(output, '02-2.jpg')));
    await assert.rejects(stat(path.join(output, '02.webp')));
    await assert.rejects(stat(path.join(output, '02-2.webp')));
    await assert.rejects(stat(path.join(output, 'Saleh-01.jpg')));
    assert.equal(await readFile(existing, 'utf8'), 'keep-existing');
    assert.equal(await readFile(kept, 'utf8'), 'keep-note');
    assert.equal(webpCalls, 2);
  } finally {
    prototype.webp = original;
    await removeTemp(root);
  }
});

test('refuses to write when the output folder is inside the input folder', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'image-processor-job-overlap-'));
  const input = path.join(root, 'input');
  const output = path.join(input, 'out');
  try {
    await mkdir(input, { recursive: true });
    const draft = createDefaultJobDraft();
    await assert.rejects(
      processImages({
        inputDir: input,
        outputDir: output,
        preserveFolderStructure: true,
        includeParentFolderName: false,
        processingMode: draft.processingMode,
        crop: draft.crop,
        resize: draft.resize,
        formats: draft.formats,
      }),
      (error: unknown) => error instanceof ScanPathError,
    );
  } finally {
    await removeTemp(root);
  }
});
