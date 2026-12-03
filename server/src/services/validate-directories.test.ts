import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { ScanPathError } from '../scan-errors';
import { validateInputDirectory, validateOutputDirectory } from './validate-directories';

test('checks that an input folder exists and can be read', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'image-processor-input-'));
  try {
    const checked = await validateInputDirectory(root);
    assert.equal(path.resolve(checked), path.resolve(root));
    await assert.rejects(validateInputDirectory(path.join(root, 'missing')), (error: unknown) => {
      return error instanceof ScanPathError && error.message === 'The input folder does not exist.';
    });

    const file = path.join(root, 'notes.txt');
    await writeFile(file, 'notes');
    await assert.rejects(validateInputDirectory(file), (error: unknown) => {
      return error instanceof ScanPathError && error.message === 'The input path is not a folder.';
    });
    await assert.rejects(validateInputDirectory('relative-folder'), ScanPathError);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('accepts a missing output folder without creating it', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'image-processor-output-'));
  try {
    const missing = path.join(root, 'exports');
    const created = await validateOutputDirectory(missing);
    assert.equal(created.exists, false);
    assert.equal(created.resolved, path.resolve(missing));
    await assert.rejects(stat(missing));

    await mkdir(path.join(root, 'ready'));
    const ready = await validateOutputDirectory(path.join(root, 'ready'));
    assert.equal(ready.exists, true);
    assert.equal((await validateOutputDirectory(root)).exists, true);

    const file = path.join(root, 'file.txt');
    await writeFile(file, 'x');
    await assert.rejects(validateOutputDirectory(path.join(file, 'child')), (error: unknown) => {
      return error instanceof ScanPathError && /parent path is a file/.test((error as ScanPathError).message);
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
