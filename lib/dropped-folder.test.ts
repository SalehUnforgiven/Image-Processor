import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DropFolderError, folderPathFromDrop, inferDroppedDirectory, type DroppedEntry } from './dropped-folder';

const paths = new Map<File, string>();

function tracked(name: string, folderPath: string): File {
  const file = { name } as File;
  paths.set(file, folderPath);
  return file;
}

function pathForFile(file: File): string {
  const folderPath = paths.get(file);
  if (folderPath === undefined) throw new Error('missing path');
  return folderPath;
}

function entry(partial: Partial<DroppedEntry> & Pick<DroppedEntry, 'kind'>): DroppedEntry {
  return {
    kind: partial.kind,
    name: partial.name ?? null,
    isDirectory: partial.isDirectory ?? null,
    file: partial.file ?? null,
  };
}

test('reads the path of one dropped folder', () => {
  const folder = tracked('photos', 'C:\\photos');
  const folderPath = folderPathFromDrop(
    [entry({ kind: 'file', name: 'photos', isDirectory: true, file: folder })],
    [folder],
    pathForFile,
  );
  assert.equal(folderPath, 'C:\\photos');
});

test('rejects a file and a multi-item drop', () => {
  const image = tracked('cat.jpg', 'C:\\photos\\cat.jpg');
  assert.throws(
    () => folderPathFromDrop([entry({ kind: 'file', name: 'cat.jpg', isDirectory: false, file: image })], [image], pathForFile),
    (error: unknown) => error instanceof DropFolderError && error.message === 'Drop a folder, not a file.',
  );

  const other = tracked('dog.jpg', 'C:\\photos\\dog.jpg');
  assert.throws(
    () =>
      folderPathFromDrop(
        [
          entry({ kind: 'file', name: 'cat.jpg', isDirectory: false, file: image }),
          entry({ kind: 'file', name: 'dog.jpg', isDirectory: false, file: other }),
        ],
        [image, other],
        pathForFile,
      ),
    (error: unknown) => error instanceof DropFolderError && error.message === 'Drop a single folder.',
  );
});

test('rejects an empty drop and an unreadable path', () => {
  assert.throws(
    () => folderPathFromDrop([], [], pathForFile),
    (error: unknown) => error instanceof DropFolderError && error.message === 'Drop a folder.',
  );
  const folder = tracked('photos', '');
  assert.throws(
    () => folderPathFromDrop([entry({ kind: 'file', name: 'photos', isDirectory: true, file: folder })], [folder], pathForFile),
    (error: unknown) => error instanceof DropFolderError && error.message === 'The dropped folder could not be read.',
  );
  assert.throws(
    () =>
      folderPathFromDrop([entry({ kind: 'file', name: 'photos', isDirectory: true, file: folder })], [folder], () => {
        throw new Error('boom');
      }),
    (error: unknown) => error instanceof DropFolderError && error.message === 'The dropped folder could not be read.',
  );
});

test('infers the folder when only the files inside it are listed', () => {
  const nested = ['C:\\photos\\cat.jpg', 'C:\\photos\\trips\\dog.jpg'];
  assert.equal(inferDroppedDirectory('photos', nested), 'C:\\photos');
  assert.equal(inferDroppedDirectory('Photos', ['C:\\Photos\\cat.jpg']), 'C:\\Photos');
  assert.equal(inferDroppedDirectory('photos', ['\\\\server\\share\\photos\\cat.jpg']), '\\\\server\\share\\photos');
  assert.equal(inferDroppedDirectory('photos', ['/home/me/photos/cat.jpg']), '/home/me/photos');
  assert.equal(inferDroppedDirectory('photos', ['C:\\photos', 'C:\\photos\\cat.jpg']), 'C:\\photos');
  assert.equal(inferDroppedDirectory('photos', ['C:\\a\\photos\\cat.jpg', 'C:\\b\\photos\\dog.jpg']), null);

  const first = tracked('cat.jpg', 'C:\\photos\\cat.jpg');
  const second = tracked('dog.jpg', 'C:\\photos\\trips\\dog.jpg');
  const folderPath = folderPathFromDrop(
    [entry({ kind: 'file', name: 'photos', isDirectory: true, file: null })],
    [first, second],
    pathForFile,
  );
  assert.equal(folderPath, 'C:\\photos');
});

test('passes a single unknown item through for the folder check', () => {
  const folder = tracked('photos', 'D:\\incoming\\photos');
  const folderPath = folderPathFromDrop([entry({ kind: 'file', name: 'photos', file: folder })], [folder], pathForFile);
  assert.equal(folderPath, 'D:\\incoming\\photos');
});
