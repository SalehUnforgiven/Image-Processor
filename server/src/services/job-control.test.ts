import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import sharp from 'sharp';
import { createDefaultJobDraft } from '../../../shared/defaults';
import type { JobRequest } from '../../../shared/job';
import type { OutputFormat } from '../../../shared/types';
import { processImages } from './process-images';

sharp.cache(false);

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

async function writeSample(file: string): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  await sharp({ create: { width: 12, height: 8, channels: 3, background: { r: 10, g: 20, b: 30 } } })
    .png()
    .toFile(file);
}

function requestFor(inputDir: string, outputDir: string, formats: OutputFormat[]): JobRequest {
  const draft = createDefaultJobDraft();
  draft.resize = { mode: 'width', width: 6, height: 8, fit: 'contain', withoutEnlargement: false };
  return {
    inputDir,
    outputDir,
    preserveFolderStructure: true,
    includeParentFolderName: false,
    processingMode: draft.processingMode,
    crop: draft.crop,
    resize: draft.resize,
    formats: {
      jpeg: { ...draft.formats.jpeg, enabled: formats.includes('jpeg') },
      webp: { ...draft.formats.webp, enabled: formats.includes('webp') },
      png: { ...draft.formats.png, enabled: formats.includes('png') },
      avif: { ...draft.formats.avif, enabled: formats.includes('avif') },
    },
  };
}

async function assertNoEmptyFiles(directory: string): Promise<void> {
  const entries = await readdir(directory, { withFileTypes: true });
  for (const entry of entries) {
    const filePath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      await assertNoEmptyFiles(filePath);
      continue;
    }
    if (!entry.isFile()) continue;
    const info = await stat(filePath);
    assert.ok(info.size > 0, `${entry.name} is an empty reservation`);
    assert.equal(entry.name.includes('.partial'), false);
  }
}

test('cancels before any image is processed', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'image-processor-cancel-before-'));
  const input = path.join(root, 'input');
  const output = path.join(root, 'output');
  try {
    await writeSample(path.join(input, 'a.png'));
    const controller = new AbortController();
    controller.abort();
    const result = await processImages(requestFor(input, output, ['jpeg']), { signal: controller.signal });
    assert.equal(result.status, 'cancelled');
    assert.equal(result.summary.succeeded, 0);
    assert.equal(result.summary.failed, 0);
    assert.equal(result.summary.outputFiles, 0);
    assert.equal(result.failures.length, 0);
    assert.equal(result.note, 'Processing was cancelled.');
    await assert.rejects(stat(path.join(output, 'a.jpg')));
  } finally {
    await removeTemp(root);
  }
});

test('cancels a batch after the first image and does not start the rest', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'image-processor-cancel-batch-'));
  const input = path.join(root, 'input');
  const output = path.join(root, 'output');
  try {
    await writeSample(path.join(input, 'a.png'));
    await writeSample(path.join(input, 'b.png'));
    await writeSample(path.join(input, 'c.png'));
    const controller = new AbortController();
    const result = await processImages(requestFor(input, output, ['jpeg']), {
      signal: controller.signal,
      onProgress: (progress) => {
        if (progress.currentFile === 'b.png') controller.abort();
      },
    });
    assert.equal(result.status, 'cancelled');
    assert.equal(result.summary.succeeded, 1);
    assert.equal(result.summary.failed, 0);
    assert.equal(result.summary.outputFiles, 1);
    assert.equal(result.failures.length, 0);
    assert.ok((await stat(path.join(output, 'a.jpg'))).size > 0);
    await assert.rejects(stat(path.join(output, 'b.jpg')));
    await assert.rejects(stat(path.join(output, 'c.jpg')));
    await assertNoEmptyFiles(output);
  } finally {
    await removeTemp(root);
  }
});

test('removes the in-progress image when cancellation arrives during encoding', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'image-processor-cancel-partial-'));
  const input = path.join(root, 'input');
  const output = path.join(root, 'output');
  const prototype = sharp.prototype as unknown as {
    webp: (this: sharp.Sharp, options?: Record<string, unknown>) => sharp.Sharp;
  };
  const original = prototype.webp;
  const controller = new AbortController();
  let webpCalls = 0;
  prototype.webp = function webp(this: sharp.Sharp, options?: Record<string, unknown>) {
    webpCalls += 1;
    if (webpCalls === 2) controller.abort();
    return original.call(this, options);
  };
  try {
    await writeSample(path.join(input, 'a.png'));
    await writeSample(path.join(input, 'b.png'));
    const result = await processImages(requestFor(input, output, ['jpeg', 'webp']), { signal: controller.signal });
    assert.equal(result.status, 'cancelled');
    assert.equal(result.summary.succeeded, 1);
    assert.equal(result.summary.failed, 0);
    assert.equal(result.failures.length, 0);
    assert.ok((await stat(path.join(output, 'a.jpg'))).size > 0);
    assert.ok((await stat(path.join(output, 'a.webp'))).size > 0);
    await assert.rejects(stat(path.join(output, 'b.jpg')));
    await assert.rejects(stat(path.join(output, 'b.webp')));
    await assertNoEmptyFiles(output);
  } finally {
    prototype.webp = original;
    await removeTemp(root);
  }
});

test('removes a reserved file when encoding fails and keeps existing files', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'image-processor-encode-cleanup-'));
  const input = path.join(root, 'input');
  const output = path.join(root, 'output');
  const existing = path.join(output, 'keep.txt');
  const prototype = sharp.prototype as unknown as {
    webp: (this: sharp.Sharp, options?: Record<string, unknown>) => sharp.Sharp;
  };
  const original = prototype.webp;
  prototype.webp = function failWebp() {
    throw new Error('webp encoder failed');
  };
  try {
    await writeSample(path.join(input, 'photo.png'));
    await fs.mkdir(output, { recursive: true });
    await writeFile(existing, 'keep-existing');
    const result = await processImages(requestFor(input, output, ['jpeg', 'webp']));
    assert.equal(result.status, 'completed');
    assert.equal(result.summary.succeeded, 0);
    assert.equal(result.summary.failed, 1);
    assert.equal(result.summary.outputFiles, 0);
    await assert.rejects(stat(path.join(output, 'photo.jpg')));
    await assert.rejects(stat(path.join(output, 'photo.webp')));
    assert.equal(await readFile(existing, 'utf8'), 'keep-existing');
    await assertNoEmptyFiles(output);
  } finally {
    prototype.webp = original;
    await removeTemp(root);
  }
});

test('removes a partial reservation when the write fails and keeps existing files', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'image-processor-write-cleanup-'));
  const input = path.join(root, 'input');
  const output = path.join(root, 'output');
  const existing = path.join(output, 'keep.txt');
  const originalOpen = fs.open;
  fs.open = async (file, flags, mode) => {
    const handle = await originalOpen(file, flags, mode);
    if (String(file).includes('.partial')) {
      handle.writeFile = async () => {
        throw Object.assign(new Error('write failed'), { code: 'EIO' });
      };
    }
    return handle;
  };
  try {
    await writeSample(path.join(input, 'photo.png'));
    await fs.mkdir(output, { recursive: true });
    await writeFile(existing, 'keep-existing');
    const result = await processImages(requestFor(input, output, ['jpeg']));
    assert.equal(result.status, 'completed');
    assert.equal(result.summary.succeeded, 0);
    assert.equal(result.summary.failed, 1);
    assert.equal(result.summary.outputFiles, 0);
    await assert.rejects(stat(path.join(output, 'photo.jpg')));
    assert.equal(await readFile(existing, 'utf8'), 'keep-existing');
    await assertNoEmptyFiles(output);
  } finally {
    fs.open = originalOpen;
    await removeTemp(root);
  }
});
