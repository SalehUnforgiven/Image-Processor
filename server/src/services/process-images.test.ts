import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import sharp from 'sharp';
import { createDefaultJobDraft } from '../../../shared/defaults';
import type { JobRequest } from '../../../shared/job';
import { previewOutputSize } from '../../../shared/resize-preview';
import { ScanPathError } from '../scan-errors';
import { processImages } from './process-images';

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
        resize: draft.resize,
        formats: draft.formats,
      }),
      (error: unknown) => error instanceof ScanPathError,
    );
  } finally {
    await removeTemp(root);
  }
});
