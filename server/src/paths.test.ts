import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { formatLabel } from '../../shared/scan';
import { assertAbsolutePath, isSafeEntryName, isSameOrInside, relativeDisplay } from './paths';
import { ScanPathError } from './scan-errors';

const root = path.resolve(path.parse(process.cwd()).root, 'image-processor-paths');

test('accepts absolute paths and rejects unsafe ones', () => {
  const resolved = assertAbsolutePath(`  ${root}  `);
  assert.equal(resolved, path.resolve(root));
  assert.throws(() => assertAbsolutePath('relative\\folder'), ScanPathError);
  assert.throws(() => assertAbsolutePath('   '), ScanPathError);
  assert.throws(() => assertAbsolutePath(`${root}\0hidden`), ScanPathError);
  assert.throws(() => assertAbsolutePath(`${root}\\${'a'.repeat(5000)}`), ScanPathError);
});

test('treats a sibling prefix as outside the folder', () => {
  const child = path.join(root, 'nested', 'photo.jpg');
  assert.equal(isSameOrInside(root, child), true);
  assert.equal(isSameOrInside(root, root), true);
  assert.equal(isSameOrInside(root, `${root}-other`), false);
  assert.equal(isSameOrInside(root.toUpperCase(), child.toLowerCase()), true);
});

test('keeps displayed paths inside the input folder', () => {
  assert.equal(relativeDisplay(root, path.join(root, 'a', 'b')), 'a/b');
  assert.equal(relativeDisplay(root, root), '');
  assert.equal(relativeDisplay(root, path.dirname(root)), '');
  assert.equal(isSafeEntryName('photo.jpg'), true);
  assert.equal(isSafeEntryName('..'), false);
  assert.equal(isSafeEntryName('a/b'), false);
  assert.equal(isSafeEntryName('a\\b'), false);
});

test('labels AVIF from the file extension when Sharp reports HEIF', () => {
  assert.equal(formatLabel('heif', '.avif'), 'AVIF');
  assert.equal(formatLabel('jpeg', '.jpg'), 'JPEG');
  assert.equal(formatLabel(null, '.png'), 'Unknown');
});
