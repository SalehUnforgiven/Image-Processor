import assert from 'node:assert/strict';
import { execFile as execFileCallback } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import { link, mkdir, mkdtemp, readdir, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import type { Dirent } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import sharp from 'sharp';
import { formatLabel } from '../../../shared/scan';
import { effectiveDimensions, scanImages } from './scan-images';

const execFile = promisify(execFileCallback);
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

type Encoded = 'jpeg' | 'png' | 'webp' | 'gif' | 'tiff' | 'avif';

async function writeSolid(
  file: string,
  format: Encoded,
  width: number,
  height: number,
  alpha = false,
): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  const image = sharp({
    create: {
      width,
      height,
      channels: alpha ? 4 : 3,
      background: alpha ? { r: 20, g: 40, b: 60, alpha: 0 } : { r: 20, g: 40, b: 60 },
    },
  });
  if (format === 'jpeg') await image.jpeg().toFile(file);
  else if (format === 'png') await image.png().toFile(file);
  else if (format === 'webp') await image.webp().toFile(file);
  else if (format === 'gif') await image.gif().toFile(file);
  else if (format === 'tiff') await image.tiff().toFile(file);
  else await image.avif().toFile(file);
}

async function listFiles(root: string): Promise<string[]> {
  const files: string[] = [];
  const stack = [root];
  while (stack.length > 0) {
    const current = stack.pop();
    if (!current) continue;
    const entries: Dirent[] = await readdir(current, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) stack.push(full);
      else if (entry.isFile()) files.push(full);
    }
  }
  files.sort();
  return files;
}

async function fingerprint(root: string): Promise<string> {
  const parts: string[] = [];
  for (const file of await listFiles(root)) {
    const info = await stat(file, { bigint: true });
    const data = await readFile(file);
    parts.push(`${path.relative(root, file)}|${info.size}|${info.mtimeNs}|${createHash('sha256').update(data).digest('hex')}`);
  }
  return parts.join('\n');
}

test('uses EXIF orientation for effective dimensions', () => {
  assert.deepEqual(effectiveDimensions({ width: 2, height: 4, orientation: 6 }), { width: 4, height: 2 });
  assert.deepEqual(effectiveDimensions({ width: 2, height: 4, orientation: 1 }), { width: 2, height: 4 });
  assert.deepEqual(
    effectiveDimensions({ width: 2, height: 4, orientation: 1, autoOrient: { width: 9, height: 8 } }),
    { width: 9, height: 8 },
  );
});

test('scans nested folders, duplicate names, and unsupported files without modifying them', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'image-processor-scan-'));
  const input = path.join(root, 'input');
  try {
    await writeSolid(path.join(input, 'photo.jpg'), 'jpeg', 8, 6);
    await writeSolid(path.join(input, 'photo.jpeg'), 'jpeg', 9, 7);
    await writeSolid(path.join(input, 'UPPER.JPG'), 'jpeg', 4, 4);
    await writeSolid(path.join(input, 'alpha.png'), 'png', 5, 5, true);
    await writeSolid(path.join(input, 'plain.webp'), 'webp', 4, 3);
    await writeSolid(path.join(input, 'frame.gif'), 'gif', 6, 6);
    await writeSolid(path.join(input, 'scan.tif'), 'tiff', 7, 2);
    await writeSolid(path.join(input, 'scan.tiff'), 'tiff', 3, 3);
    await writeSolid(path.join(input, 'modern.avif'), 'avif', 3, 5);
    await mkdir(path.join(input, 'nested', 'one'), { recursive: true });
    await sharp({ create: { width: 2, height: 4, channels: 3, background: { r: 9, g: 9, b: 9 } } })
      .jpeg()
      .withMetadata({ orientation: 6 })
      .toFile(path.join(input, 'oriented.jpg'));
    await writeSolid(path.join(input, 'nested', 'one', 'same.png'), 'png', 10, 1);
    await writeSolid(path.join(input, 'nested', 'two', 'same.png'), 'png', 11, 1);
    await writeSolid(path.join(input, 'output', 'secret.png'), 'png', 12, 1);
    await mkdir(path.join(input, 'empty'), { recursive: true });
    await writeFile(path.join(input, 'broken.jpg'), 'this is not a jpeg');
    await writeFile(path.join(input, 'notes.txt'), 'hello');
    await writeFile(path.join(input, 'manual.pdf'), '%PDF-1.4');
    await writeFile(path.join(input, 'icon.bmp'), 'BM not really');

    const before = await fingerprint(input);
    const orientedMetadata = await sharp(path.join(input, 'oriented.jpg')).metadata();
    const result = await scanImages(input, path.join(input, 'output'));
    const after = await fingerprint(input);

    assert.equal(after, before);
    assert.equal(result.status, 'completed');
    assert.equal(result.summary.unsupported, 3);
    assert.equal(result.summary.failed, 1);
    assert.equal(result.summary.discovered, result.images.length);
    assert.equal(result.summary.inspected, result.images.length - 1);
    assert.equal(result.summary.outputExcluded, true);
    assert.match(result.note ?? '', /inside the input folder/);
    assert.equal(
      result.summary.totalBytes,
      result.images.reduce((sum, image) => sum + image.fileSize, 0),
    );
    assert.equal(JSON.stringify(result).includes('secret.png'), false);

    const names = result.images.map((image) => `${image.relativeDirectory}/${image.fileName}`);
    assert.equal(names.filter((name) => name.endsWith('/same.png')).length, 2);
    assert.ok(names.includes('nested/one/same.png'));
    assert.ok(names.includes('nested/two/same.png'));

    const alpha = result.images.find((image) => image.fileName === 'alpha.png');
    const photo = result.images.find((image) => image.fileName === 'photo.jpg');
    const avif = result.images.find((image) => image.fileName === 'modern.avif');
    const oriented = result.images.find((image) => image.fileName === 'oriented.jpg');
    const broken = result.images.find((image) => image.fileName === 'broken.jpg');
    const upper = result.images.find((image) => image.fileName === 'UPPER.JPG');
    assert.ok(alpha && photo && avif && oriented && broken && upper);
    assert.equal(alpha.hasTransparency, true);
    assert.equal(alpha.width, 5);
    assert.equal(alpha.height, 5);
    assert.equal(photo.hasTransparency, false);
    assert.equal(photo.width, 8);
    assert.equal(photo.height, 6);
    assert.equal(photo.format, 'jpeg');
    assert.equal(upper.extension, '.jpg');
    assert.equal(avif.extension, '.avif');
    assert.equal(formatLabel(avif.format, avif.extension), 'AVIF');
    assert.equal(oriented.width, effectiveDimensions(orientedMetadata).width);
    assert.equal(oriented.height, effectiveDimensions(orientedMetadata).height);
    assert.equal(oriented.width, 4);
    assert.equal(oriented.height, 2);
    assert.equal(broken.status, 'failed');
    assert.equal(broken.metadataRead, false);
    assert.equal(broken.error?.includes(input), false);
    for (const image of result.images) {
      assert.equal(path.isAbsolute(image.relativeDirectory), false);
      assert.equal(image.relativeDirectory.includes(':'), false);
    }
    const expected = ['frame.gif', 'modern.avif', 'photo.jpeg', 'plain.webp', 'scan.tif', 'scan.tiff'];
    for (const name of expected) {
      const image = result.images.find((item) => item.fileName === name);
      assert.equal(image?.status, 'inspected', name);
    }
  } finally {
    await removeTemp(root);
  }
});

test('does not create a missing output folder and does not skip an output parent', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'image-processor-output-scan-'));
  const input = path.join(root, 'input');
  try {
    await writeSolid(path.join(input, 'only.jpg'), 'jpeg', 2, 2);
    const missing = path.join(root, 'missing-output');
    const created = await scanImages(input, missing);
    await assert.rejects(stat(missing));
    assert.equal(created.summary.discovered, 1);
    assert.equal(created.summary.outputExcluded, false);

    const parentOutput = await scanImages(input, root);
    assert.equal(parentOutput.summary.discovered, 1);
    assert.equal(parentOutput.summary.outputExcluded, false);

    const same = await scanImages(input, input);
    assert.equal(same.images.length, 0);
    assert.equal(same.summary.outputExcluded, true);
    assert.match(same.note ?? '', /same as the input folder/);
  } finally {
    await removeTemp(root);
  }
});

test('cancels before reading image metadata', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'image-processor-cancel-'));
  try {
    await writeSolid(path.join(root, 'one.jpg'), 'jpeg', 2, 2);
    const controller = new AbortController();
    const result = await scanImages(root, null, {
      signal: controller.signal,
      onProgress: () => controller.abort(),
    });
    assert.equal(result.status, 'cancelled');
    assert.match(result.note ?? '', /cancelled/);
    const untouched = await readFile(path.join(root, 'one.jpg'));
    assert.ok(untouched.length > 0);
  } finally {
    await removeTemp(root);
  }
});

test('does not follow a directory junction', async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), 'image-processor-link-'));
  const input = path.join(root, 'input');
  const outside = path.join(root, 'outside');
  try {
    await mkdir(input, { recursive: true });
    await writeSolid(path.join(input, 'inside.jpg'), 'jpeg', 2, 2);
    await writeSolid(path.join(outside, 'outside.png'), 'png', 2, 2);
    try {
      await symlink(outside, path.join(input, 'linked'), 'junction');
    } catch (error) {
      t.skip(`junctions are not available: ${error instanceof Error ? error.message : 'unknown error'}`);
      return;
    }
    const before = await fingerprint(outside);
    const result = await scanImages(input, null);
    assert.equal(await fingerprint(outside), before);
    assert.equal(result.images.some((image) => image.fileName === 'outside.png'), false);
    assert.equal(result.images.some((image) => image.fileName === 'inside.jpg'), true);
    assert.ok(result.summary.skippedLinks >= 1);
    assert.match(result.note ?? '', /Symbolic links were skipped/);
  } finally {
    await removeTemp(root);
  }
});

test('counts a hard-linked image once', async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), 'image-processor-hardlink-'));
  try {
    const original = path.join(root, 'original.jpg');
    await writeSolid(original, 'jpeg', 2, 2);
    await mkdir(path.join(root, 'copy'), { recursive: true });
    try {
      await link(original, path.join(root, 'copy', 'linked.jpg'));
    } catch (error) {
      t.skip(`hard links are not available: ${error instanceof Error ? error.message : 'unknown error'}`);
      return;
    }
    const result = await scanImages(root, null);
    assert.equal(result.summary.discovered, 1);
    assert.equal(result.summary.inspected, 1);
  } finally {
    await removeTemp(root);
  }
});

test('continues when a nested folder is unreadable', async (t) => {
  if (process.platform !== 'win32') {
    t.skip('the unreadable-folder check uses Windows permissions');
    return;
  }
  const user = process.env.USERNAME;
  if (!user) {
    t.skip('USERNAME is not set');
    return;
  }
  const root = await mkdtemp(path.join(tmpdir(), 'image-processor-locked-'));
  const locked = path.join(root, 'locked');
  try {
    await writeSolid(path.join(root, 'visible.jpg'), 'jpeg', 2, 2);
    await writeSolid(path.join(locked, 'hidden.png'), 'png', 2, 2);
    await execFile('icacls', [locked, '/inheritance:r']);
    await execFile('icacls', [locked, '/deny', `${user}:(OI)(CI)R`]);
    let blocked = false;
    try {
      await readdir(locked);
    } catch {
      blocked = true;
    }
    if (!blocked) {
      t.skip('this account can still read a folder after an icacls deny');
      return;
    }
    const result = await scanImages(root, null);
    assert.ok(result.summary.unreadableDirectories >= 1);
    assert.equal(result.images.some((image) => image.fileName === 'hidden.png'), false);
    assert.equal(result.images.some((image) => image.fileName === 'visible.jpg'), true);
    assert.match(result.note ?? '', /could not be read/);
  } finally {
    await execFile('icacls', [locked, '/grant', `${user}:(OI)(CI)F`]).catch(() => undefined);
    await execFile('icacls', [locked, '/reset']).catch(() => undefined);
    await removeTemp(root);
  }
});
