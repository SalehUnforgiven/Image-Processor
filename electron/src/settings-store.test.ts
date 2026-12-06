import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createDefaultJobDraft } from '../../shared/defaults';
import type { JobDraft } from '../../shared/types';
import { DEFAULT_HEIGHT, DEFAULT_JPEG_BACKGROUND, DEFAULT_JPEG_QUALITY, DEFAULT_WIDTH } from '../../shared/constants';
import { loadSettingsFile, saveSettingsFile, settingsFilePath } from './settings-store';

const secret = 'super-secret-token-value';

function sampleDraft(inputDir: string, outputDir: string): JobDraft {
  const draft = createDefaultJobDraft();
  draft.inputDir = inputDir;
  draft.outputDir = outputDir;
  draft.preserveFolderStructure = false;
  draft.includeParentFolderName = true;
  draft.resize = {
    mode: 'fixed',
    width: 640,
    height: 480,
    fit: 'cover',
    withoutEnlargement: false,
  };
  draft.formats.jpeg = { enabled: true, quality: 90, background: '#112233' };
  draft.formats.webp = { enabled: true, quality: 70 };
  draft.formats.png = { enabled: true, compressionLevel: 2 };
  draft.formats.avif = { enabled: true, quality: 44 };
  return draft;
}

async function tempDirectory(): Promise<string> {
  return mkdtemp(path.join(tmpdir(), 'image-processor-settings-'));
}

async function removeTemp(directory: string): Promise<void> {
  await rm(directory, { recursive: true, force: true });
}

test('saves settings', async () => {
  const directory = await tempDirectory();
  try {
    const draft = sampleDraft(path.join(directory, 'input'), path.join(directory, 'output'));
    assert.equal(await saveSettingsFile(directory, draft), true);
    const text = await readFile(settingsFilePath(directory), 'utf8');
    const stored = JSON.parse(text) as { version: number; resize: { width: number } };
    assert.equal(stored.version, 1);
    assert.equal(stored.resize.width, 640);

    draft.resize.width = 800;
    assert.equal(await saveSettingsFile(directory, draft), true);
    const updated = JSON.parse(await readFile(settingsFilePath(directory), 'utf8')) as { resize: { width: number } };
    assert.equal(updated.resize.width, 800);
  } finally {
    await removeTemp(directory);
  }
});

test('loads settings after a simulated application restart', async () => {
  const directory = await tempDirectory();
  try {
    const draft = sampleDraft(path.join(directory, 'input'), path.join(directory, 'output'));
    assert.equal(await saveSettingsFile(directory, draft), true);
    const loaded = loadSettingsFile(directory);
    assert.deepEqual(loaded, draft);
    assert.deepEqual(loadSettingsFile(directory), loaded);
  } finally {
    await removeTemp(directory);
  }
});

test('starts from defaults when no settings file exists', async () => {
  const directory = await tempDirectory();
  try {
    const loaded = loadSettingsFile(directory);
    assert.deepEqual(loaded, createDefaultJobDraft());
    await assert.rejects(stat(settingsFilePath(directory)));
  } finally {
    await removeTemp(directory);
  }
});

test('falls back to defaults when the settings file is corrupted', async () => {
  const directory = await tempDirectory();
  try {
    await writeFile(settingsFilePath(directory), '{ this is not json');
    assert.deepEqual(loadSettingsFile(directory), createDefaultJobDraft());

    await writeFile(settingsFilePath(directory), '');
    assert.deepEqual(loadSettingsFile(directory), createDefaultJobDraft());

    await writeFile(settingsFilePath(directory), '[]');
    assert.deepEqual(loadSettingsFile(directory), createDefaultJobDraft());

    await writeFile(settingsFilePath(directory), 'x'.repeat(70_000));
    assert.deepEqual(loadSettingsFile(directory), createDefaultJobDraft());
  } finally {
    await removeTemp(directory);
  }
});

test('loads settings when the saved folders are missing', async () => {
  const directory = await tempDirectory();
  try {
    const inputDir = path.join(directory, 'missing-input');
    const outputDir = path.join(directory, 'missing-output');
    const draft = sampleDraft(inputDir, outputDir);
    assert.equal(await saveSettingsFile(directory, draft), true);
    const loaded = loadSettingsFile(directory);
    assert.equal(loaded.inputDir, inputDir);
    assert.equal(loaded.outputDir, outputDir);
    await assert.rejects(stat(inputDir));
    await assert.rejects(stat(outputDir));
  } finally {
    await removeTemp(directory);
  }
});

test('falls back when settings are invalid or outdated', async () => {
  const directory = await tempDirectory();
  try {
    const inputDir = path.join(directory, 'photos');
    const outputDir = path.join(directory, 'export');
    const valid = sampleDraft(inputDir, outputDir);
    assert.equal(await saveSettingsFile(directory, valid), true);
    const preserved = await readFile(settingsFilePath(directory), 'utf8');

    const invalid = structuredClone(valid);
    invalid.formats.jpeg.quality = 500;
    assert.equal(await saveSettingsFile(directory, invalid), false);
    const relative = structuredClone(valid);
    relative.inputDir = 'relative\\folder';
    assert.equal(await saveSettingsFile(directory, relative), false);
    assert.equal(await saveSettingsFile(directory, null), false);
    assert.equal(await readFile(settingsFilePath(directory), 'utf8'), preserved);

    await writeFile(
      settingsFilePath(directory),
      JSON.stringify({
        version: 1,
        inputDir,
        outputDir,
        preserveFolderStructure: false,
        includeParentFolderName: true,
        resize: { mode: 'width', width: 800, height: 999999, fit: 'cover', withoutEnlargement: false },
        formats: {
          jpeg: { enabled: true, quality: 500, background: 'red' },
          webp: { enabled: false, quality: 70 },
          png: { enabled: false, compressionLevel: 2 },
          avif: { enabled: true, quality: 44 },
        },
      }),
    );
    const repaired = loadSettingsFile(directory);
    assert.equal(repaired.inputDir, inputDir);
    assert.equal(repaired.outputDir, outputDir);
    assert.equal(repaired.includeParentFolderName, true);
    assert.equal(repaired.resize.mode, 'width');
    assert.equal(repaired.resize.width, 800);
    assert.equal(repaired.resize.height, DEFAULT_HEIGHT);
    assert.equal(repaired.formats.jpeg.quality, DEFAULT_JPEG_QUALITY);
    assert.equal(repaired.formats.jpeg.background, DEFAULT_JPEG_BACKGROUND);
    assert.equal(repaired.formats.avif.quality, 44);

    await writeFile(
      settingsFilePath(directory),
      JSON.stringify({
        version: 2,
        inputDir,
        outputDir,
        resize: { mode: 'fixed', width: 123, height: 456, fit: 'fill', withoutEnlargement: false },
      }),
    );
    const outdated = loadSettingsFile(directory);
    assert.deepEqual(outdated, createDefaultJobDraft());
    assert.equal(outdated.resize.width, DEFAULT_WIDTH);
    assert.equal(outdated.inputDir, null);
  } finally {
    await removeTemp(directory);
  }
});

test('keeps crop settings across a restart and repairs older files', async () => {
  const directory = await tempDirectory();
  try {
    const draft = sampleDraft(path.join(directory, 'input'), path.join(directory, 'output'));
    draft.processingMode = 'crop-resize';
    draft.crop = { preset: 'custom', ratioWidth: 2.5, ratioHeight: 1, anchor: 'bottom-right' };
    draft.resize = { ...draft.resize, width: 1080, height: 1350, withoutEnlargement: false };
    assert.equal(await saveSettingsFile(directory, draft), true);
    assert.deepEqual(loadSettingsFile(directory), draft);

    await writeFile(
      settingsFilePath(directory),
      JSON.stringify({
        version: 1,
        inputDir: draft.inputDir,
        outputDir: draft.outputDir,
        preserveFolderStructure: true,
        includeParentFolderName: false,
        resize: draft.resize,
        formats: draft.formats,
      }),
    );
    const legacy = loadSettingsFile(directory);
    assert.equal(legacy.processingMode, 'resize');
    assert.equal(legacy.crop.preset, '1:1');
    assert.equal(legacy.crop.anchor, 'center');
    assert.equal(legacy.resize.width, 1080);
    assert.equal(legacy.resize.height, 1350);
  } finally {
    await removeTemp(directory);
  }
});

test('does not persist secrets or API tokens', async () => {
  const directory = await tempDirectory();
  try {
    const draft = sampleDraft(path.join(directory, 'input'), path.join(directory, 'output'));
    const payload = {
      ...draft,
      apiToken: secret,
      token: secret,
      IMAGE_PROCESSOR_TOKEN: secret,
      authorization: `Bearer ${secret}`,
      secret,
    };
    assert.equal(await saveSettingsFile(directory, payload), true);
    const text = await readFile(settingsFilePath(directory), 'utf8');
    assert.equal(text.includes(secret), false);
    for (const key of ['apiToken', 'token', 'IMAGE_PROCESSOR_TOKEN', 'authorization', 'secret']) {
      assert.equal(text.includes(`"${key}"`), false);
    }
    const loaded = loadSettingsFile(directory);
    assert.equal(JSON.stringify(loaded).includes(secret), false);
    assert.deepEqual(loaded, draft);

    await writeFile(
      settingsFilePath(directory),
      JSON.stringify({ version: 1, apiToken: secret, token: secret, IMAGE_PROCESSOR_TOKEN: secret }),
    );
    const ignored = loadSettingsFile(directory);
    assert.deepEqual(ignored, createDefaultJobDraft());
    assert.equal(JSON.stringify(ignored).includes(secret), false);
  } finally {
    await removeTemp(directory);
  }
});
